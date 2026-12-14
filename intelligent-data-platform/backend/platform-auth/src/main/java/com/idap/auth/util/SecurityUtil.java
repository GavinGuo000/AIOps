package com.idap.auth.util;

import com.idap.auth.dto.LoginUser;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * 当前登录用户工具：从 SecurityContext 读取 JWT 过滤器装配的 LoginUser。
 */
public final class SecurityUtil {

    private SecurityUtil() {
    }

    /** 当前登录用户；未认证返回 null */
    public static LoginUser getLoginUser() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof LoginUser loginUser) {
            return loginUser;
        }
        return null;
    }

    /** 当前用户 ID；未认证返回 null */
    public static Long getCurrentUserId() {
        LoginUser loginUser = getLoginUser();
        return loginUser == null ? null : loginUser.getId();
    }

    /** 当前用户名；未认证返回 null */
    public static String getCurrentUsername() {
        LoginUser loginUser = getLoginUser();
        return loginUser == null ? null : loginUser.getUsername();
    }
}
