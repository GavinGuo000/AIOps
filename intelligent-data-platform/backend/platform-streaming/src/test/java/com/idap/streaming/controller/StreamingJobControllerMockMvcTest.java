package com.idap.streaming.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.streaming.dto.FlinkClusterOverviewVO;
import com.idap.streaming.dto.FlinkJobQuery;
import com.idap.streaming.dto.FlinkJobRequest;
import com.idap.streaming.dto.FlinkJobVO;
import com.idap.streaming.dto.JobActionResultVO;
import com.idap.streaming.dto.JobLogVO;
import com.idap.streaming.dto.JobStatusVO;
import com.idap.streaming.service.FlinkJobService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Flink 作业控制器 MockMvc 测试（standalone，不依赖 Spring 容器/集群）。
 * 覆盖统一响应、参数校验、50300 降级与权限注解（与 05_seed.sql de:flink:* 一致）。
 */
@ExtendWith(MockitoExtension.class)
class StreamingJobControllerMockMvcTest {

    @Mock
    private FlinkJobService flinkJobService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private StreamingJobController controller;

    @BeforeEach
    void setUp() {
        controller = new StreamingJobController(flinkJobService);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void pageShouldReturnUnifiedStructure() throws Exception {
        FlinkJobVO vo = new FlinkJobVO();
        vo.setId(1L);
        vo.setName("ods2dwd");
        vo.setStatus("RUNNING");
        when(flinkJobService.page(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));

        mockMvc.perform(get("/api/v1/streaming/jobs").param("page", "1").param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.records[0].name").value("ods2dwd"))
                .andExpect(jsonPath("$.data.total").value(1));
    }

    @Test
    void createWithBlankNameShouldReturn40000() throws Exception {
        FlinkJobRequest request = new FlinkJobRequest();
        request.setName("");
        mockMvc.perform(post("/api/v1/streaming/jobs")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void submitShouldReturnFlinkJobId() throws Exception {
        when(flinkJobService.submit(1L)).thenReturn(new JobActionResultVO("SUBMITTED", "jid-1", "作业已提交至 Flink 集群"));
        mockMvc.perform(post("/api/v1/streaming/jobs/1/submit"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.flinkJobId").value("jid-1"))
                .andExpect(jsonPath("$.data.status").value("SUBMITTED"));
    }

    @Test
    void submitUnreachableShouldReturn50300() throws Exception {
        when(flinkJobService.submit(1L))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Flink REST 不可达"));
        mockMvc.perform(post("/api/v1/streaming/jobs/1/submit"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void statusShouldReturnState() throws Exception {
        JobStatusVO vo = new JobStatusVO();
        vo.setStatus("RUNNING");
        vo.setFlinkState("RUNNING");
        vo.setFlinkJobId("jid");
        when(flinkJobService.status(1L)).thenReturn(vo);
        mockMvc.perform(get("/api/v1/streaming/jobs/1/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.flinkState").value("RUNNING"));
    }

    @Test
    void logsShouldReturnEntries() throws Exception {
        when(flinkJobService.logs(1L)).thenReturn(List.of(new JobLogVO(1L, "ERROR", "java.lang.RuntimeException")));
        mockMvc.perform(get("/api/v1/streaming/jobs/1/logs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].level").value("ERROR"));
    }

    @Test
    void overviewShouldReturnDisconnectedWithoutError() throws Exception {
        FlinkClusterOverviewVO vo = new FlinkClusterOverviewVO();
        vo.setConnected(false);
        vo.setMessage("Flink REST 不可达");
        when(flinkJobService.clusterOverview()).thenReturn(vo);
        mockMvc.perform(get("/api/v1/streaming/flink/overview"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.connected").value(false));
    }

    @Test
    void deleteNotFoundShouldReturn40400() throws Exception {
        doThrow(new BizException(ErrorCode.NOT_FOUND)).when(flinkJobService).delete(404L);
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .delete("/api/v1/streaming/jobs/404"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value(40400));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:flink:* 编码一致
        assertEquals("hasAuthority('de:flink:list')",
                StreamingJobController.class.getMethod("page", FlinkJobQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:create')",
                StreamingJobController.class.getMethod("create", FlinkJobRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:edit')",
                StreamingJobController.class.getMethod("update", Long.class, FlinkJobRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:delete')",
                StreamingJobController.class.getMethod("delete", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:submit')",
                StreamingJobController.class.getMethod("submit", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:stop')",
                StreamingJobController.class.getMethod("stop", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:flink:list')",
                StreamingJobController.class.getMethod("clusterOverview")
                        .getAnnotation(PreAuthorize.class).value());
    }
}
