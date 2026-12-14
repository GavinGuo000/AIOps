package com.idap.auth.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;

/**
 * 登录请求（契约 §6：POST /api/v1/auth/login {username,password}）。
 */
@Data
public class LoginRequest implements Serializable {

    /** 用户名 */
    @NotBlank(message = "用户名不能为空")
    private String username;

    /** 密码（明文仅出现在请求体，日志必须脱敏） */
    @NotBlank(message = "密码不能为空")
    private String password;
}
