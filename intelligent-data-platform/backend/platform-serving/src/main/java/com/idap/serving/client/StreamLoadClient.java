package com.idap.serving.client;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import lombok.extern.slf4j.Slf4j;
import org.apache.http.HttpResponse;
import org.apache.http.client.config.RequestConfig;
import org.apache.http.client.methods.HttpPut;
import org.apache.http.entity.StringEntity;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClientBuilder;
import org.apache.http.util.EntityUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;

/**
 * Doris Stream Load 客户端（契约 §8：HTTP PUT http://doris-fe:8030/{db}/{table}/_stream_load）。
 *
 * <p>FE 收到请求后 307 Temporary Redirect 到某个 BE 的 8040 端口，本客户端禁用自动重定向
 * （Apache 默认不重定向 PUT），显式读取 Location 后向 BE 重发同一 PUT（含 body 与全部头）。
 * Expect:100-continue 由 Apache HttpClient 直接设置（JDK HttpClient 禁止该受限头）。</p>
 *
 * <p>写入账号用 DORIS_USER/DORIS_PASSWORD（root 开发默认），查询侧用只读账号，职责分离。</p>
 */
@Slf4j
@Component
public class StreamLoadClient {

    private final String feBaseUrl;

    private final String authHeader;

    private final CloseableHttpClient httpClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public StreamLoadClient(
            @Value("${DORIS_FE_HOST:doris-fe}") String feHost,
            @Value("${DORIS_HTTP_PORT:8030}") int feHttpPort,
            @Value("${DORIS_USER:root}") String user,
            @Value("${DORIS_PASSWORD:}") String password) {
        this.feBaseUrl = "http://" + feHost + ":" + feHttpPort;
        this.authHeader = "Basic " + Base64.getEncoder().encodeToString(
                (user + ":" + (password == null ? "" : password)).getBytes(StandardCharsets.UTF_8));
        // 307 手动处理：禁用重定向跟随，避免 body 被丢弃
        RequestConfig requestConfig = RequestConfig.custom()
                .setConnectTimeout(5000)
                .setSocketTimeout(120_000)
                .setRedirectsEnabled(false)
                .build();
        this.httpClient = HttpClientBuilder.create()
                .setDefaultRequestConfig(requestConfig)
                .disableRedirectHandling()
                .build();
    }

    /** 包可见构造：单元测试注入 mock HttpClient */
    StreamLoadClient(String feBaseUrl, String authHeader, CloseableHttpClient httpClient) {
        this.feBaseUrl = feBaseUrl;
        this.authHeader = authHeader;
        this.httpClient = httpClient;
    }

    /**
     * 执行 Stream Load：FE PUT → 307 → BE PUT → 解析 Doris JSON 结果。
     */
    public StreamLoadResultVO streamLoad(StreamLoadRequest request) {
        String url = feBaseUrl + "/" + request.getDatabase() + "/" + request.getTable() + "/_stream_load";
        String label = StringUtils.hasText(request.getLabel())
                ? request.getLabel()
                : "idap-" + request.getDatabase() + "-" + request.getTable() + "-" + System.currentTimeMillis();
        try {
            HttpResponse response = sendPut(url, label, request);
            // 307 Temporary Redirect：FE 转发到 BE，向 Location 重发同一请求
            if (response.getStatusLine().getStatusCode() == 307) {
                String location = response.getFirstHeader("Location").getValue();
                EntityUtils.consumeQuietly(response.getEntity());
                if (!StringUtils.hasText(location)) {
                    throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Stream Load 307 响应缺少 Location 头");
                }
                log.info("Stream Load FE 307 → BE: {}", location);
                response = sendPut(location, label, request);
            }
            String body = EntityUtils.toString(response.getEntity(), StandardCharsets.UTF_8);
            int status = response.getStatusLine().getStatusCode();
            if (status < 200 || status >= 300) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "Stream Load HTTP " + status + ": " + brief(body));
            }
            StreamLoadResultVO result = objectMapper.readValue(body, StreamLoadResultVO.class);
            result.setLabel(label);
            return result;
        } catch (IOException e) {
            log.warn("Stream Load 不可达 {}: {}", url, e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Doris FE/BE 不可达: " + e.getMessage(), e);
        }
    }

    /** 发送一次 PUT（含 Stream Load 属性头与 Expect:100-continue） */
    private HttpResponse sendPut(String url, String label, StreamLoadRequest request) throws IOException {
        HttpPut put = new HttpPut(url);
        put.setHeader("Expect", "100-continue");
        put.setHeader("Authorization", authHeader);
        put.setHeader("label", label);
        put.setHeader("format", "json".equalsIgnoreCase(request.getFormat()) ? "json" : "csv");
        if ("json".equalsIgnoreCase(request.getFormat())) {
            // 前端传 JSON 数组：剥离外层数组逐行解析
            put.setHeader("strip_outer_array", "true");
        } else if (StringUtils.hasText(request.getColumnSeparator())) {
            put.setHeader("column_separator", request.getColumnSeparator());
        }
        if (StringUtils.hasText(request.getColumns())) {
            put.setHeader("columns", request.getColumns());
        }
        Map<String, String> properties = request.getProperties();
        if (properties != null) {
            properties.forEach((key, value) -> put.setHeader(sanitizeHeader(key), value));
        }
        put.setHeader("Content-Type", "text/plain; charset=UTF-8");
        put.setEntity(new StringEntity(request.getData(), StandardCharsets.UTF_8));
        return httpClient.execute(put);
    }

    /** HTTP 头名合法性过滤（防头注入） */
    private String sanitizeHeader(String key) {
        if (key == null || !key.matches("[A-Za-z0-9_-]+")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "非法的 Stream Load 属性名: " + key);
        }
        return key;
    }

    private String brief(String text) {
        return text != null && text.length() > 500 ? text.substring(0, 500) : text;
    }
}
