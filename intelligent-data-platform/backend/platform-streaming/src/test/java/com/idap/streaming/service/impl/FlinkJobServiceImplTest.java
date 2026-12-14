package com.idap.streaming.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.common.exception.BizException;
import com.idap.streaming.client.FlinkRestClient;
import com.idap.streaming.dto.FlinkJobRequest;
import com.idap.streaming.dto.FlinkJobVO;
import com.idap.streaming.dto.JobActionResultVO;
import com.idap.streaming.dto.JobStatusVO;
import com.idap.streaming.entity.DeFlinkJob;
import com.idap.streaming.mapper.DeFlinkJobMapper;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Flink 作业服务单元测试（Mockito，REST 全部 mock，不依赖外部集群）。
 * 重点：submit 请求体（entryClass/programArgsList/parallelism）、jar 复用上传、状态映射、50300。
 */
@ExtendWith(MockitoExtension.class)
class FlinkJobServiceImplTest {

    @Mock
    private DeFlinkJobMapper jobMapper;

    @Mock
    private FlinkRestClient flinkRestClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private DeFlinkJob jarJob(Path jar) {
        DeFlinkJob job = new DeFlinkJob();
        job.setId(1L);
        job.setName("ods2dwd");
        job.setJobType("JAR");
        job.setJarPath(jar.toString());
        job.setEntryClass("com.idap.streaming.job.OdsToDwdJob");
        job.setParallelism(2);
        job.setCheckpointIntervalMs(30000L);
        job.setStatus("CREATED");
        return job;
    }

    @Test
    void submitShouldUploadMissingJarAndRunWithEntryClassAndArgs(@TempDir Path dir) throws Exception {
        Path jar = dir.resolve("idap-flink-jobs-1.0.0.jar");
        Files.writeString(jar, "fake-jar");
        DeFlinkJob job = jarJob(jar);
        job.setJobConfig("{\"kafka.bootstrap\":\"kafka:9092\",\"parallelism\":2}");
        when(jobMapper.selectById(1L)).thenReturn(job);
        // /jars 列表无同名 jar → 触发上传
        ObjectNode jars = objectMapper.createObjectNode();
        jars.set("files", objectMapper.createArrayNode());
        when(flinkRestClient.listJars()).thenReturn(jars);
        when(flinkRestClient.uploadJar(jar)).thenReturn("/tmp/flink-web-abc/idap-flink-jobs-1.0.0.jar");
        when(flinkRestClient.runJar(anyString(), any())).thenReturn("flink-job-1");

        JobActionResultVO result = new FlinkJobServiceImpl(jobMapper, flinkRestClient).submit(1L);

        assertEquals("SUBMITTED", result.getStatus());
        assertEquals("flink-job-1", result.getFlinkJobId());
        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(flinkRestClient).runJar(eq("/tmp/flink-web-abc/idap-flink-jobs-1.0.0.jar"), captor.capture());
        Map<String, Object> body = captor.getValue();
        assertEquals("com.idap.streaming.job.OdsToDwdJob", body.get("entryClass"));
        assertEquals(2, body.get("parallelism"));
        @SuppressWarnings("unchecked")
        List<String> args = (List<String>) body.get("programArgsList");
        // job_config 展开 + checkpoint 间隔追加
        assertEquals(List.of("--kafka.bootstrap", "kafka:9092", "--parallelism", "2",
                "--checkpoint.interval.ms", "30000"), args);
    }

    @Test
    void submitShouldReuseAlreadyUploadedJar(@TempDir Path dir) throws Exception {
        Path jar = dir.resolve("ods2dwd.jar");
        Files.writeString(jar, "fake-jar");
        when(jobMapper.selectById(1L)).thenReturn(jarJob(jar));
        ObjectNode jars = objectMapper.createObjectNode();
        ArrayNode files = objectMapper.createArrayNode();
        ObjectNode entry = objectMapper.createObjectNode();
        entry.put("id", "/tmp/flink-web-xyz/ods2dwd.jar");
        entry.put("name", "ods2dwd.jar");
        files.add(entry);
        jars.set("files", files);
        when(flinkRestClient.listJars()).thenReturn(jars);
        when(flinkRestClient.runJar(anyString(), any())).thenReturn("flink-job-2");

        new FlinkJobServiceImpl(jobMapper, flinkRestClient).submit(1L);

        verify(flinkRestClient, never()).uploadJar(any());
        verify(flinkRestClient).runJar(eq("/tmp/flink-web-xyz/ods2dwd.jar"), any());
    }

