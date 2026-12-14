package com.idap.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 系统权限（sys_permission）。
 * 权限编码形如 system:user:list、de:datasource:edit、ml:training:create、ai:rag:query。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("sys_permission")
public class SysPermission extends BaseEntity {

    /** 权限编码（唯一） */
    private String permissionCode;

    /** 权限名称 */
    private String permissionName;

    /** 所属模块：system/de/ml/ai/scheduler/monitor */
    private String module;

    /** 描述 */
    private String description;
}
