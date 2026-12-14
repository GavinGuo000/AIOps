package com.idap.auth.service.impl;

import com.idap.auth.config.JwtProperties;
import com.idap.auth.config.LoginProperties;
import com.idap.auth.dto.LoginRequest;
import com.idap.auth.dto.LoginResponse;
import com.idap.auth.dto.LoginUser;
import com.idap.auth.jwt.JwtUtil;
import com.idap.auth.service.LoginUserLoader;
import com.idap.common.exception.BizException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 登录服务单元测试（Mockito，不依赖 Redis/数据库外部服务）。
 */
@ExtendWith(MockitoExtension.class)
class AuthServiceImplTest {

    @Mock
    private LoginUserLoader loginUserLoader;

    @Mock
    private StringRedisTemplate redisTemplate;

    @Mock
    private ValueOperations<String, String> valueOperations;

    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    private AuthServiceImpl authService;

    private LoginUser adminUser;

    @BeforeEach
    void setUp() {
        JwtProperties jwtProperties = new JwtProperties();
        jwtProperties.setSecret("unit_test_jwt_secret_0123456789_0123456789");
        jwtProperties.setExpireMinutes(720);
        JwtUtil jwtUtil = new JwtUtil(jwtProperties);

        LoginProperties loginProperties = new LoginProperties();
        loginProperties.setLoginMaxFailCount(5);
        loginProperties.setLoginLockMinutes(15);

        authService = new AuthServiceImpl(loginUserLoader, passwordEncoder, jwtUtil,
                redisTemplate, loginProperties);

        adminUser = LoginUser.builder()
                .id(1L)
                .username("admin")
                .nickname("管理员")
                .password(passwordEncoder.encode("admin123"))
                .status(1)
                .roles(List.of("admin"))
                .permissions(List.of("system:user:list"))
                .build();

        lenient().when(redisTemplate.opsForValue()).thenReturn(valueOperations);
    }

    private LoginRequest request(String username, String password) {
        LoginRequest request = new LoginRequest();
        request.setUsername(username);
        request.setPassword(password);
        return request;
    }

    @Test
    void loginSuccessShouldReturnTokenAndUserInfo() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(loginUserLoader.loadByUsername("admin")).thenReturn(adminUser);

        LoginResponse response = authService.login(request("admin", "admin123"));

        assertNotNull(response.getToken());
        assertEquals(720 * 60, response.getExpiresIn());
        assertEquals("admin", response.getUser().getUsername());
        assertEquals(List.of("admin"), response.getUser().getRoles());
        assertEquals(List.of("system:user:list"), response.getUser().getPermissions());
        // 登录成功清空失败计数
        verify(redisTemplate).delete("auth:login:fail:admin");
    }

    @Test
    void lockedAccountShouldBeRejected() {
        when(redisTemplate.getExpire("auth:login:lock:admin", TimeUnit.SECONDS)).thenReturn(600L);

        BizException e = assertThrows(BizException.class,
                () -> authService.login(request("admin", "admin123")));
        assertEquals(40002, e.getCode());
        verify(loginUserLoader, never()).loadByUsername(anyString());
    }

    @Test
    void wrongPasswordShouldIncrementFailCount() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(loginUserLoader.loadByUsername("admin")).thenReturn(adminUser);
        when(valueOperations.increment("auth:login:fail:admin")).thenReturn(1L);

        BizException e = assertThrows(BizException.class,
                () -> authService.login(request("admin", "wrong-password")));
        assertEquals(40001, e.getCode());
        verify(valueOperations).increment("auth:login:fail:admin");
        verify(redisTemplate).expire(eq("auth:login:fail:admin"), any(Duration.class));
    }

    @Test
    void fifthFailureShouldLockAccount() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(loginUserLoader.loadByUsername("admin")).thenReturn(adminUser);
        when(valueOperations.increment("auth:login:fail:admin")).thenReturn(5L);

        assertThrows(BizException.class, () -> authService.login(request("admin", "wrong-password")));
        // 达到上限：写入锁定键并删除计数键
        verify(valueOperations).set(eq("auth:login:lock:admin"), eq("1"), any(Duration.class));
        verify(redisTemplate).delete("auth:login:fail:admin");
    }

    @Test
    void unknownUserShouldReturnSameLoginFailedCode() {
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(loginUserLoader.loadByUsername("ghost")).thenReturn(null);
        when(valueOperations.increment("auth:login:fail:ghost")).thenReturn(1L);

        BizException e = assertThrows(BizException.class,
                () -> authService.login(request("ghost", "whatever")));
        assertEquals(40001, e.getCode());
    }

    @Test
    void disabledUserShouldBeRejected() {
        adminUser.setStatus(0);
        when(redisTemplate.getExpire(anyString(), eq(TimeUnit.SECONDS))).thenReturn(-2L);
        when(loginUserLoader.loadByUsername("admin")).thenReturn(adminUser);

        BizException e = assertThrows(BizException.class,
                () -> authService.login(request("admin", "admin123")));
        assertEquals(40003, e.getCode());
    }

    @Test
    void logoutShouldBlacklistTokenJti() {
        JwtProperties jwtProperties = new JwtProperties();
        jwtProperties.setSecret("unit_test_jwt_secret_0123456789_0123456789");
        jwtProperties.setExpireMinutes(720);
        String token = new JwtUtil(jwtProperties).generateToken(1L, "admin", List.of("admin"));

        authService.logout(token);

        verify(valueOperations).set(anyString(), eq("1"), any(Duration.class));
    }

    @Test
    void logoutWithInvalidTokenShouldBeIdempotent() {
        authService.logout("not-a-jwt");
        verify(valueOperations, never()).set(anyString(), anyString(), any(Duration.class));
    }
}
