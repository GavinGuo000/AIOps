package com.idap.system.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 重置密码请求（PUT /system/users/{id}/password）。
 */
@Data
public class ResetPasswordRequest implements Serializable {

    /** 新密码 */
    @NotBlank(message = "新密码不能为空")
    @Size(min = 6, max = 64, message = "密码长度须为 6-64")
    private String newPassword;
}
