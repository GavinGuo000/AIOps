package com.idap.system.service;

import com.idap.common.api.PageResult;
import com.idap.system.dto.RoleQuery;
import com.idap.system.dto.RoleRequest;
import com.idap.system.entity.SysRole;

import java.util.List;

/**
 * 角色服务（契约 §9：/system/roles CRUD + PUT /{id}/permissions）。
 */
public interface SysRoleService {

    /** 分页查询角色 */
    PageResult<SysRole> page(RoleQuery query);

    /** 全量角色列表（下拉选择用） */
    List<SysRole> listAll();

    /** 角色详情 */
    SysRole getById(Long id);

    /** 创建角色 */
    Long create(RoleRequest request);

    /** 更新角色 */
    void update(Long id, RoleRequest request);

    /** 删除角色（已分配用户时禁止删除） */
    void delete(Long id);

    /** 查询角色已分配的权限 ID */
    List<Long> getPermissionIds(Long roleId);

    /** 全量覆盖角色权限 */
    void assignPermissions(Long roleId, List<Long> permissionIds);
}
