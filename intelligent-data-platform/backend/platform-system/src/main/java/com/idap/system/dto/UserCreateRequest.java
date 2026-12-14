package com.idap.system.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 创建用户请求。
 */
@Data
public class UserCreateRequest implements Serializable {

    /** 用户名 */
    @NotBlank(message = "用户名不能为空")
    @Size(min = 3, max = 64, message = "用户名长度须为 3-64")
    private String username;

    /** 初始密码（BCrypt 存储） */
    @NotBlank(message = "密码不能为空")
    @Size(min = 6, max = 64, message = "密码长度须为 6-64")
    private String password;

    /** 昵称 */
    @Size(max = 64, message = "昵称最长 64")
    private String nickname;

    /** 邮箱 */
    @Email(message = "邮箱格式不正确")
    @Size(max = 128, message = "邮箱最长 128")
    private String email;

    /** 手机号 */
    @Size(max = 32, message = "手机号最长 32")
    private String phone;

    /** 状态：1 启用，0 禁用（默认启用） */
    private Integer status = 1;

    /** 备注 */
    @Size(max = 255, message = "备注最长 255")
    private String remark;

    /** 分配的角色 ID 列表 */
    private List<Long> roleIds;
}
