package com.idap.common.exception;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 业务异常与错误码映射单元测试。
 */
class BizExceptionTest {

    @Test
    void shouldMapErrorCodeToHttpStatus() {
        assertEquals(200, ErrorCode.SUCCESS.httpStatus());
        assertEquals(400, ErrorCode.BAD_REQUEST.httpStatus());
        assertEquals(401, ErrorCode.UNAUTHORIZED.httpStatus());
        assertEquals(403, ErrorCode.FORBIDDEN.httpStatus());
        assertEquals(404, ErrorCode.NOT_FOUND.httpStatus());
        assertEquals(503, ErrorCode.SERVICE_UNAVAILABLE.httpStatus());
        assertEquals(500, ErrorCode.INTERNAL_ERROR.httpStatus());
    }

    @Test
    void shouldCarryCodeAndMessage() {
        BizException e = new BizException(ErrorCode.NOT_FOUND, "用户不存在");
        assertEquals(40400, e.getCode());
        assertEquals("用户不存在", e.getMessage());
        assertEquals(404, e.httpStatus());
    }

    @Test
    void shouldSupportCustomBizCode() {
        BizException e = new BizException(40001, "用户名或密码错误");
        assertEquals(40001, e.getCode());
        assertEquals(400, e.httpStatus());
    }

    @Test
    void shouldKeepCause() {
        IllegalStateException cause = new IllegalStateException("root");
        BizException e = new BizException(ErrorCode.INTERNAL_ERROR, "包装异常", cause);
        assertEquals(cause, e.getCause());
        assertEquals(50000, e.getCode());
    }
}
