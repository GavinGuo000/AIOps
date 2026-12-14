package com.idap.auth.filter;

import com.idap.auth.constant.AuthConstants;
import com.idap.auth.dto.LoginUser;
import com.idap.auth.jwt.JwtUtil;
import com.idap.auth.service.LoginUserLoader;
import com.idap.common.constant.CommonConstants;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * JWT 认证过滤器（契约 §6/§8）。
 *
 * <p>解析 Bearer Token → 校验登出黑名单 → 通过 LoginUserLoader 刷新用户/角色/权限
 * （RBAC 权限实时加载到 Spring Security authorities，角色/权限变更即时生效）。</p>
 *
 * <p>Token 缺失或无效时不抛异常，放行给后续授权规则，由 AuthenticationEntryPoint 统一返回 40100。</p>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtUtil jwtUtil;

    private final LoginUserLoader loginUserLoader;

    private final StringRedisTemplate redisTemplate;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String token = resolveToken(request);
        if (token != null && SecurityContextHolder.getContext().getAuthentication() == null) {
            try {
                authenticate(token, request);
            } catch (JwtException | IllegalArgumentException e) {
                log.debug("JWT 校验失败: {}", e.getMessage());
                SecurityContextHolder.clearContext();
            }
        }
        filterChain.doFilter(request, response);
    }

    /** 解析 Token 并装配 SecurityContext */
    private void authenticate(String token, HttpServletRequest request) {
        Claims claims = jwtUtil.parseToken(token);

        // 登出黑名单检查
        String jti = claims.getId();
        if (jti != null && Boolean.TRUE.equals(
                redisTemplate.hasKey(AuthConstants.LOGOUT_KEY_PREFIX + jti))) {
            log.debug("Token 已登出 jti={}", jti);
            return;
        }

        Long userId = Long.valueOf(claims.getSubject());
        LoginUser loginUser = loginUserLoader.loadById(userId);
        if (loginUser == null || loginUser.getStatus() == null
                || loginUser.getStatus() != CommonConstants.STATUS_ENABLED) {
            log.debug("用户不存在或已禁用 userId={}", userId);
            return;
        }

        // RBAC：权限编码 + ROLE_角色 全部加载为 authorities
        List<SimpleGrantedAuthority> authorities = new ArrayList<>();
        if (loginUser.getPermissions() != null) {
            loginUser.getPermissions().forEach(code -> authorities.add(new SimpleGrantedAuthority(code)));
        }
        if (loginUser.getRoles() != null) {
            loginUser.getRoles().forEach(role ->
                    authorities.add(new SimpleGrantedAuthority(AuthConstants.ROLE_AUTHORITY_PREFIX + role)));
        }

        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(loginUser, null, authorities);
        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
        SecurityContextHolder.getContext().setAuthentication(authentication);
    }

    /** 提取 Bearer Token */
    private String resolveToken(HttpServletRequest request) {
        String header = request.getHeader(CommonConstants.AUTHORIZATION_HEADER);
        if (header != null && header.startsWith(CommonConstants.BEARER_PREFIX)) {
            return header.substring(CommonConstants.BEARER_PREFIX.length()).trim();
        }
        return null;
    }
}
