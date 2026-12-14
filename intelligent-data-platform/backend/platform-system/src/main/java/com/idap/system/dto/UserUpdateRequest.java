package com.idap.system.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 更新用户请求（不含用户名与密码；密码走重置接口）。
 */
@Data
public class UserUpdateRequest implements Serializable {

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

    /** 状态：1 启用，0 禁用 */
    private Integer status;

    /** 备注 */
    @Size(max = 255, message = "备注最长 255")
    private String remark;

    /** 分配的角色 ID 列表（null 表示不变更） */
    private List<Long> roleIds;
}
