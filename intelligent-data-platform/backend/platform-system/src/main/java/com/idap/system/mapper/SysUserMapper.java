package com.idap.system.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.idap.system.entity.SysUser;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/**
 * 用户 Mapper（含 RBAC 联查）。
 */
@Mapper
public interface SysUserMapper extends BaseMapper<SysUser> {

    /** 查询用户的启用角色编码列表 */
    @Select("""
            SELECT r.role_code FROM sys_role r
            JOIN sys_user_role ur ON ur.role_id = r.id
            WHERE ur.user_id = #{userId}
              AND ur.deleted = 0 AND r.deleted = 0 AND r.status = 1
            """)
    List<String> selectRoleCodesByUserId(@Param("userId") Long userId);

    /** 查询用户的权限编码列表（用户→角色→权限，去重） */
    @Select("""
            SELECT DISTINCT p.permission_code FROM sys_permission p
            JOIN sys_role_permission rp ON rp.permission_id = p.id
            JOIN sys_user_role ur ON ur.role_id = rp.role_id
            JOIN sys_role r ON r.id = ur.role_id
            WHERE ur.user_id = #{userId}
              AND p.deleted = 0 AND rp.deleted = 0 AND ur.deleted = 0
              AND r.deleted = 0 AND r.status = 1
            """)
    List<String> selectPermissionCodesByUserId(@Param("userId") Long userId);
}
