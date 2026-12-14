package com.idap.system.controller;

import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.system.entity.SysPermission;
import com.idap.system.service.SysPermissionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 权限管理（契约 §9：/system/permissions 列表）。
 */
@Tag(name = "权限管理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/system/permissions")
@RequiredArgsConstructor
public class SysPermissionController {

    private final SysPermissionService permissionService;

    /** 权限列表（可按模块过滤：system/de/ml/ai/scheduler/monitor） */
    @Operation(summary = "权限列表")
    @GetMapping
    @PreAuthorize("hasAuthority('system:permission:list')")
    public R<List<SysPermission>> list(@RequestParam(required = false) String module) {
        return R.ok(permissionService.list(module));
    }
}
