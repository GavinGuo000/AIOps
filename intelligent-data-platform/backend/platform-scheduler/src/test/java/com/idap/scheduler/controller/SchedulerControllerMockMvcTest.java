package com.idap.scheduler.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.scheduler.dto.SchedulerTaskQuery;
import com.idap.scheduler.dto.SchedulerTaskRequest;
import com.idap.scheduler.dto.SchedulerTaskVO;
import com.idap.scheduler.dto.TriggerResultVO;
import com.idap.scheduler.service.SchedulerService;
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
 * 调度控制器 MockMvc 测试（standalone）。
 */
@ExtendWith(MockitoExtension.class)
class SchedulerControllerMockMvcTest {

    @Mock
    private SchedulerService schedulerService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new SchedulerController(schedulerService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void pageShouldReturnUnifiedStructure() throws Exception {
        SchedulerTaskVO vo = new SchedulerTaskVO();
        vo.setId(1L);
        vo.setName("daily-dws");
        vo.setCron("0 0 2 * * ?");
        when(schedulerService.page(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/scheduler/tasks"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].cron").value("0 0 2 * * ?"));
    }

    @Test
    void createShouldReturnVo() throws Exception {
        SchedulerTaskVO vo = new SchedulerTaskVO();
        vo.setId(2L);
        when(schedulerService.create(any())).thenReturn(vo);
        SchedulerTaskRequest request = new SchedulerTaskRequest();
        request.setName("t");
        mockMvc.perform(post("/api/v1/scheduler/tasks")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(2));
    }

    @Test
    void triggerShouldReturnInstanceId() throws Exception {
        when(schedulerService.trigger(1L)).thenReturn(new TriggerResultVO(true, 99L, "流程实例已启动: 99"));
        mockMvc.perform(post("/api/v1/scheduler/tasks/1/trigger"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.processInstanceId").value(99));
    }

    @Test
    void triggerUnconfiguredShouldReturn50300() throws Exception {
        when(schedulerService.trigger(1L))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "DolphinScheduler 未配置"));
        mockMvc.perform(post("/api/v1/scheduler/tasks/1/trigger"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void statusShouldReturnConnectedFlag() throws Exception {
        com.idap.scheduler.dto.SchedulerStatusVO vo = new com.idap.scheduler.dto.SchedulerStatusVO();
        vo.setConnected(false);
        vo.setMessage("DOLPHINSCHEDULER_BASE_URL 未配置");
        when(schedulerService.status()).thenReturn(vo);
        mockMvc.perform(get("/api/v1/scheduler/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.connected").value(false));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 scheduler:* 编码一致
        assertEquals("hasAuthority('scheduler:task:list')",
                SchedulerController.class.getMethod("page", SchedulerTaskQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('scheduler:task:trigger')",
                SchedulerController.class.getMethod("trigger", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('scheduler:status:view')",
                SchedulerController.class.getMethod("status")
                        .getAnnotation(PreAuthorize.class).value());
    }
}
