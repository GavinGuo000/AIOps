package com.idap.serving.service.impl;

import com.idap.common.exception.BizException;
import com.idap.serving.client.DorisJdbcClient;
import com.idap.serving.client.StreamLoadClient;
import com.idap.serving.dto.DorisQueryRequest;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.entity.DeQueryLog;
import com.idap.serving.mapper.DeQueryLogMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Doris 查询服务单元测试（Mockito，JDBC/HTTP 全部 mock）。
 * 重点：只读校验拦截记 REJECTED、LIMIT 强制、超时参数、成功/失败写 de_query_log。
 */
@ExtendWith(MockitoExtension.class)
class ServingServiceImplTest {

    @Mock
    private DorisJdbcClient dorisJdbcClient;

    @Mock
    private StreamLoadClient streamLoadClient;

    @Mock
    private DeQueryLogMapper queryLogMapper;

    private ServingServiceImpl service() {
        return new ServingServiceImpl(dorisJdbcClient, streamLoadClient, queryLogMapper, 5000, 300);
    }

    private DorisQueryRequest request(String sql) {
        DorisQueryRequest request = new DorisQueryRequest();
        request.setSql(sql);
        request.setDatabase("ads");
        return request;
    }

    @Test
    void queryShouldEnforceLimitAndLogSuccess() {
        QueryResultVO result = new QueryResultVO();
        result.setColumns(List.of("a"));
        result.setRows(List.of(List.of(1)));
        result.setRowCount(1);
        when(dorisJdbcClient.execute(anyString(), eq("ads"), anyInt(), anyInt())).thenReturn(result);

        QueryResultVO vo = service().query(request("SELECT a FROM ads_order_daily"));

        assertEquals(1, vo.getRowCount());
        // 缺 LIMIT 自动补全默认上限 1000
        verify(dorisJdbcClient).execute(eq("SELECT a FROM ads_order_daily LIMIT 1000"),
                eq("ads"), eq(1000), eq(30));
        ArgumentCaptor<DeQueryLog> captor = ArgumentCaptor.forClass(DeQueryLog.class);
        verify(queryLogMapper).insert(captor.capture());
        assertEquals("SUCCESS", captor.getValue().getStatus());
        assertEquals(1, captor.getValue().getRowCount());
    }

    @Test
    void queryShouldRespectRequestLimit() {
        QueryResultVO result = new QueryResultVO();
        result.setRowCount(0);
        when(dorisJdbcClient.execute(anyString(), any(), anyInt(), anyInt())).thenReturn(result);
        DorisQueryRequest request = request("SELECT 1");
        request.setLimit(50);
        request.setTimeoutSeconds(5);
        service().query(request);
        verify(dorisJdbcClient).execute(eq("SELECT 1 LIMIT 50"), null, 50, 5);
    }

    @Test
    void dmlShouldBeRejectedAndLogged() {
        BizException e = assertThrows(BizException.class,
                () -> service().query(request("DELETE FROM ads_order_daily")));
        assertEquals(40000, e.getCode());
        ArgumentCaptor<DeQueryLog> captor = ArgumentCaptor.forClass(DeQueryLog.class);
        verify(queryLogMapper).insert(captor.capture());
        assertEquals("REJECTED", captor.getValue().getStatus());
        assertEquals("DELETE FROM ads_order_daily", captor.getValue().getSqlText());
    }

    @Test
    void executeFailureShouldLogFailedAndPropagate() {
        when(dorisJdbcClient.execute(anyString(), any(), anyInt(), anyInt()))
                .thenThrow(new BizException(com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE,
                        "Doris 不可达"));
        BizException e = assertThrows(BizException.class,
                () -> service().query(request("SELECT 1")));
        assertEquals(50300, e.getCode());
        ArgumentCaptor<DeQueryLog> captor = ArgumentCaptor.forClass(DeQueryLog.class);
        verify(queryLogMapper).insert(captor.capture());
        assertEquals("FAILED", captor.getValue().getStatus());
    }

    @Test
    void oversizedLimitShouldBeRewritten() {
        QueryResultVO result = new QueryResultVO();
        result.setRowCount(0);
        when(dorisJdbcClient.execute(anyString(), any(), anyInt(), anyInt())).thenReturn(result);
        DorisQueryRequest request = request("SELECT * FROM t LIMIT 999999");
        request.setLimit(5000);
        service().query(request);
        verify(dorisJdbcClient).execute(eq("SELECT * FROM t LIMIT 5000"), any(), eq(5000), anyInt());
    }
}
