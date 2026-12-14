package com.idap.common.exception;

import com.idap.common.api.R;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * 全局异常处理器单元测试（直接调用处理方法，不依赖外部服务）。
 */
class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    void bizExceptionShouldReturnMappedHttpStatus() {
        ResponseEntity<R<Void>> resp =
                handler.handleBizException(new BizException(ErrorCode.NOT_FOUND, "数据源不存在"));
        assertEquals(404, resp.getStatusCode().value());
        assertNotNull(resp.getBody());
        assertEquals(40400, resp.getBody().getCode());
        assertEquals("数据源不存在", resp.getBody().getMessage());
    }

    @Test
    void serviceUnavailableShouldReturn503() {
        ResponseEntity<R<Void>> resp =
                handler.handleBizException(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Kafka 未连接"));
        assertEquals(503, resp.getStatusCode().value());
        assertNotNull(resp.getBody());
        assertEquals(50300, resp.getBody().getCode());
    }

    @Test
    void unknownExceptionShouldReturn50000() {
        ResponseEntity<R<Void>> resp = handler.handleException(new RuntimeException("boom"));
        assertEquals(500, resp.getStatusCode().value());
        assertNotNull(resp.getBody());
        assertEquals(50000, resp.getBody().getCode());
    }
}
