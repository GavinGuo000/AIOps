package com.idap.system.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 角色创建/更新请求。
 */
@Data
public class RoleRequest implements Serializable {

    /** 角色编码（唯一） */
    @NotBlank(message = "角色编码不能为空")
    @Size(max = 64, message = "角色编码最长 64")
    private String roleCode;

    /** 角色名称 */
    @NotBlank(message = "角色名称不能为空")
    @Size(max = 64, message = "角色名称最长 64")
    private String roleName;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255")
    private String description;

    /** 状态：1 启用，0 禁用 */
    private Integer status = 1;

    /** 排序号 */
    private Integer sort = 0;
}
