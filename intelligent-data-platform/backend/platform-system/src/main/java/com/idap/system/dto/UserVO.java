package com.idap.system.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * 用户视图对象（绝不包含密码字段）。
 */
@Data
public class UserVO implements Serializable {

    /** 用户 ID */
    private Long id;

    /** 用户名 */
    private String username;

    /** 昵称 */
    private String nickname;

    /** 邮箱 */
    private String email;

    /** 手机号 */
    private String phone;

    /** 状态：1 启用，0 禁用 */
    private Integer status;

    /** 备注 */
    private String remark;

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 角色 ID 列表 */
    private List<Long> roleIds;

    /** 角色编码列表 */
    private List<String> roleCodes;
}
