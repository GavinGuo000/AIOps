package com.idap.system.service;

import com.idap.system.entity.SysPermission;

import java.util.List;

/**
 * 权限服务（契约 §9：/system/permissions 列表）。
 */
public interface SysPermissionService {

    /** 权限列表（可按模块过滤） */
    List<SysPermission> list(String module);
}
