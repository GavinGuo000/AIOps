package com.idap.auth.jwt;

import com.idap.auth.config.JwtProperties;
import com.idap.auth.constant.AuthConstants;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.List;
import java.util.UUID;

/**
 * JWT 工具（契约 §6：jjwt 0.12.5，HS256，密钥 JWT_SECRET）。
 * 载荷：sub=userId、username、roles、jti（用于登出黑名单）、iat/exp。
 */
@Component
public class JwtUtil {

    private final SecretKey key;

    private final long expireMinutes;

    public JwtUtil(JwtProperties properties) {
        byte[] secretBytes = properties.getSecret().getBytes(StandardCharsets.UTF_8);
        if (secretBytes.length < 32) {
            throw new IllegalStateException("JWT_SECRET 长度不足 32 字节，无法用于 HS256 签名");
        }
        this.key = Keys.hmacShaKeyFor(secretBytes);
        this.expireMinutes = properties.getExpireMinutes();
    }

    /** 生成 Token */
    public String generateToken(Long userId, String username, List<String> roles) {
        Date now = new Date();
        Date expiration = new Date(now.getTime() + expireMinutes * 60_000L);
        return Jwts.builder()
                .id(UUID.randomUUID().toString().replace("-", ""))
                .subject(String.valueOf(userId))
                .claim(AuthConstants.CLAIM_USERNAME, username)
                .claim(AuthConstants.CLAIM_ROLES, roles)
                .issuedAt(now)
                .expiration(expiration)
                .signWith(key, Jwts.SIG.HS256)
                .compact();
    }

    /**
     * 解析并校验签名/有效期。
     * 校验失败抛出 io.jsonwebtoken.JwtException（调用方捕获后按未认证处理）。
     */
    public Claims parseToken(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    /** Token 有效期（秒），登录响应 expiresIn 字段 */
    public long getExpireSeconds() {
        return expireMinutes * 60L;
    }
}
