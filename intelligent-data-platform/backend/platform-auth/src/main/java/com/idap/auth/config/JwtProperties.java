package com.idap.auth.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * JWT 配置（契约 §6）：密钥 JWT_SECRET，有效期 JWT_EXPIRE_MINUTES。
 * 生产环境必须通过环境变量注入强密钥，禁止使用开发默认值。
 */
@Data
@ConfigurationProperties(prefix = "idap.jwt")
public class JwtProperties {

    /** HS256 签名密钥（至少 32 字节） */
    private String secret;

    /** Token 有效期（分钟） */
    private long expireMinutes = 720;
}
