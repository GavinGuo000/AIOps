package com.idap.system.service;

import com.idap.common.api.PageResult;
import com.idap.system.dto.ResetPasswordRequest;
import com.idap.system.dto.UserCreateRequest;
import com.idap.system.dto.UserQuery;
import com.idap.system.dto.UserUpdateRequest;
import com.idap.system.dto.UserVO;

/**
 * 用户服务（契约 §9：/system/users CRUD + PUT /{id}/password）。
 */
public interface SysUserService {

    /** 分页查询用户（含角色） */
    PageResult<UserVO> page(UserQuery query);

    /** 用户详情 */
    UserVO getById(Long id);

    /** 创建用户（BCrypt 密码 + 角色分配） */
    Long create(UserCreateRequest request);

    /** 更新用户资料与角色 */
    void update(Long id, UserUpdateRequest request);

    /** 逻辑删除用户并解除角色关联 */
    void delete(Long id);

    /** 重置密码 */
    void resetPassword(Long id, ResetPasswordRequest request);
}
