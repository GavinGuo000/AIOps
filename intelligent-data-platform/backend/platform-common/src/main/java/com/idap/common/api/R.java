package com.idap.common.api;

import com.idap.common.constant.CommonConstants;
import com.idap.common.exception.ErrorCode;
import lombok.Data;
import org.slf4j.MDC;

import java.io.Serializable;

/**
 * 统一响应包装（契约 §5）。
 *
 * <pre>
 * { "code": 200, "message": "success", "data": {}, "timestamp": 1790000000000, "traceId": "..." }
 * </pre>
 *
 * @param <T> 业务数据类型
 */
@Data
public class R<T> implements Serializable {

    /** 业务状态码：200 成功；400xx 业务错误；40100 未认证；40300 无权限；40400 不存在；50300 服务未连接；50000 内部错误 */
    private int code;

    /** 提示信息 */
    private String message;

    /** 业务数据 */
    private T data;

    /** 服务端时间戳（毫秒） */
    private long timestamp;

    /** 链路追踪 ID（来自 MDC，与响应头 X-Trace-Id 一致） */
    private String traceId;

    public R() {
        this.timestamp = System.currentTimeMillis();
        this.traceId = MDC.get(CommonConstants.TRACE_ID_MDC_KEY);
    }

    public R(int code, String message, T data) {
        this();
        this.code = code;
        this.message = message;
        this.data = data;
    }

    /** 成功（无数据） */
    public static <T> R<T> ok() {
        return new R<>(ErrorCode.SUCCESS.getCode(), ErrorCode.SUCCESS.getMessage(), null);
    }

    /** 成功（携带数据） */
    public static <T> R<T> ok(T data) {
        return new R<>(ErrorCode.SUCCESS.getCode(), ErrorCode.SUCCESS.getMessage(), data);
    }

    /** 失败（按错误码枚举） */
    public static <T> R<T> fail(ErrorCode errorCode) {
        return new R<>(errorCode.getCode(), errorCode.getMessage(), null);
    }

    /** 失败（按错误码枚举 + 自定义提示） */
    public static <T> R<T> fail(ErrorCode errorCode, String message) {
        return new R<>(errorCode.getCode(), message, null);
    }

    /** 失败（自定义业务码，须符合契约 400xx 等分段） */
    public static <T> R<T> fail(int code, String message) {
        return new R<>(code, message, null);
    }

    /** 是否成功 */
    public boolean isSuccess() {
        return this.code == ErrorCode.SUCCESS.getCode();
    }
}
