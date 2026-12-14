package com.idap.ingestion.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/**
 * Flink SQL Gateway REST 客户端（Flink 1.18，http://flink-jobmanager:8083）。
 *
 * <p>契约 §9 ingestion：POST /v1/sessions 打开会话 →
 * POST /v1/sessions/{id}/statements 逐条执行 CDC SQL →
 * 轮询 operations/{op}/status → result/0 提取 Flink JobID。
 * Gateway 不可达统一抛 50300。</p>
 */
@Slf4j
@Component
public class FlinkSqlGatewayClient {

    private final RestClient restClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public FlinkSqlGatewayClient(
            @Value("${FLINK_SQL_GATEWAY_URL:http://flink-jobmanager:8083}") String baseUrl) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(60));
        this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /** 打开会话，返回 sessionHandle */
    public String openSession(String sessionName) {
        JsonNode node = exchangeJson(HttpMethod.POST, "/v1/sessions", Map.of("sessionName", sessionName));
        String handle = node.path("sessionHandle").asText(null);
        if (handle == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Gateway 未返回 sessionHandle: " + node);
        }
        return handle;
    }

    /** 提交单条 SQL，返回 operationHandle */
    public String executeStatement(String sessionHandle, String sql) {
        JsonNode node = exchangeJson(HttpMethod.POST,
                "/v1/sessions/" + sessionHandle + "/statements", Map.of("statement", sql));
        String handle = node.path("operationHandle").asText(null);
        if (handle == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Gateway 未返回 operationHandle: " + node);
        }
        return handle;
    }

    /** 查询操作状态：INITIALIZED/RUNNING/FINISHED/CANCELED/CLOSED/ERROR */
    public String operationStatus(String sessionHandle, String operationHandle) {
        JsonNode node = exchangeJson(HttpMethod.GET,
                "/v1/sessions/" + sessionHandle + "/operations/" + operationHandle + "/status", null);
        return node.path("status").asText("UNKNOWN");
    }

    /** 拉取操作结果（INSERT 语句结果含 Flink JobID） */
    public JsonNode fetchResult(String sessionHandle, String operationHandle) {
        return exchangeJson(HttpMethod.GET,
                "/v1/sessions/" + sessionHandle + "/operations/" + operationHandle + "/result/0", null);
    }

    /** 关闭会话（停止任务时清理 Gateway 资源） */
    public void closeSession(String sessionHandle) {
        exchangeJson(HttpMethod.DELETE, "/v1/sessions/" + sessionHandle, null);
    }

    /** 统一交换：2xx 返回 JSON；非 2xx 抛业务异常；连接失败抛 50300 */
    private JsonNode exchangeJson(HttpMethod method, String uri, Object body) {
        try {
            RestClient.RequestBodySpec spec = restClient.method(method).uri(uri);
            if (body != null) {
                spec.contentType(MediaType.APPLICATION_JSON).body(body);
            }
            return spec.exchange((request, response) -> {
                String text = StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8);
                if (!response.getStatusCode().is2xxSuccessful()) {
                    throw new BizException(ErrorCode.BAD_REQUEST,
                            "Flink SQL Gateway 错误 HTTP " + response.getStatusCode().value() + ": " + brief(text));
                }
                return text.isEmpty() ? objectMapper.createObjectNode() : objectMapper.readTree(text);
            });
        } catch (ResourceAccessException e) {
            log.warn("Flink SQL Gateway 不可达: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Flink SQL Gateway 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Gateway 响应解析失败: " + e.getMessage(), e);
        }
    }

    private String brief(String text) {
        return text == null ? "" : (text.length() > 500 ? text.substring(0, 500) : text);
    }
}
