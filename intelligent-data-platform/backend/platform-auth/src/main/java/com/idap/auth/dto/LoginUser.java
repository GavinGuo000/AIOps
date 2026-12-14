package com.idap.auth.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * 登录用户上下文（含密码哈希，仅在认证链路内部使用，禁止直接返回给前端）。
 * 由 platform-system 的 LoginUserLoader 实现从 sys_* 表装配。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LoginUser implements Serializable {

    /** 用户 ID */
    private Long id;

    /** 用户名 */
    private String username;

    /** 昵称 */
    private String nickname;

    /** BCrypt 密码哈希 */
    private String password;

    /** 状态：1 启用，0 禁用 */
    private Integer status;

    /** 角色编码列表（如 admin） */
    private List<String> roles;

    /** 权限编码列表（如 system:user:list） */
    private List<String> permissions;
}
