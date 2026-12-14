package com.idap.web.dashboard;

import com.idap.web.dashboard.mapper.DashboardMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.TimeUnit;

/**
 * Dashboard 聚合服务（契约 §8/§13）。
 *
 * <p>统计来自 sys_*/de_* 表真实 COUNT；外部服务（ml-api/ai-api/kafka/flink/doris）
 * 逐一短超时探测，不可达时返回 connected:false 与错误原因，禁止假数据。</p>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DashboardService {

    /** HTTP 探测连接超时 */
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(2);

    /** HTTP 探测请求超时 */
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(3);

    private final DashboardMapper dashboardMapper;

    private final IntegrationProperties integrationProperties;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /** 上游列表响应解析 */
    private static final com.fasterxml.jackson.databind.ObjectMapper JSON =
            new com.fasterxml.jackson.databind.ObjectMapper();

    /** 聚合总览 */
    public Map<String, Object> overview() {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("system", systemStats());
        result.put("dataEngineering", dataEngineeringStats());
        result.put("services", serviceStatus());
        // ml/ai 统计经上游 API 探测（ml_*/ai_* 表所有权归 Python 服务，Java 不直读，契约 §7）
        result.put("ml", mlStats());
        result.put("ai", aiStats());
        return result;
    }

    /** 系统管理真实统计 */
    private Map<String, Object> systemStats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("userCount", dashboardMapper.countUsers());
        stats.put("roleCount", dashboardMapper.countRoles());
        return stats;
    }

    /** 数据工程真实统计（de_* 表） */
    private Map<String, Object> dataEngineeringStats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("datasourceCount", dashboardMapper.countDatasources());
        stats.put("dataTaskCount", dashboardMapper.countDataTasks());
        stats.put("kafkaTopicCount", dashboardMapper.countKafkaTopics());
        stats.put("flinkJobCount", dashboardMapper.countFlinkJobs());
        stats.put("runningFlinkJobCount", dashboardMapper.countRunningFlinkJobs());
        stats.put("icebergCatalogCount", dashboardMapper.countIcebergCatalogs());
        stats.put("icebergTableCount", dashboardMapper.countIcebergTables());
        stats.put("sparkJobCount", dashboardMapper.countSparkJobs());
        stats.put("qualityRuleCount", dashboardMapper.countQualityRules());
        return stats;
    }

    /** 外部服务连通性探测 */
    private Map<String, Object> serviceStatus() {
        Map<String, Object> services = new LinkedHashMap<>();
        services.put("mlApi", probeHttp("ml-api", integrationProperties.getMlApiBaseUrl() + "/health"));
        services.put("aiApi", probeHttp("ai-api", integrationProperties.getAiApiBaseUrl() + "/health"));
        services.put("flink", probeHttp("flink", integrationProperties.getFlinkRestUrl() + "/overview"));
        services.put("doris", probeHttp("doris", integrationProperties.getDorisFeHttpUrl() + "/api/bootstrap"));
        services.put("kafka", probeKafka());
        return services;
    }

    /** HTTP 健康探测：2xx 视为已连接 */
    private Map<String, Object> probeHttp(String name, String url) {
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("url", url);
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                    .timeout(REQUEST_TIMEOUT)
                    .GET()
                    .build();
            HttpResponse<Void> response = httpClient.send(request, HttpResponse.BodyHandlers.discarding());
            boolean connected = response.statusCode() >= 200 && response.statusCode() < 300;
            status.put("connected", connected);
            if (!connected) {
                status.put("error", "HTTP " + response.statusCode());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            status.put("connected", false);
            status.put("error", "探测被中断");
            log.warn("Dashboard 探测 {} 被中断", name);
        } catch (Exception e) {
            status.put("connected", false);
            status.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            log.info("Dashboard 探测 {} 不可达: {}", name, e.getMessage());
        }
        return status;
    }

    /** ml-api 数量统计（datasetCount/modelCount；不可达 connected:false、计数 null，禁止假数据） */
    private Map<String, Object> mlStats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        Long datasets = fetchTotal(integrationProperties.getMlApiBaseUrl()
                + "/api/v1/ml/datasets?page=1&size=1");
        Long models = fetchTotal(integrationProperties.getMlApiBaseUrl()
                + "/api/v1/ml/models?page=1&size=1");
        stats.put("connected", datasets != null || models != null);
        stats.put("datasetCount", datasets);
        stats.put("modelCount", models);
        return stats;
    }

    /** ai-api 数量统计（knowledgeBaseCount） */
    private Map<String, Object> aiStats() {
        Map<String, Object> stats = new LinkedHashMap<>();
        Long knowledgeBases = fetchTotal(integrationProperties.getAiApiBaseUrl()
                + "/api/v1/ai/knowledge-bases?page=1&size=1");
        stats.put("connected", knowledgeBases != null);
        stats.put("knowledgeBaseCount", knowledgeBases);
        return stats;
    }

    /**
     * 调用上游分页列表接口读取 data.total（透传当前请求 Authorization 头，
     * ml-api/ai-api 与本服务共享 JWT 密钥，契约 §6）。失败返回 null。
     */
    private Long fetchTotal(String url) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                    .timeout(REQUEST_TIMEOUT)
                    .GET();
            String authorization = currentAuthorization();
            if (authorization != null) {
                builder.header("Authorization", authorization);
            }
            HttpResponse<String> response = httpClient.send(builder.build(),
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                return null;
            }
            var total = JSON.readTree(response.body()).path("data").path("total");
            return total.isNumber() ? total.asLong() : null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception e) {
            log.info("Dashboard 统计 {} 失败: {}", url, e.getMessage());
            return null;
        }
    }

    /** 当前请求的 Authorization 头（无请求上下文时 null） */
    private String currentAuthorization() {
        var attributes = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        if (attributes instanceof org.springframework.web.context.request.ServletRequestAttributes servletAttributes) {
            return servletAttributes.getRequest().getHeader("Authorization");
        }
        return null;
    }

    /** Kafka 探测：AdminClient describeCluster（短超时，失败即未连接） */
    private Map<String, Object> probeKafka() {        Map<String, Object> status = new LinkedHashMap<>();
        String bootstrap = integrationProperties.getKafkaBootstrapServers();
        status.put("url", bootstrap);
        Properties props = new Properties();
        props.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrap);
        props.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, 2000);
        props.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 3000);
        props.put(AdminClientConfig.SOCKET_CONNECTION_SETUP_TIMEOUT_MS_CONFIG, 1000);
        props.put(AdminClientConfig.SOCKET_CONNECTION_SETUP_TIMEOUT_MAX_MS_CONFIG, 2000);
        try (AdminClient adminClient = AdminClient.create(props)) {
            String clusterId = adminClient.describeCluster().clusterId().get(4, TimeUnit.SECONDS);
            status.put("connected", true);
            status.put("clusterId", clusterId);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            status.put("connected", false);
            status.put("error", "探测被中断");
        } catch (Exception e) {
            status.put("connected", false);
            status.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            log.info("Dashboard 探测 kafka 不可达: {}", e.getMessage());
        }
        return status;
    }
}
