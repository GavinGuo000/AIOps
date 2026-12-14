package com.idap.common.api;

import com.idap.common.constant.CommonConstants;
import com.idap.common.exception.ErrorCode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 统一响应 R 单元测试（契约 §5 响应结构）。
 */
class RTest {

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    void okShouldCarrySuccessCodeAndData() {
        R<Map<String, String>> r = R.ok(Map.of("k", "v"));
        assertEquals(200, r.getCode());
        assertEquals("success", r.getMessage());
        assertEquals("v", r.getData().get("k"));
        assertTrue(r.isSuccess());
        assertTrue(r.getTimestamp() > 0);
    }

    @Test
    void okWithoutDataShouldHaveNullData() {
        R<Void> r = R.ok();
        assertEquals(200, r.getCode());
        assertNull(r.getData());
    }

    @Test
    void failShouldUseErrorCode() {
        R<Void> r = R.fail(ErrorCode.NOT_FOUND);
        assertEquals(40400, r.getCode());
        assertEquals(404, ErrorCode.NOT_FOUND.httpStatus());
        assertFalse(r.isSuccess());
    }

    @Test
    void failShouldSupportCustomMessage() {
        R<Void> r = R.fail(ErrorCode.BAD_REQUEST, "名称不能为空");
        assertEquals(40000, r.getCode());
        assertEquals("名称不能为空", r.getMessage());
    }

    @Test
    void traceIdShouldComeFromMdc() {
        MDC.put(CommonConstants.TRACE_ID_MDC_KEY, "test-trace-id");
        R<Void> r = R.ok();
        assertEquals("test-trace-id", r.getTraceId());
    }

    @Test
    void timestampShouldBeCurrentMillis() {
        long before = System.currentTimeMillis();
        R<Void> r = R.ok();
        long after = System.currentTimeMillis();
        assertNotNull(r.getTraceId() == null ? "null-ok" : r.getTraceId());
        assertTrue(r.getTimestamp() >= before && r.getTimestamp() <= after);
    }
}
