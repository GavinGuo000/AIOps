package com.idap.auth.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * 登录响应（契约 §6）：data={token,expiresIn,user:{id,username,nickname,roles[],permissions[]}}。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LoginResponse implements Serializable {

    /** JWT Token */
    private String token;

    /** 有效期（秒） */
    private long expiresIn;

    /** 用户信息（不含密码） */
    private UserInfo user;

    /**
     * 用户公开信息（login 与 me 共用）。
     */
    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserInfo implements Serializable {

        /** 用户 ID */
        private Long id;

        /** 用户名 */
        private String username;

        /** 昵称 */
        private String nickname;

        /** 角色编码列表 */
        private List<String> roles;

        /** 权限编码列表 */
        private List<String> permissions;
    }

    /** 由登录上下文构建公开信息（剔除密码） */
    public static UserInfo toUserInfo(LoginUser loginUser) {
        return UserInfo.builder()
                .id(loginUser.getId())
                .username(loginUser.getUsername())
                .nickname(loginUser.getNickname())
                .roles(loginUser.getRoles())
                .permissions(loginUser.getPermissions())
                .build();
    }
}
