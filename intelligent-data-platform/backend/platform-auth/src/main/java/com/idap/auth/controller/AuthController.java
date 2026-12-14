package com.idap.auth.controller;

import com.idap.auth.dto.LoginRequest;
import com.idap.auth.dto.LoginResponse;
import com.idap.auth.service.AuthService;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 认证接口（契约 §9：POST /auth/login、POST /auth/logout、GET /auth/me）。
 */
@Tag(name = "认证管理", description = "登录/登出/当前用户")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;

    /** 登录（白名单接口） */
    @Operation(summary = "登录", description = "BCrypt 校验，失败计数锁定，成功签发 JWT")
    @PostMapping("/login")
    public R<LoginResponse> login(@Valid @RequestBody LoginRequest request) {
        return R.ok(authService.login(request));
    }

    /** 登出：Token 加入黑名单 */
    @Operation(summary = "登出")
    @PostMapping("/logout")
    public R<Void> logout(HttpServletRequest request) {
        String header = request.getHeader(CommonConstants.AUTHORIZATION_HEADER);
        String token = null;
        if (header != null && header.startsWith(CommonConstants.BEARER_PREFIX)) {
            token = header.substring(CommonConstants.BEARER_PREFIX.length()).trim();
        }
        authService.logout(token);
        return R.ok();
    }

    /** 当前登录用户信息 */
    @Operation(summary = "当前用户信息")
    @GetMapping("/me")
    public R<LoginResponse.UserInfo> me() {
        return R.ok(authService.me());
    }
}
