package com.idap.auth.service;

import com.idap.auth.dto.LoginUser;

/**
 * 登录用户装配接口。
 *
 * <p>auth 模块不直接访问 sys_* 表（归属 system 模块），
 * 由 platform-system 提供实现（用户 + 角色 + 权限联查），web-api 聚合时注入。</p>
 */
public interface LoginUserLoader {

    /** 按用户名装配登录用户；不存在返回 null */
    LoginUser loadByUsername(String username);

    /** 按用户 ID 装配登录用户（JWT 过滤器每次请求刷新权限）；不存在返回 null */
    LoginUser loadById(Long userId);
}
