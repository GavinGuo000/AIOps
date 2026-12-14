package com.idap.batch.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.batch.dto.JobActionResultVO;
import com.idap.batch.dto.JobLogVO;
import com.idap.batch.dto.JobStatusVO;
import com.idap.batch.dto.SparkJobQuery;
import com.idap.batch.dto.SparkJobRequest;
import com.idap.batch.dto.SparkJobVO;
import com.idap.batch.service.SparkJobService;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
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
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Spark 作业控制器 MockMvc 测试（standalone）。
 */
@ExtendWith(MockitoExtension.class)
class BatchJobControllerMockMvcTest {

    @Mock
    private SparkJobService sparkJobService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new BatchJobController(sparkJobService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void pageShouldReturnUnifiedStructure() throws Exception {
        SparkJobVO vo = new SparkJobVO();
        vo.setId(1L);
        vo.setName("dws_order_daily");
        when(sparkJobService.page(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/batch/jobs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.records[0].name").value("dws_order_daily"));
    }

    @Test
    void createShouldReturnVo() throws Exception {
        SparkJobVO vo = new SparkJobVO();
        vo.setId(2L);
        when(sparkJobService.create(any())).thenReturn(vo);
        SparkJobRequest request = new SparkJobRequest();
        request.setName("x");
        mockMvc.perform(post("/api/v1/batch/jobs")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(2));
    }

    @Test
    void submitShouldReturnSubmissionId() throws Exception {
        when(sparkJobService.submit(1L))
                .thenReturn(new JobActionResultVO("SUBMITTED", "driver-1", "作业已提交至 Spark 集群"));
        mockMvc.perform(post("/api/v1/batch/jobs/1/submit"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sparkSubmissionId").value("driver-1"));
    }

    @Test
    void submitUnreachableShouldReturn50300() throws Exception {
        when(sparkJobService.submit(1L))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Spark REST 不可达"));
        mockMvc.perform(post("/api/v1/batch/jobs/1/submit"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void statusShouldReturnDriverState() throws Exception {
        JobStatusVO vo = new JobStatusVO();
        vo.setStatus("RUNNING");
        vo.setDriverState("RUNNING");
        when(sparkJobService.status(1L)).thenReturn(vo);
        mockMvc.perform(get("/api/v1/batch/jobs/1/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.driverState").value("RUNNING"));
    }

    @Test
    void logsShouldReturnEntries() throws Exception {
        when(sparkJobService.logs(1L)).thenReturn(List.of(new JobLogVO(1L, "INFO", "driverState=RUNNING")));
        mockMvc.perform(get("/api/v1/batch/jobs/1/logs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].message").value("driverState=RUNNING"));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:spark:* 编码一致
        assertEquals("hasAuthority('de:spark:list')",
                BatchJobController.class.getMethod("page", SparkJobQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:spark:create')",
                BatchJobController.class.getMethod("create", SparkJobRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:spark:submit')",
                BatchJobController.class.getMethod("submit", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:spark:stop')",
                BatchJobController.class.getMethod("stop", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
    }
}
