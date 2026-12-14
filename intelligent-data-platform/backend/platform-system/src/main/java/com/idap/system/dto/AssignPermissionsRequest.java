package com.idap.system.dto;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.io.Serializable;
import java.util.List;

/**
 * 角色分配权限请求（PUT /system/roles/{id}/permissions）。
 */
@Data
public class AssignPermissionsRequest implements Serializable {

    /** 权限 ID 列表（全量覆盖；空列表表示清空权限） */
    @NotNull(message = "权限 ID 列表不能为 null")
    private List<Long> permissionIds;
}
