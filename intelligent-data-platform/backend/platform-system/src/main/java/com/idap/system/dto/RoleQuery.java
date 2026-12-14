package com.idap.system.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 角色分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class RoleQuery extends PageQuery {

    /** 角色编码（模糊） */
    private String roleCode;

    /** 角色名称（模糊） */
    private String roleName;

    /** 状态 */
    private Integer status;
}
