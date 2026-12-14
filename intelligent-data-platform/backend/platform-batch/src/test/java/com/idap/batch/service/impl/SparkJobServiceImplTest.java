package com.idap.batch.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.batch.client.SparkRestClient;
import com.idap.batch.dto.JobActionResultVO;
import com.idap.batch.dto.JobStatusVO;
import com.idap.batch.entity.DeSparkJob;
import com.idap.batch.mapper.DeSparkJobMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Spark 作业服务单元测试（REST mock，不依赖 Spark 集群）。
 * 重点：/v1/submissions/create 请求体（mainClass/appArgs/appResource/sparkProperties）、
 * driverState 映射回写、50300。
 */
@ExtendWith(MockitoExtension.class)
class SparkJobServiceImplTest {

    @Mock
    private DeSparkJobMapper jobMapper;

    @Mock
    private SparkRestClient sparkRestClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private SparkJobServiceImpl service(Path sqlDir) {
        return new SparkJobServiceImpl(jobMapper, sparkRestClient,
                "spark://spark-master:7077", "3.5.1", sqlDir.toString());
    }

    @Test
    void submitJarJobShouldBuildCreateSubmissionPayload(@TempDir Path dir) throws Exception {
        Path jar = dir.resolve("idap-spark-jobs-1.0.0.jar");
        Files.writeString(jar, "fake");
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setName("dws_order_daily");
        job.setJobType("JAR");
        job.setJarPath(jar.toString());
        job.setMainClass("com.idap.spark.job.OrderDailyAggJob");
        job.setAppArgs("[\"--biz-date\",\"2026-12-13\"]");
        job.setDriverMemory("1g");
        job.setExecutorMemory("2g");
        job.setExecutorCores(2);
        job.setNumExecutors(4);
        job.setStatus("CREATED");
        when(jobMapper.selectById(1L)).thenReturn(job);
        ObjectNode ok = objectMapper.createObjectNode();
        ok.put("success", true);
        ok.put("submissionId", "driver-20261214120000-0001");
        when(sparkRestClient.createSubmission(any())).thenReturn(ok);

        JobActionResultVO result = service(dir).submit(1L);

        assertEquals("SUBMITTED", result.getStatus());
        assertEquals("driver-20261214120000-0001", result.getSparkSubmissionId());
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(sparkRestClient).createSubmission(captor.capture());
        Map<String, Object> payload = captor.getValue();
        assertEquals("CreateSubmissionRequest", payload.get("action"));
        assertEquals("file:" + jar, payload.get("appResource"));
        assertEquals("com.idap.spark.job.OrderDailyAggJob", payload.get("mainClass"));
        assertEquals(List.of("--biz-date", "2026-12-13"), payload.get("appArgs"));
        @SuppressWarnings("unchecked")
        Map<String, String> props = (Map<String, String>) payload.get("sparkProperties");
        assertEquals("spark://spark-master:7077", props.get("spark.master"));
        assertEquals("cluster", props.get("spark.submit.deployMode"));
        assertEquals("IDAP-dws_order_daily", props.get("spark.app.name"));
        assertEquals("2g", props.get("spark.executor.memory"));
        assertEquals("4", props.get("spark.executor.instances"));
    }

    @Test
    void submitSqlJobShouldUseSparkSqlRunnerWithSqlFile(@TempDir Path dir) {
        DeSparkJob job = new DeSparkJob();
        job.setId(7L);
        job.setName("adhoc-sql");
        job.setJobType("SQL");
        job.setSparkSql("SELECT 1");
        job.setStatus("CREATED");
        when(jobMapper.selectById(7L)).thenReturn(job);
        ObjectNode ok = objectMapper.createObjectNode();
        ok.put("success", true);
        ok.put("submissionId", "driver-sql-1");
        when(sparkRestClient.createSubmission(any())).thenReturn(ok);

        JobActionResultVO result = service(dir).submit(7L);

        assertEquals("SUBMITTED", result.getStatus());
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(sparkRestClient).createSubmission(captor.capture());
        Map<String, Object> payload = captor.getValue();
        // 主类固定 com.idap.spark.SparkSqlRunnerJob，--sql-file 指向共享卷写入的 SQL
        assertEquals("com.idap.spark.SparkSqlRunnerJob", payload.get("mainClass"));
        @SuppressWarnings("unchecked")
        List<String> args = (List<String>) payload.get("appArgs");
        assertEquals("--sql-file", args.get(0));
        assertEquals(dir.resolve("7.sql").toString(), args.get(1));
        assertTrue(Files.exists(dir.resolve("7.sql")));
    }

