package com.idap.system.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.system.aspect.OperationLog;
import com.idap.system.dto.AssignPermissionsRequest;
import com.idap.system.dto.RoleQuery;
import com.idap.system.dto.RoleRequest;
import com.idap.system.entity.SysRole;
import com.idap.system.service.SysRoleService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 角色管理（契约 §9：/system/roles CRUD + PUT /{id}/permissions）。
 */
@Tag(name = "角色管理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/system/roles")
@RequiredArgsConstructor
public class SysRoleController {

    private final SysRoleService roleService;

    /** 分页查询 */
    @Operation(summary = "角色分页列表")
    @GetMapping
    @PreAuthorize("hasAuthority('system:role:list')")
    public R<PageResult<SysRole>> page(@Valid RoleQuery query) {
        return R.ok(roleService.page(query));
    }

    /** 全量列表（下拉选择） */
    @Operation(summary = "全量角色列表")
    @GetMapping("/all")
    @PreAuthorize("hasAuthority('system:role:list')")
    public R<List<SysRole>> listAll() {
        return R.ok(roleService.listAll());
    }

    /** 详情 */
    @Operation(summary = "角色详情")
    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('system:role:list')")
    public R<SysRole> getById(@PathVariable Long id) {
        return R.ok(roleService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建角色")
    @PostMapping
    @PreAuthorize("hasAuthority('system:role:create')")
    @OperationLog(module = "系统管理", operation = "创建角色")
    public R<Long> create(@Valid @RequestBody RoleRequest request) {
        return R.ok(roleService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新角色")
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('system:role:edit')")
    @OperationLog(module = "系统管理", operation = "更新角色")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody RoleRequest request) {
        roleService.update(id, request);
        return R.ok();
    }

    /** 删除 */
    @Operation(summary = "删除角色")
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('system:role:delete')")
    @OperationLog(module = "系统管理", operation = "删除角色")
    public R<Void> delete(@PathVariable Long id) {
        roleService.delete(id);
        return R.ok();
    }

    /** 查询角色权限 ID */
    @Operation(summary = "角色已分配权限 ID")
    @GetMapping("/{id}/permissions")
    @PreAuthorize("hasAuthority('system:role:list')")
    public R<List<Long>> getPermissionIds(@PathVariable Long id) {
        return R.ok(roleService.getPermissionIds(id));
    }

    /** 分配权限（全量覆盖） */
    @Operation(summary = "角色分配权限")
    @PutMapping("/{id}/permissions")
    @PreAuthorize("hasAuthority('system:role:assign')")
    @OperationLog(module = "系统管理", operation = "角色分配权限")
    public R<Void> assignPermissions(@PathVariable Long id,
                                     @Valid @RequestBody AssignPermissionsRequest request) {
        roleService.assignPermissions(id, request.getPermissionIds());
        return R.ok();
    }
}
