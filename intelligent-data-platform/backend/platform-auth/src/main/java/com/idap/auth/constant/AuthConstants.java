package com.idap.auth.constant;

/**
 * 认证模块常量（Redis 键约定）。
 */
public final class AuthConstants {

    private AuthConstants() {
    }

    /** 登录失败计数键前缀：auth:login:fail:{username} */
    public static final String LOGIN_FAIL_KEY_PREFIX = "auth:login:fail:";

    /** 账号锁定键前缀：auth:login:lock:{username} */
    public static final String LOGIN_LOCK_KEY_PREFIX = "auth:login:lock:";

    /** 登出黑名单键前缀：auth:logout:{jti}（TTL 为 Token 剩余有效期） */
    public static final String LOGOUT_KEY_PREFIX = "auth:logout:";

    /** JWT 载荷：用户名 claim */
    public static final String CLAIM_USERNAME = "username";

    /** JWT 载荷：角色列表 claim */
    public static final String CLAIM_ROLES = "roles";

    /** 角色 authority 前缀（Spring Security 约定） */
    public static final String ROLE_AUTHORITY_PREFIX = "ROLE_";
}