    @Test
    void submitRejectedShouldRecordError() {
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setName("x");
        job.setJobType("JAR");
        job.setJarPath("/opt/spark-jobs/absent.jar");
        job.setMainClass("com.idap.spark.job.X");
        job.setStatus("CREATED");
        when(jobMapper.selectById(1L)).thenReturn(job);
        BizException e = assertThrows(BizException.class, () -> service(Path.of("/tmp")).submit(1L));
        // jar 不在共享卷 → 40000，不发起 REST 调用
        assertEquals(40000, e.getCode());
        verify(sparkRestClient, never()).createSubmission(any());
    }

    @Test
    void submitUnreachableShouldReturn50300(@TempDir Path dir) throws Exception {
        Path jar = dir.resolve("a.jar");
        Files.writeString(jar, "fake");
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setName("x");
        job.setJobType("JAR");
        job.setJarPath(jar.toString());
        job.setMainClass("com.idap.spark.job.X");
        job.setStatus("CREATED");
        when(jobMapper.selectById(1L)).thenReturn(job);
        when(sparkRestClient.createSubmission(any()))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Spark REST 不可达"));
        BizException e = assertThrows(BizException.class, () -> service(dir).submit(1L));
        assertEquals(50300, e.getCode());
    }

    @Test
    void statusShouldMapDriverStateAndPersist() {
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setStatus("SUBMITTED");
        job.setSparkSubmissionId("driver-1");
        when(jobMapper.selectById(1L)).thenReturn(job);
        ObjectNode status = objectMapper.createObjectNode();
        status.put("action", "ReplyStatus");
        status.put("driverState", "RUNNING");
        status.put("webUI", "http://spark-worker:8081");
        when(sparkRestClient.getStatus("driver-1")).thenReturn(status);

        JobStatusVO vo = service(Path.of("/tmp")).status(1L);

        assertEquals("RUNNING", vo.getStatus());
        assertEquals("RUNNING", vo.getDriverState());
        assertEquals("http://spark-worker:8081", vo.getWebUi());
        verify(jobMapper).update(any(), any());
    }

    @Test
    void statusKilledShouldMapStopped() {
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setStatus("RUNNING");
        job.setSparkSubmissionId("driver-1");
        when(jobMapper.selectById(1L)).thenReturn(job);
        ObjectNode status = objectMapper.createObjectNode();
        status.put("driverState", "KILLED");
        when(sparkRestClient.getStatus("driver-1")).thenReturn(status);

        JobStatusVO vo = service(Path.of("/tmp")).status(1L);
        assertEquals("STOPPED", vo.getStatus());
    }

    @Test
    void stopShouldRequireSubmissionId() {
        DeSparkJob job = new DeSparkJob();
        job.setId(1L);
        job.setStatus("CREATED");
        when(jobMapper.selectById(1L)).thenReturn(job);
        BizException e = assertThrows(BizException.class, () -> service(Path.of("/tmp")).stop(1L));
        assertEquals(40000, e.getCode());
        verify(sparkRestClient, never()).kill(anyString());
    }

    @Test
    void missingJobShouldReturn40400() {
        when(jobMapper.selectById(404L)).thenReturn(null);
        BizException e = assertThrows(BizException.class, () -> service(Path.of("/tmp")).getById(404L));
        assertEquals(40400, e.getCode());
    }
}
