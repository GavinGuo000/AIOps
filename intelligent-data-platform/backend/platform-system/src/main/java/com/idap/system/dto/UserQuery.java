package com.idap.system.dto;

import com.idap.common.api.PageQuery;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 用户分页查询条件。
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class UserQuery extends PageQuery {

    /** 用户名（模糊） */
    private String username;

    /** 昵称（模糊） */
    private String nickname;

    /** 状态：1 启用，0 禁用 */
    private Integer status;
}
