package com.idap.auth.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 登录安全配置（契约 §6）：失败计数 LOGIN_MAX_FAIL_COUNT，锁定时长 LOGIN_LOCK_MINUTES。
 */
@Data
@ConfigurationProperties(prefix = "idap.auth")
public class LoginProperties {

    /** 允许的最大连续登录失败次数 */
    private int loginMaxFailCount = 5;

    /** 达到失败上限后的锁定时长（分钟） */
    private int loginLockMinutes = 15;
}
