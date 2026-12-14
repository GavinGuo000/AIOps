package com.idap.common.constant;

/**
 * 全仓公共常量（契约 §5/§7/§8）。
 */
public final class CommonConstants {

    private CommonConstants() {
    }

    /** 统一 API 前缀 */
    public static final String API_PREFIX = "/api/v1";

    /** MDC 中 traceId 的键名 */
    public static final String TRACE_ID_MDC_KEY = "traceId";

    /** traceId 请求/响应头 */
    public static final String TRACE_ID_HEADER = "X-Trace-Id";

    /** 无登录上下文时的默认操作人（如系统初始化、定时任务） */
    public static final String DEFAULT_OPERATOR = "system";

    /** 逻辑删除：未删除 */
    public static final int NOT_DELETED = 0;

    /** 逻辑删除：已删除 */
    public static final int DELETED = 1;

    /** 通用状态：启用 */
    public static final int STATUS_ENABLED = 1;

    /** 通用状态：禁用 */
    public static final int STATUS_DISABLED = 0;

    /** 认证头 */
    public static final String AUTHORIZATION_HEADER = "Authorization";

    /** Bearer 前缀 */
    public static final String BEARER_PREFIX = "Bearer ";

    /** Java→Python 内部调用透传的用户身份头（契约 §6） */
    public static final String USER_ID_HEADER = "X-User-Id";

    /** Java→Python 内部调用透传的用户名头（契约 §6） */
    public static final String USERNAME_HEADER = "X-Username";
}
