package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.idap.system.entity.SysPermission;
import com.idap.system.mapper.SysPermissionMapper;
import com.idap.system.service.SysPermissionService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * 权限服务实现（权限编码由种子数据/迁移脚本维护，运行期只读）。
 */
@Service
@RequiredArgsConstructor
public class SysPermissionServiceImpl implements SysPermissionService {

    private final SysPermissionMapper permissionMapper;

    @Override
    public List<SysPermission> list(String module) {
        return permissionMapper.selectList(new LambdaQueryWrapper<SysPermission>()
                .eq(StringUtils.hasText(module), SysPermission::getModule, module)
                .orderByAsc(SysPermission::getPermissionCode));
    }
}
