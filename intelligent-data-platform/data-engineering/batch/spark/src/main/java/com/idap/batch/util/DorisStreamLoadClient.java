package com.idap.batch.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Base64;
import java.util.UUID;

/**
 * Doris Stream Load HTTP 客户端（契约 §2：Spark 写 Doris 用 Stream Load）。
 * 请求发往 FE 8030，FE 返回 307 重定向到 BE 8040，HttpClient 自动跟随。
 * 每个分区内创建一个实例（HttpClient 非序列化对象，不随任务分发）。
 */
public class DorisStreamLoadClient {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final DateTimeFormatter LABEL_TIME = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");

    private final DorisLoadConfig config;
    private final HttpClient httpClient;

    public DorisStreamLoadClient(DorisLoadConfig config) {
        this.config = config;
        // Redirect.NORMAL：跟随 FE 307 重定向到 BE（http→http），307 保持 PUT 方法与请求体
        this.httpClient = HttpClient.newBuilder()
                .followRedirects(HttpClient.Redirect.NORMAL)
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    /** Stream Load 地址：{fe}/api/{database}/{table}/_stream_load */
    public String buildUrl() {
        String base = config.feHttpUrl;
        if (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base + "/api/" + config.database + "/" + config.table + "/_stream_load";
    }

    /** 生成唯一 label：前缀_表名_时间戳_UUID（Doris 以 label 做导入幂等标识） */
    public static String newLabel(String prefix, String table) {
        return prefix + "_" + table + "_"
                + LocalDateTime.now().format(LABEL_TIME) + "_"
                + UUID.randomUUID().toString().replace("-", "");
    }

    /**
     * 提交一批 JSON 数组数据。
     * 响应 Status=Success / Publish Timeout 视为成功（Publish Timeout 表示导入已提交、
     * 版本发布异步完成，数据最终可见）；其余状态抛 IOException 使作业失败。
     */
    public void load(String jsonArrayBody, String label) throws IOException {
        String auth = Base64.getEncoder().encodeToString(
                (config.user + ":" + config.password).getBytes(StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(buildUrl()))
                .timeout(Duration.ofMinutes(5))
                .header("Authorization", "Basic " + auth)
                .header("Content-Type", "application/json")
                .header("format", "json")
                .header("strip_outer_array", "true")
                .header("label", label)
                // java.net.http 默认不发送 Expect: 100-continue，与 Doris FE/BE 兼容
                .PUT(HttpRequest.BodyPublishers.ofString(jsonArrayBody, StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> response;
        try {
            response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Stream Load 被中断，label=" + label, e);
        }
        if (response.statusCode() != 200) {
            throw new IOException("Stream Load HTTP 状态码异常：" + response.statusCode()
                    + "，label=" + label + "，body=" + response.body());
        }
        JsonNode node = MAPPER.readTree(response.body());
        String status = node.path("Status").asText("");
        if (!isSuccess(status)) {
            throw new IOException("Stream Load 失败，label=" + label
                    + "，Status=" + status
                    + "，Message=" + node.path("Message").asText("")
                    + "，ErrorURL=" + node.path("ErrorURL").asText(""));
        }
    }

    /** 导入成功判定（纯逻辑，便于单元测试） */
    public static boolean isSuccess(String status) {
        return "Success".equalsIgnoreCase(status) || "Publish Timeout".equalsIgnoreCase(status);
    }
}