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
 * Flink REST 客户端（ingestion 侧精简版：stop/status/logs 用，契约 §8）。
 * http://flink-jobmanager:8081：/jobs/{id}、/jobs/{id}/stop、/jobs/{id}/exceptions。
 */
@Slf4j
@Component
public class FlinkRestClient {

    private final RestClient restClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public FlinkRestClient(
            @Value("${FLINK_REST_URL:http://flink-jobmanager:8081}") String baseUrl) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /** 作业详情（404 返回 null：作业已不存在） */
    public JsonNode getJob(String jobId) {
        return exchangeJson(HttpMethod.GET, "/jobs/" + jobId, null, true);
    }

    /** 停止作业（PATCH /jobs/{id}/stop，404 视为已停止） */
    public void stopJob(String jobId) {
        exchangeJson(HttpMethod.PATCH, "/jobs/" + jobId + "/stop", Map.of("drain", false), true);
    }

    /** 作业异常（日志），404 返回 null */
    public JsonNode getExceptions(String jobId) {
        return exchangeJson(HttpMethod.GET, "/jobs/" + jobId + "/exceptions", null, true);
    }

    private JsonNode exchangeJson(HttpMethod method, String uri, Object body, boolean nullOn404) {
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
                            "Flink REST 错误 HTTP " + response.getStatusCode().value() + ": "
                                    + (text.length() > 500 ? text.substring(0, 500) : text));
                }
                return text.isEmpty() ? objectMapper.createObjectNode() : objectMapper.readTree(text);
            });
        } catch (ResourceAccessException e) {
            log.warn("Flink REST 不可达: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Flink REST 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Flink 响应解析失败: " + e.getMessage(), e);
        }
    }
}
