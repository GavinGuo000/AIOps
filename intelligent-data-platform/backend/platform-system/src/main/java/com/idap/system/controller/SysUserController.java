package com.idap.system.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.system.aspect.OperationLog;
import com.idap.system.dto.ResetPasswordRequest;
import com.idap.system.dto.UserCreateRequest;
import com.idap.system.dto.UserQuery;
import com.idap.system.dto.UserUpdateRequest;
import com.idap.system.dto.UserVO;
import com.idap.system.service.SysUserService;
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

/**
 * 用户管理（契约 §9：/system/users CRUD + PUT /{id}/password）。
 */
@Tag(name = "用户管理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/system/users")
@RequiredArgsConstructor
public class SysUserController {

    private final SysUserService userService;

    /** 分页查询 */
    @Operation(summary = "用户分页列表")
    @GetMapping
    @PreAuthorize("hasAuthority('system:user:list')")
    public R<PageResult<UserVO>> page(@Valid UserQuery query) {
        return R.ok(userService.page(query));
    }

    /** 详情 */
    @Operation(summary = "用户详情")
    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('system:user:list')")
    public R<UserVO> getById(@PathVariable Long id) {
        return R.ok(userService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建用户")
    @PostMapping
    @PreAuthorize("hasAuthority('system:user:create')")
    @OperationLog(module = "系统管理", operation = "创建用户")
    public R<Long> create(@Valid @RequestBody UserCreateRequest request) {
        return R.ok(userService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新用户")
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('system:user:edit')")
    @OperationLog(module = "系统管理", operation = "更新用户")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody UserUpdateRequest request) {
        userService.update(id, request);
        return R.ok();
    }

    /** 删除 */
    @Operation(summary = "删除用户")
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('system:user:delete')")
    @OperationLog(module = "系统管理", operation = "删除用户")
    public R<Void> delete(@PathVariable Long id) {
        userService.delete(id);
        return R.ok();
    }

    /** 重置密码 */
    @Operation(summary = "重置密码")
    @PutMapping("/{id}/password")
    @PreAuthorize("hasAuthority('system:user:reset')")
    @OperationLog(module = "系统管理", operation = "重置密码")
    public R<Void> resetPassword(@PathVariable Long id, @Valid @RequestBody ResetPasswordRequest request) {
        userService.resetPassword(id, request);
        return R.ok();
    }
}
