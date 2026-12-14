package com.idap.common.exception;

import lombok.Getter;

/**
 * 统一业务异常（契约 §5/§8）。
 * 由 GlobalExceptionHandler 捕获并转换为统一响应 R。
 */
@Getter
public class BizException extends RuntimeException {

    /** 业务状态码（400xx/40100/40300/40400/50300/50000） */
    private final int code;

    public BizException(ErrorCode errorCode) {
        super(errorCode.getMessage());
        this.code = errorCode.getCode();
    }

    public BizException(ErrorCode errorCode, String message) {
        super(message);
        this.code = errorCode.getCode();
    }

    public BizException(int code, String message) {
        super(message);
        this.code = code;
    }

    public BizException(ErrorCode errorCode, String message, Throwable cause) {
        super(message, cause);
        this.code = errorCode.getCode();
    }

    /** 对应的 HTTP 状态码 */
    public int httpStatus() {
        return code / 100;
    }
}
