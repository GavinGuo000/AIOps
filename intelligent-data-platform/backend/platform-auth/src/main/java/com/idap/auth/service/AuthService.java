package com.idap.auth.service;

import com.idap.auth.dto.LoginRequest;
import com.idap.auth.dto.LoginResponse;

/**
 * 认证服务（契约 §6/§9：login/logout/me）。
 */
public interface AuthService {

    /** 登录：BCrypt 校验 + Redis 失败计数锁定，成功签发 JWT */
    LoginResponse login(LoginRequest request);

    /** 登出：将当前 Token 的 jti 写入 Redis 黑名单（TTL=剩余有效期） */
    void logout(String token);

    /** 当前登录用户信息 */
    LoginResponse.UserInfo me();
}
