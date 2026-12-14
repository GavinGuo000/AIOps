package com.idap.lakehouse.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * SparkSqlRunnerJob 提交客户端（data-engineering/batch/spark/README.md 约定）。
 *
 * <p>经 Spark Standalone REST http://spark-master:6066/v1/submissions/create 提交
 * 主类 com.idap.spark.SparkSqlRunnerJob，--sql-file 指向共享卷维护模板
 * （/opt/spark-jobs/sql/maintenance/*.sql），--var KEY=VALUE 渲染模板占位符。
 * 连接失败/非 2xx 统一 50300（契约 §5）。</p>
 */
@Slf4j
@Component
public class SparkSqlRunnerClient {

    /** 通用 SQL 运行器主类（契约 §8 维护提交约定） */
    public static final String MAIN_CLASS = "com.idap.spark.SparkSqlRunnerJob";

    private final RestClient restClient;

    private final String appResource;

    private final String sparkMaster;

    private final String sparkVersion;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public SparkSqlRunnerClient(
            @Value("${SPARK_MASTER_REST_URL:http://spark-master:6066}") String restUrl,
            @Value("${SPARK_MASTER_URL:spark://spark-master:7077}") String sparkMaster,
            @Value("${SPARK_JOBS_JAR:/opt/spark-jobs/idap-spark-jobs-1.0.0.jar}") String jarPath,
            @Value("${SPARK_VERSION:3.5.1}") String sparkVersion) {
        this.sparkMaster = sparkMaster;
        this.sparkVersion = sparkVersion;
        // appResource 须 file: 前缀（Standalone REST 约定）
        this.appResource = jarPath.startsWith("file:") ? jarPath : "file:" + jarPath;
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(httpClient);
        factory.setReadTimeout(Duration.ofSeconds(30));
        this.restClient = RestClient.builder().baseUrl(restUrl).requestFactory(factory).build();
    }

    /**
     * 提交 SQL 运行器作业。
     *
     * @param appName 应用名（Spark UI 展示）
     * @param appArgs 程序参数（--sql-file / --var 序列）
     * @return Spark submissionId
     */
    public String submit(String appName, List<String> appArgs) {
        Map<String, Object> sparkProperties = new LinkedHashMap<>();
        sparkProperties.put("spark.master", sparkMaster);
        sparkProperties.put("spark.submit.deployMode", "cluster");
        sparkProperties.put("spark.app.name", appName);
        sparkProperties.put("spark.driver.memory", "1g");
        sparkProperties.put("spark.executor.memory", "1g");
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("action", "CreateSubmissionRequest");
        payload.put("appResource", appResource);
        payload.put("clientSparkVersion", sparkVersion);
        payload.put("mainClass", MAIN_CLASS);
        payload.put("appArgs", appArgs);
        payload.put("sparkProperties", sparkProperties);
        try {
            String text = restClient.post().uri("/v1/submissions/create")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(payload)
                    .exchange((request, response) -> StreamUtils.copyToString(
                            response.getBody(), StandardCharsets.UTF_8));
            JsonNode node = objectMapper.readTree(text);
            if (!node.path("success").asBoolean(false)) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "Spark 提交被拒绝: " + node.path("message").asText(text));
            }
            String submissionId = node.path("submissionId").asText(null);
            log.info("SparkSqlRunnerJob 已提交 app={} submissionId={}", appName, submissionId);
            return submissionId;
        } catch (ResourceAccessException e) {
            log.warn("Spark REST 不可达: {}", e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Spark REST 不可达: " + e.getMessage(), e);
        } catch (IOException e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "Spark 提交响应解析失败: " + e.getMessage(), e);
        }
    }
}
