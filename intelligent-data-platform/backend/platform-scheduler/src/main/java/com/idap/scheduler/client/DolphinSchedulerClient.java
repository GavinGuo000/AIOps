package com.idap.scheduler.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.util.StreamUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;

/**
 * DolphinScheduler 3.2 REST 客户端（token 认证，契约 §8 DOLPHINSCHEDULER_BASE_URL）。
 *
 * <p>API：GET /projects/list（连通性探测）；
 * GET /projects/{projectCode}/process/definitions/{processCode}（取最新版本）；
 * POST /projects/{projectCode}/process-instance/start（start-process，form 参数，
 * DS 3.2 手动触发即立即执行一次流程实例）。</p>
 *
 * <p>baseUrl 未配置（空）时 configured()=false，服务层据此返回 50300 未连接。</p>
 */
@Slf4j
@Component
public class DolphinSchedulerClient {

    /** DS 时间参数格式 */
    private static final DateTimeFormatter DS_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final String baseUrl;

    private final String token;

    private final RestClient restClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public DolphinSchedulerClient(
            @Value("${DOLPHINSCHEDULER_BASE_URL:}") String baseUrl,
            @Value("${DOLPHINSCHEDULER_TOKEN:}") String token) {
        this.baseUrl = baseUrl == null ? "" : baseUrl.replaceAll("/+$", "");
        this.token = token;
        if (StringUtils.hasText(this.baseUrl)) {
            HttpClient httpClient = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(3))
                    .build();
            JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
            factory.setReadTimeout(Duration.ofSeconds(30));
            this.restClient = RestClient.builder().baseUrl(this.baseUrl).requestFactory(factory).build();
        } else {
            this.restClient = null;
        }
    }

    /** DOLPHINSCHEDULER_BASE_URL 是否已配置 */
    public boolean configured() {
        return StringUtils.hasText(baseUrl);
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    /**
     * 连通性探测：GET /projects/list?projectName=&pageNo=1&pageSize=1。
     * 返回响应 JSON（success/totalList）；不可达抛 50300。
     */
    public JsonNode probe() {
        return exchange(MediaType.APPLICATION_FORM_URLENCODED,
                Map.of("pageNo", "1", "pageSize", "1"), "/projects/list?projectName=&pageNo=1&pageSize=1",
                HttpMethod.GET);
    }

    /**
     * 查询流程定义最新版本（start-process 必填 processDefinitionVersion）。
     * GET /projects/{projectCode}/process/definitions/{processCode} → data.version。
     */
    public long getLatestProcessVersion(long projectCode, long processCode) {
        JsonNode node = exchange(null, null,
                "/projects/" + projectCode + "/process/definitions/" + processCode, HttpMethod.GET);
        if (!node.path("success").asBoolean(false)) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "DS 流程定义查询失败: " + node.path("msg").asText());
        }
        long version = node.path("data").path("version").asLong(0);
        if (version <= 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "DS 流程定义无版本号: " + processCode);
        }
        return version;
    }

    /**
     * 启动流程实例（立即执行一次）：
     * POST /projects/{projectCode}/process-instance/start，form 参数（DS 3.2）。
     *
     * @return 流程实例 ID（data.id）
     */
    public long startProcess(long projectCode, long processCode, long processDefinitionVersion,
                             String tenantCode, String startParamsJson) {
        String now = LocalDateTime.now().format(DS_TIME);
        String scheduleTime = "[{\"startTime\":\"" + now + "\",\"endTime\":\"" + now + "\"}]";
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("processDefinitionVersion", String.valueOf(processDefinitionVersion));
        form.add("scheduleTime", scheduleTime);
        form.add("failureStrategy", "CONTINUE");
        form.add("warningType", "NONE");
        form.add("warningGroupId", "1");
        form.add("runMode", "RUN_MODE_SERIAL");
        form.add("taskDependenceJson", "{}");
        form.add("tenantCode", StringUtils.hasText(tenantCode) ? tenantCode : "default");
        if (StringUtils.hasText(startParamsJson)) {
            form.add("startParams", startParamsJson);
        }
        String uri = "/projects/" + projectCode + "/process-instance/start";
        try {
            String text = postForm(uri, form);
            JsonNode node = objectMapper.readTree(text);
            if (!node.path("success").asBoolean(false)) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "DS 启动流程失败: " + node.path("msg").asText(text));
            }
            return node.path("data").path("id").asLong(0);
        } catch (ResourceAccessException e) {
            log.warn("DolphinScheduler 不可达: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "DolphinScheduler 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "DS 响应解析失败: " + e.getMessage(), e);
        }
    }

    // ---------- 内部 ----------

    private JsonNode exchange(MediaType contentType, Map<String, String> form, String uri, HttpMethod method) {
        if (!configured()) {
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "DolphinScheduler 未配置");
        }
        try {
            String text = method == HttpMethod.GET
                    ? restClient.get().uri(uri).headers(this::auth).exchange((request, response) ->
                    StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8))
                    : restClient.post().uri(uri).contentType(contentType).headers(this::auth)
                    .body(form).exchange((request, response) ->
                            StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8));
            JsonNode node = objectMapper.readTree(text);
            // DS 以 HTTP 200 + success:false 表达业务错误
            if (!node.path("success").asBoolean(false)) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "DS 接口返回失败: " + node.path("msg").asText(text));
            }
            return node;
        } catch (ResourceAccessException e) {
            log.warn("DolphinScheduler 不可达: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "DolphinScheduler 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "DS 响应解析失败: " + e.getMessage(), e);
        }
    }

    private String postForm(String uri, MultiValueMap<String, String> form) {
        if (!configured()) {
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "DolphinScheduler 未配置");
        }
        return restClient.post().uri(uri)
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .headers(this::auth)
                .body(form)
                .exchange((request, response) ->
                        StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8));
    }

    /** DS token 认证头 */
    private void auth(org.springframework.http.HttpHeaders headers) {
        if (StringUtils.hasText(token)) {
            headers.set("token", token);
        }
    }

    /** 内部方法枚举 */
    private enum HttpMethod {
        GET, POST
    }
}
