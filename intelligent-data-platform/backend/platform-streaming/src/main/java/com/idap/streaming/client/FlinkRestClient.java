package com.idap.streaming.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StreamUtils;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;

/**
 * Flink JobManager REST 客户端（契约 §8：http://flink-jobmanager:8081）。
 *
 * <p>覆盖 streaming 模块全部交互：/jars（共享卷 jar 列表）、/jars/upload（multipart 上传）、
 * /jars/{id}/run（entryClass/programArgsList/parallelism 提交）、/jobs/{id}/stop、
 * /jobs/overview、/jobs/{id}、/jobs/{id}/exceptions、/overview（集群资源）。</p>
 *
 * <p>连接 3s / 读取 60s 超时；不可达统一抛 50300（契约 §5），禁止假状态。
 * 与 ingestion 模块同名客户端职责不同（本类含 jar 提交），模块内自包含避免跨域依赖。</p>
 */
@Slf4j
@Component
public class FlinkRestClient {

    /** 上传大 jar 的读取超时（秒） */
    private static final int UPLOAD_READ_TIMEOUT_SECONDS = 120;

    private final RestClient restClient;

    private final String baseUrl;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public FlinkRestClient(
            @Value("${FLINK_REST_URL:http://flink-jobmanager:8081}") String baseUrl) {
        this.baseUrl = baseUrl;
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(60));
        this.restClient = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /** 已上传 jar 列表：GET /jars → {files:[{id,name,uploadedTime}]} */
    public JsonNode listJars() {
        return exchangeJson(HttpMethod.GET, "/jars", null);
    }

    /**
     * 上传共享卷 jar：POST /jars/upload（multipart 字段 jarfile）。
     * 返回 Flink 侧 jar 文件 ID（响应 filename，用于 /jars/{id}/run）。
     */
    public String uploadJar(Path jarPath) {
        try {
            MultiValueMap<String, Object> parts = new LinkedMultiValueMap<>();
            parts.add("jarfile", new FileSystemResource(jarPath));
            HttpClient httpClient = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(3))
                    .build();
            JdkClientHttpRequestFactory uploadFactory = new JdkClientHttpRequestFactory(httpClient);
            uploadFactory.setReadTimeout(Duration.ofSeconds(UPLOAD_READ_TIMEOUT_SECONDS));
            RestClient uploadClient = RestClient.builder()
                    .baseUrl(baseUrl).requestFactory(uploadFactory).build();
            String text = uploadClient.post().uri("/jars/upload")
                    .contentType(MediaType.MULTIPART_FORM_DATA)
                    .body(parts)
                    .exchange((request, response) -> StreamUtils.copyToString(
                            response.getBody(), StandardCharsets.UTF_8));
            JsonNode node = objectMapper.readTree(text);
            if (!"success".equals(node.path("status").asText())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "Flink jar 上传失败: " + text);
            }
            return node.path("filename").asText();
        } catch (ResourceAccessException e) {
            log.warn("Flink REST 不可达（上传）: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Flink REST 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Flink 上传响应解析失败: " + e.getMessage(), e);
        }
    }

    /**
     * 运行 jar：POST /jars/{jarId}/run，请求体 entryClass/programArgsList/parallelism（契约 §8）。
     * 返回 Flink JobID（响应 jobid）。
     */
    public String runJar(String jarId, Map<String, Object> runRequest) {
        JsonNode response = exchangeJson(HttpMethod.POST, "/jars/" + jarId + "/run", runRequest);
        String jobId = response.path("jobid").asText(null);
        if (jobId == null || jobId.isEmpty()) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Flink 提交未返回 JobID: " + response);
        }
        return jobId;
    }

    /** 停止作业：POST /jobs/{id}/stop（drain=false；404 视为已停止） */
    public void stopJob(String jobId) {
        exchangeJsonOptional(HttpMethod.POST, "/jobs/" + jobId + "/stop", Map.of("drain", false));
    }

    /** 作业详情：GET /jobs/{id}（404 返回 null：作业已不存在） */
    public JsonNode getJob(String jobId) {
        return exchangeJsonOptional(HttpMethod.GET, "/jobs/" + jobId, null);
    }

    /** 作业异常：GET /jobs/{id}/exceptions（404 返回 null） */
    public JsonNode getExceptions(String jobId) {
        return exchangeJsonOptional(HttpMethod.GET, "/jobs/" + jobId + "/exceptions", null);
    }

    /** 全部作业概览：GET /jobs/overview */
    public JsonNode getJobsOverview() {
        return exchangeJson(HttpMethod.GET, "/jobs/overview", null);
    }

    /** 集群资源概览：GET /overview（taskmanagers/slots-total/slots-free/version） */
    public JsonNode getClusterOverview() {
        return exchangeJson(HttpMethod.GET, "/overview", null);
    }

    /** 执行请求并解析 JSON；连接失败 50300，非 2xx 40000 */
    private JsonNode exchangeJson(HttpMethod method, String uri, Object body) {
        return doExchange(method, uri, body, false);
    }

    /** 同 exchangeJson，但 404 返回 null（作业不存在场景） */
    private JsonNode exchangeJsonOptional(HttpMethod method, String uri, Object body) {
        return doExchange(method, uri, body, true);
    }

    private JsonNode doExchange(HttpMethod method, String uri, Object body, boolean nullOn404) {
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
            log.warn("Flink REST 不可达 {} {}: {}", method, uri, e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Flink REST 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Flink 响应解析失败: " + e.getMessage(), e);
        }
    }
}
