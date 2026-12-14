package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.system.dto.RoleQuery;
import com.idap.system.dto.RoleRequest;
import com.idap.system.entity.SysPermission;
import com.idap.system.entity.SysRole;
import com.idap.system.entity.SysRolePermission;
import com.idap.system.entity.SysUserRole;
import com.idap.system.mapper.SysPermissionMapper;
import com.idap.system.mapper.SysRoleMapper;
import com.idap.system.mapper.SysRolePermissionMapper;
import com.idap.system.mapper.SysUserRoleMapper;
import com.idap.system.service.SysRoleService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.List;

/**
 * 角色服务实现。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SysRoleServiceImpl implements SysRoleService {

    private final SysRoleMapper roleMapper;

    private final SysRolePermissionMapper rolePermissionMapper;

    private final SysUserRoleMapper userRoleMapper;

    private final SysPermissionMapper permissionMapper;

    @Override
    public PageResult<SysRole> page(RoleQuery query) {
        LambdaQueryWrapper<SysRole> wrapper = new LambdaQueryWrapper<SysRole>()
                .like(StringUtils.hasText(query.getRoleCode()), SysRole::getRoleCode, query.getRoleCode())
                .like(StringUtils.hasText(query.getRoleName()), SysRole::getRoleName, query.getRoleName())
                .eq(query.getStatus() != null, SysRole::getStatus, query.getStatus())
                .orderByAsc(SysRole::getSort);
        Page<SysRole> page = roleMapper.selectPage(query.toPage(), wrapper);
        return PageResult.of(page);
    }

    @Override
    public List<SysRole> listAll() {
        return roleMapper.selectList(new LambdaQueryWrapper<SysRole>()
                .eq(SysRole::getStatus, 1)
                .orderByAsc(SysRole::getSort));
    }

    @Override
    public SysRole getById(Long id) {
        return requireRole(id);
    }

    @Override
    public Long create(RoleRequest request) {
        Long count = roleMapper.selectCount(new LambdaQueryWrapper<SysRole>()
                .eq(SysRole::getRoleCode, request.getRoleCode()));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "角色编码已存在: " + request.getRoleCode());
        }
        SysRole role = new SysRole();
        applyRequest(role, request);
        roleMapper.insert(role);
        log.info("创建角色 roleCode={} id={}", role.getRoleCode(), role.getId());
        return role.getId();
    }

    @Override
    public void update(Long id, RoleRequest request) {
        SysRole role = requireRole(id);
        // 角色编码变更时校验唯一性
        if (!role.getRoleCode().equals(request.getRoleCode())) {
            Long count = roleMapper.selectCount(new LambdaQueryWrapper<SysRole>()
                    .eq(SysRole::getRoleCode, request.getRoleCode()));
            if (count != null && count > 0) {
                throw new BizException(ErrorCode.BAD_REQUEST, "角色编码已存在: " + request.getRoleCode());
            }
        }
        applyRequest(role, request);
        roleMapper.updateById(role);
        log.info("更新角色 id={}", id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        requireRole(id);
        Long userCount = userRoleMapper.selectCount(new LambdaQueryWrapper<SysUserRole>()
                .eq(SysUserRole::getRoleId, id));
        if (userCount != null && userCount > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "角色已分配用户，无法删除");
        }
        roleMapper.deleteById(id);
        rolePermissionMapper.delete(new LambdaQueryWrapper<SysRolePermission>()
                .eq(SysRolePermission::getRoleId, id));
        log.info("删除角色 id={}", id);
    }

    @Override
    public List<Long> getPermissionIds(Long roleId) {
        requireRole(roleId);
        return rolePermissionMapper.selectList(new LambdaQueryWrapper<SysRolePermission>()
                        .eq(SysRolePermission::getRoleId, roleId))
                .stream().map(SysRolePermission::getPermissionId).toList();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void assignPermissions(Long roleId, List<Long> permissionIds) {
        requireRole(roleId);
        // 全量覆盖：先清空再写入
        rolePermissionMapper.delete(new LambdaQueryWrapper<SysRolePermission>()
                .eq(SysRolePermission::getRoleId, roleId));
        if (permissionIds == null || permissionIds.isEmpty()) {
            return;
        }
        List<Long> distinctIds = permissionIds.stream().distinct().toList();
        List<SysPermission> permissions = permissionMapper.selectBatchIds(distinctIds);
        if (permissions.size() != distinctIds.size()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "存在无效的权限 ID");
        }
        for (Long permissionId : distinctIds) {
            SysRolePermission relation = new SysRolePermission();
            relation.setRoleId(roleId);
            relation.setPermissionId(permissionId);
            rolePermissionMapper.insert(relation);
        }
        log.info("角色分配权限 roleId={} count={}", roleId, distinctIds.size());
    }

    private SysRole requireRole(Long id) {
        SysRole role = roleMapper.selectById(id);
        if (role == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "角色不存在: " + id);
        }
        return role;
    }

    private void applyRequest(SysRole role, RoleRequest request) {
        role.setRoleCode(request.getRoleCode());
        role.setRoleName(request.getRoleName());
        role.setDescription(request.getDescription());
        role.setStatus(request.getStatus());
        role.setSort(request.getSort());
    }
}
