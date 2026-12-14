package com.idap.batch.client;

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
 * Spark Standalone REST 客户端（契约 §8：http://spark-master:6066/v1/submissions/*）。
 * create → submissionId；status/{id} → driverState；kill/{id} → 终止。
 * 连接失败统一 50300（契约 §5），非 2xx 40000。
 */
@Slf4j
@Component
public class SparkRestClient {

    private final RestClient restClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public SparkRestClient(@Value("${SPARK_MASTER_REST_URL:http://spark-master:6066}") String baseUrl) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(30));
        this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /** POST /v1/submissions/create → 响应 JSON（success/submissionId/message） */
    public JsonNode createSubmission(Map<String, Object> payload) {
        return exchange(HttpMethod.POST, "/v1/submissions/create", payload, false);
    }

    /** GET /v1/submissions/status/{id} → 响应 JSON（driverState/workerHost/webUI/message） */
    public JsonNode getStatus(String submissionId) {
        return exchange(HttpMethod.GET, "/v1/submissions/status/" + submissionId, null, true);
    }

    /** POST /v1/submissions/kill/{id} → 响应 JSON */
    public JsonNode kill(String submissionId) {
        return exchange(HttpMethod.POST, "/v1/submissions/kill/" + submissionId, Map.of(), false);
    }

    private JsonNode exchange(HttpMethod method, String uri, Object body, boolean nullOn404) {
        try {
            RestClient.RequestBodySpec spec = restClient.method(method).uri(uri);
            if (body != null) {
                spec.contentType(MediaType.APPLICATION_JSON).body(body);
            }
            return spec.exchange((request, response) -> {
                String text = StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8);
                if (response.getStatusCode().value() == 404 && nullOn404) {
                    return null;
                }
                if (!response.getStatusCode().is2xxSuccessful()) {
                    throw new BizException(ErrorCode.BAD_REQUEST,
                            "Spark REST 错误 HTTP " + response.getStatusCode().value() + ": " + brief(text));
                }
                return text.isEmpty() ? objectMapper.createObjectNode() : objectMapper.readTree(text);
            });
        } catch (ResourceAccessException e) {
            log.warn("Spark REST 不可达 {} {}: {}", method, uri, e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Spark REST 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Spark 响应解析失败: " + e.getMessage(), e);
        }
    }

    private String brief(String text) {
        return text != null && text.length() > 500 ? text.substring(0, 500) : text;
    }
}
