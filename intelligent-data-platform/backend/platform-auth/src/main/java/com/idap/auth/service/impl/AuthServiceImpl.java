package com.idap.auth.service.impl;

import com.idap.auth.config.LoginProperties;
import com.idap.auth.constant.AuthConstants;
import com.idap.auth.dto.LoginRequest;
import com.idap.auth.dto.LoginResponse;
import com.idap.auth.dto.LoginUser;
import com.idap.auth.jwt.JwtUtil;
import com.idap.auth.service.AuthService;
import com.idap.auth.service.LoginUserLoader;
import com.idap.auth.util.SecurityUtil;
import com.idap.common.constant.CommonConstants;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Date;
import java.util.concurrent.TimeUnit;

/**
 * 认证服务实现（契约 §6）。
 *
 * <p>登录失败计数与锁定存 Redis：
 * auth:login:fail:{username} 计数（窗口=锁定时长），达到 LOGIN_MAX_FAIL_COUNT 后
 * 写入 auth:login:lock:{username}（TTL=LOGIN_LOCK_MINUTES 分钟）。</p>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuthServiceImpl implements AuthService {

    private final LoginUserLoader loginUserLoader;

    private final PasswordEncoder passwordEncoder;

    private final JwtUtil jwtUtil;

    private final StringRedisTemplate redisTemplate;

    private final LoginProperties loginProperties;

    @Override
    public LoginResponse login(LoginRequest request) {
        String username = request.getUsername();
        String lockKey = AuthConstants.LOGIN_LOCK_KEY_PREFIX + username;

        // 1. 锁定检查
        Long lockTtl = redisTemplate.getExpire(lockKey, TimeUnit.SECONDS);
        if (lockTtl != null && lockTtl > 0) {
            long minutes = Math.max(1, (lockTtl + 59) / 60);
            throw new BizException(ErrorCode.ACCOUNT_LOCKED,
                    "登录失败次数过多，账号已锁定，请 " + minutes + " 分钟后重试");
        }

        // 2. 装配用户（不存在与密码错误返回同一提示，避免暴露用户名是否存在）
        LoginUser loginUser = loginUserLoader.loadByUsername(username);
        if (loginUser == null || !passwordEncoder.matches(request.getPassword(), loginUser.getPassword())) {
            recordLoginFailure(username);
            throw new BizException(ErrorCode.LOGIN_FAILED);
        }

        // 3. 状态检查
        if (loginUser.getStatus() == null || loginUser.getStatus() != CommonConstants.STATUS_ENABLED) {
            throw new BizException(ErrorCode.ACCOUNT_DISABLED);
        }

        // 4. 登录成功：清空失败计数，签发 Token
        redisTemplate.delete(AuthConstants.LOGIN_FAIL_KEY_PREFIX + username);
        String token = jwtUtil.generateToken(loginUser.getId(), loginUser.getUsername(), loginUser.getRoles());
        log.info("用户登录成功 username={}", username);
        return LoginResponse.builder()
                .token(token)
                .expiresIn(jwtUtil.getExpireSeconds())
                .user(LoginResponse.toUserInfo(loginUser))
                .build();
    }

    @Override
    public void logout(String token) {
        if (token == null || token.isBlank()) {
            return;
        }
        try {
            Claims claims = jwtUtil.parseToken(token);
            String jti = claims.getId();
            Date expiration = claims.getExpiration();
            long remainingMillis = expiration.getTime() - System.currentTimeMillis();
            if (jti != null && remainingMillis > 0) {
                // 黑名单 TTL 与 Token 剩余有效期一致，过期自动清理
                redisTemplate.opsForValue().set(AuthConstants.LOGOUT_KEY_PREFIX + jti, "1",
                        Duration.ofMillis(remainingMillis));
            }
            log.info("用户登出 username={}", claims.get(AuthConstants.CLAIM_USERNAME));
        } catch (JwtException | IllegalArgumentException e) {
            // 无效 Token 无需拉黑，登出幂等返回成功
            log.warn("登出时 Token 无效，忽略: {}", e.getMessage());
        }
    }

    @Override
    public LoginResponse.UserInfo me() {
        LoginUser loginUser = SecurityUtil.getLoginUser();
        if (loginUser == null) {
            throw new BizException(ErrorCode.UNAUTHORIZED);
        }
        return LoginResponse.toUserInfo(loginUser);
    }

    /** 记录登录失败：计数达到上限后锁定账号 */
    private void recordLoginFailure(String username) {
        String failKey = AuthConstants.LOGIN_FAIL_KEY_PREFIX + username;
        Long count = redisTemplate.opsForValue().increment(failKey);
        if (count != null && count == 1L) {
            // 首次失败设置计数窗口，避免历史失败永久累计
            redisTemplate.expire(failKey, Duration.ofMinutes(loginProperties.getLoginLockMinutes()));
        }
        if (count != null && count >= loginProperties.getLoginMaxFailCount()) {
            redisTemplate.opsForValue().set(AuthConstants.LOGIN_LOCK_KEY_PREFIX + username, "1",
                    Duration.ofMinutes(loginProperties.getLoginLockMinutes()));
            redisTemplate.delete(failKey);
            log.warn("登录失败达到上限，账号锁定 username={} lockMinutes={}",
                    username, loginProperties.getLoginLockMinutes());
        }
    }
}
