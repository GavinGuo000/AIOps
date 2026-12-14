package com.idap.auth.jwt;

import com.idap.auth.config.JwtProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * JwtUtil 单元测试（jjwt 0.12.5 HS256，不依赖外部服务）。
 */
class JwtUtilTest {

    private static final String TEST_SECRET = "unit_test_jwt_secret_0123456789_0123456789";

    private JwtUtil jwtUtil;

    @BeforeEach
    void setUp() {
        JwtProperties properties = new JwtProperties();
        properties.setSecret(TEST_SECRET);
        properties.setExpireMinutes(720);
        jwtUtil = new JwtUtil(properties);
    }

    @Test
    void generateAndParseShouldRoundTrip() {
        String token = jwtUtil.generateToken(1L, "admin", List.of("admin"));
        Claims claims = jwtUtil.parseToken(token);
        assertEquals("1", claims.getSubject());
        assertEquals("admin", claims.get("username"));
        assertEquals(List.of("admin"), claims.get("roles"));
        assertNotNull(claims.getId());
        assertNotNull(claims.getExpiration());
        assertEquals(720 * 60, jwtUtil.getExpireSeconds());
    }

    @Test
    void tamperedTokenShouldFailVerification() {
        String token = jwtUtil.generateToken(1L, "admin", List.of("admin"));
        // 篡改载荷部分
        String[] parts = token.split("\\.");
        String tampered = parts[0] + "." + parts[1] + "x." + parts[2];
        assertThrows(JwtException.class, () -> jwtUtil.parseToken(tampered));
    }

    @Test
    void tokenSignedByOtherKeyShouldFail() {
        JwtProperties other = new JwtProperties();
        other.setSecret("another_secret_key_0123456789_0123456789");
        other.setExpireMinutes(720);
        JwtUtil otherUtil = new JwtUtil(other);
        String token = otherUtil.generateToken(1L, "admin", List.of("admin"));
        assertThrows(JwtException.class, () -> jwtUtil.parseToken(token));
    }

    @Test
    void expiredTokenShouldThrow() {
        JwtProperties properties = new JwtProperties();
        properties.setSecret(TEST_SECRET);
        properties.setExpireMinutes(-1);
        JwtUtil expiredUtil = new JwtUtil(properties);
        String token = expiredUtil.generateToken(1L, "admin", List.of("admin"));
        assertThrows(ExpiredJwtException.class, () -> jwtUtil.parseToken(token));
    }

    @Test
    void shortSecretShouldBeRejected() {
        JwtProperties properties = new JwtProperties();
        properties.setSecret("too_short");
        properties.setExpireMinutes(720);
        IllegalStateException e = assertThrows(IllegalStateException.class, () -> new JwtUtil(properties));
        assertTrue(e.getMessage().contains("JWT_SECRET"));
    }
}
