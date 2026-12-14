package com.idap.common.exception;

/**
 * 统一错误码（契约 §5）。
 *
 * <p>HTTP 状态码与 code 对应：code/100 → 200/400/401/403/404/503/500。</p>
 */
public enum ErrorCode {

    /** 成功 */
    SUCCESS(200, "success"),

    /** 通用业务错误（参数校验失败等） */
    BAD_REQUEST(40000, "请求参数错误"),

    /** 用户名或密码错误 */
    LOGIN_FAILED(40001, "用户名或密码错误"),

    /** 登录失败次数过多，账号锁定 */
    ACCOUNT_LOCKED(40002, "登录失败次数过多，账号已锁定"),

    /** 账号被禁用 */
    ACCOUNT_DISABLED(40003, "账号已被禁用"),

    /** 未认证或 Token 失效 */
    UNAUTHORIZED(40100, "未认证或认证已过期"),

    /** 无权限 */
    FORBIDDEN(40300, "无访问权限"),

    /** 资源不存在 */
    NOT_FOUND(40400, "资源不存在"),

    /** 依赖的外部服务未连接/不可达 */
    SERVICE_UNAVAILABLE(50300, "依赖服务未连接"),

    /** 内部错误 */
    INTERNAL_ERROR(50000, "服务器内部错误");

    /** 业务状态码 */
    private final int code;

    /** 默认提示信息 */
    private final String message;

    ErrorCode(int code, String message) {
        this.code = code;
        this.message = message;
    }

    public int getCode() {
        return code;
    }

    public String getMessage() {
        return message;
    }

    /** 对应的 HTTP 状态码（契约：200/400/401/403/404/503/500） */
    public int httpStatus() {
        return code / 100;
    }
}
