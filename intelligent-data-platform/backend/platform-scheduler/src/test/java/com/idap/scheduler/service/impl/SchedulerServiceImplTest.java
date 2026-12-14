package com.idap.scheduler.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.common.exception.BizException;
import com.idap.scheduler.client.DolphinSchedulerClient;
import com.idap.scheduler.dto.SchedulerStatusVO;
import com.idap.scheduler.dto.TriggerResultVO;
import com.idap.scheduler.entity.DeSchedulerTask;
import com.idap.scheduler.mapper.DeSchedulerTaskMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 调度服务单元测试（DS REST mock，不依赖 DolphinScheduler）。
 * 重点：未配置 50300、start-process 成功/失败回写、status 探测。
 */
@ExtendWith(MockitoExtension.class)
class SchedulerServiceImplTest {

    @Mock
    private DeSchedulerTaskMapper taskMapper;

    @Mock
    private DolphinSchedulerClient dsClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private DeSchedulerTask task() {
        DeSchedulerTask task = new DeSchedulerTask();
        task.setId(1L);
        task.setName("daily-dws");
        task.setTaskType("SPARK");
        task.setDsProjectCode(1301201274592L);
        task.setDsProcessCode(1301203874304L);
        task.setParamsJson("{\"biz_date\":\"2026-12-13\"}");
        task.setEnabled(1);
        return task;
    }

    @Test
    void triggerWithoutConfigShouldReturn50300() {
        when(taskMapper.selectById(1L)).thenReturn(task());
        when(dsClient.configured()).thenReturn(false);
        BizException e = assertThrows(BizException.class,
                () -> new SchedulerServiceImpl(taskMapper, dsClient).trigger(1L));
        assertEquals(50300, e.getCode());
        assertTrue(e.getMessage().contains("未配置"));
    }

    @Test
    void triggerShouldStartProcessAndPersistSuccess() {
        when(taskMapper.selectById(1L)).thenReturn(task());
        when(dsClient.configured()).thenReturn(true);
        when(dsClient.getLatestProcessVersion(1301201274592L, 1301203874304L)).thenReturn(3L);
        when(dsClient.startProcess(eq(1301201274592L), eq(1301203874304L), eq(3L), eq("default"),
                eq("{\"biz_date\":\"2026-12-13\"}"))).thenReturn(99L);

        TriggerResultVO vo = new SchedulerServiceImpl(taskMapper, dsClient).trigger(1L);

        assertTrue(vo.getSuccess());
        assertEquals(99L, vo.getProcessInstanceId());
        verify(taskMapper).update(any(), any());
    }

    @Test
    void triggerFailureShouldPersistError() {
        when(taskMapper.selectById(1L)).thenReturn(task());
        when(dsClient.configured()).thenReturn(true);
        when(dsClient.getLatestProcessVersion(any(), any()))
                .thenThrow(new BizException(com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE,
                        "DolphinScheduler 不可达"));
        BizException e = assertThrows(BizException.class,
                () -> new SchedulerServiceImpl(taskMapper, dsClient).trigger(1L));
        assertEquals(50300, e.getCode());
        verify(taskMapper).update(any(), any());
        verify(dsClient, never()).startProcess(any(), any(), any(), any(), any());
    }

    @Test
    void triggerWithoutDsCodesShouldReturn40000() {
        DeSchedulerTask task = task();
        task.setDsProcessCode(null);
        when(taskMapper.selectById(1L)).thenReturn(task);
        when(dsClient.configured()).thenReturn(true);
        BizException e = assertThrows(BizException.class,
                () -> new SchedulerServiceImpl(taskMapper, dsClient).trigger(1L));
        assertEquals(40000, e.getCode());
    }

    @Test
    void statusUnconfiguredShouldReturnDisconnected() {
        when(taskMapper.selectCount(any())).thenReturn(2L);
        when(dsClient.configured()).thenReturn(false);
        when(dsClient.getBaseUrl()).thenReturn("");
        SchedulerStatusVO vo = new SchedulerServiceImpl(taskMapper, dsClient).status();
        assertFalse(vo.isConnected());
        assertEquals(2, vo.getTaskCount());
        assertTrue(vo.getMessage().contains("未配置"));
    }

    @Test
    void statusProbeFailureShouldReturnDisconnected() {
        when(taskMapper.selectCount(any())).thenReturn(0L);
        when(dsClient.configured()).thenReturn(true);
        when(dsClient.getBaseUrl()).thenReturn("http://dolphin-apiserver:12345/dolphinscheduler");
        when(dsClient.probe()).thenThrow(new BizException(
                com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE, "DolphinScheduler 不可达"));
        SchedulerStatusVO vo = new SchedulerServiceImpl(taskMapper, dsClient).status();
        assertFalse(vo.isConnected());
    }

    @Test
    void statusProbeSuccessShouldReturnConnected() {
        when(taskMapper.selectCount(any())).thenReturn(1L);
        when(dsClient.configured()).thenReturn(true);
        when(dsClient.getBaseUrl()).thenReturn("http://dolphin-apiserver:12345/dolphinscheduler");
        ObjectNode ok = objectMapper.createObjectNode();
        ok.put("success", true);
        when(dsClient.probe()).thenReturn(ok);
        SchedulerStatusVO vo = new SchedulerServiceImpl(taskMapper, dsClient).status();
        assertTrue(vo.isConnected());
    }
}