    @Test
    void submitMissingJarFileShouldFail40000() {
        when(jobMapper.selectById(1L)).thenReturn(jarJob(Path.of("/opt/flink-jobs/absent.jar")));
        BizException e = assertThrows(BizException.class,
                () -> new FlinkJobServiceImpl(jobMapper, flinkRestClient).submit(1L));
        assertEquals(40000, e.getCode());
        assertTrue(e.getMessage().contains("共享卷"));
    }

    @Test
    void submitUnreachableShouldFail50300(@TempDir Path dir) throws Exception {
        Path jar = dir.resolve("x.jar");
        Files.writeString(jar, "fake");
        when(jobMapper.selectById(1L)).thenReturn(jarJob(jar));
        when(flinkRestClient.listJars())
                .thenThrow(new BizException(com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE));
        BizException e = assertThrows(BizException.class,
                () -> new FlinkJobServiceImpl(jobMapper, flinkRestClient).submit(1L));
        assertEquals(50300, e.getCode());
    }

    @Test
    void stopShouldRequireFlinkJobId() {
        DeFlinkJob job = new DeFlinkJob();
        job.setId(1L);
        job.setStatus("CREATED");
        when(jobMapper.selectById(1L)).thenReturn(job);
        BizException e = assertThrows(BizException.class,
                () -> new FlinkJobServiceImpl(jobMapper, flinkRestClient).stop(1L));
        assertEquals(40000, e.getCode());
    }

    @Test
    void statusShouldMapFlinkStateAndPersist() {
        DeFlinkJob job = new DeFlinkJob();
        job.setId(1L);
        job.setStatus("SUBMITTED");
        job.setFlinkJobId("jid");
        when(jobMapper.selectById(1L)).thenReturn(job);
        ObjectNode detail = objectMapper.createObjectNode();
        detail.put("state", "RUNNING");
        when(flinkRestClient.getJob("jid")).thenReturn(detail);

        JobStatusVO vo = new FlinkJobServiceImpl(jobMapper, flinkRestClient).status(1L);

        assertEquals("RUNNING", vo.getStatus());
        assertEquals("RUNNING", vo.getFlinkState());
        verify(jobMapper).update(any(), any());
    }

    @Test
    void statusNotFoundShouldConvergeStopped() {
        DeFlinkJob job = new DeFlinkJob();
        job.setId(1L);
        job.setStatus("RUNNING");
        job.setFlinkJobId("gone");
        when(jobMapper.selectById(1L)).thenReturn(job);
        when(flinkRestClient.getJob("gone")).thenReturn(null);

        JobStatusVO vo = new FlinkJobServiceImpl(jobMapper, flinkRestClient).status(1L);

        assertEquals("STOPPED", vo.getStatus());
    }

    @Test
    void clusterOverviewUnreachableShouldReturnDisconnected() {
        when(flinkRestClient.getClusterOverview())
                .thenThrow(new BizException(com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE,
                        "Flink REST 不可达"));
        var vo = new FlinkJobServiceImpl(jobMapper, flinkRestClient).clusterOverview();
        assertFalse(vo.isConnected());
        assertTrue(vo.getMessage().contains("不可达"));
    }

    @Test
    void createShouldMergeSqlIntoJobConfig() {
        when(jobMapper.selectCount(any())).thenReturn(0L);
        FlinkJobRequest request = new FlinkJobRequest();
        request.setName("sql-job");
        request.setJobType("SQL");
        request.setSql("INSERT INTO kafka_sink SELECT * FROM src");
        request.setDescription("演示 SQL 作业");

        FlinkJobVO vo = new FlinkJobServiceImpl(jobMapper, flinkRestClient).create(request);

        ArgumentCaptor<DeFlinkJob> captor = ArgumentCaptor.forClass(DeFlinkJob.class);
        verify(jobMapper).insert(captor.capture());
        assertTrue(captor.getValue().getJobConfig().contains("INSERT INTO kafka_sink"));
        assertEquals("演示 SQL 作业", vo.getDescription());
        assertEquals("INSERT INTO kafka_sink SELECT * FROM src", vo.getSql());
    }

    @Test
    void missingJobShouldFail40400() {
        when(jobMapper.selectById(404L)).thenReturn(null);
        BizException e = assertThrows(BizException.class,
                () -> new FlinkJobServiceImpl(jobMapper, flinkRestClient).getById(404L));
        assertEquals(40400, e.getCode());
    }
}
