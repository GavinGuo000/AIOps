package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.idap.auth.dto.LoginUser;
import com.idap.auth.service.LoginUserLoader;
import com.idap.system.entity.SysUser;
import com.idap.system.mapper.SysUserMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 登录用户装配实现（auth 模块 LoginUserLoader 的 system 侧实现）。
 * 用户 + 角色 + 权限联查，供登录与 JWT 过滤器使用。
 */
@Service
@RequiredArgsConstructor
public class LoginUserLoaderImpl implements LoginUserLoader {

    private final SysUserMapper userMapper;

    @Override
    public LoginUser loadByUsername(String username) {
        SysUser user = userMapper.selectOne(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, username));
        return assemble(user);
    }

    @Override
    public LoginUser loadById(Long userId) {
        SysUser user = userMapper.selectById(userId);
        return assemble(user);
    }

    /** 装配角色与权限编码 */
    private LoginUser assemble(SysUser user) {
        if (user == null) {
            return null;
        }
        return LoginUser.builder()
                .id(user.getId())
                .username(user.getUsername())
                .nickname(user.getNickname())
                .password(user.getPassword())
                .status(user.getStatus())
                .roles(userMapper.selectRoleCodesByUserId(user.getId()))
                .permissions(userMapper.selectPermissionCodesByUserId(user.getId()))
                .build();
    }
}
