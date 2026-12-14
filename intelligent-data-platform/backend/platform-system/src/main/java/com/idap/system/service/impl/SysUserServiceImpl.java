package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.system.dto.ResetPasswordRequest;
import com.idap.system.dto.UserCreateRequest;
import com.idap.system.dto.UserQuery;
import com.idap.system.dto.UserUpdateRequest;
import com.idap.system.dto.UserVO;
import com.idap.system.entity.SysRole;
import com.idap.system.entity.SysUser;
import com.idap.system.entity.SysUserRole;
import com.idap.system.mapper.SysRoleMapper;
import com.idap.system.mapper.SysUserMapper;
import com.idap.system.mapper.SysUserRoleMapper;
import com.idap.system.service.SysUserService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 用户服务实现。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class SysUserServiceImpl implements SysUserService {

    private final SysUserMapper userMapper;

    private final SysUserRoleMapper userRoleMapper;

    private final SysRoleMapper roleMapper;

    private final PasswordEncoder passwordEncoder;

    @Override
    public PageResult<UserVO> page(UserQuery query) {
        LambdaQueryWrapper<SysUser> wrapper = new LambdaQueryWrapper<SysUser>()
                .like(StringUtils.hasText(query.getUsername()), SysUser::getUsername, query.getUsername())
                .like(StringUtils.hasText(query.getNickname()), SysUser::getNickname, query.getNickname())
                .eq(query.getStatus() != null, SysUser::getStatus, query.getStatus())
                .orderByDesc(SysUser::getCreateTime);
        Page<SysUser> page = userMapper.selectPage(query.toPage(), wrapper);

        List<UserVO> records = toVoList(page.getRecords());
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public UserVO getById(Long id) {
        SysUser user = requireUser(id);
        return toVoList(List.of(user)).get(0);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long create(UserCreateRequest request) {
        // 用户名唯一性校验
        Long count = userMapper.selectCount(new LambdaQueryWrapper<SysUser>()
                .eq(SysUser::getUsername, request.getUsername()));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "用户名已存在: " + request.getUsername());
        }
        SysUser user = new SysUser();
        user.setUsername(request.getUsername());
        user.setPassword(passwordEncoder.encode(request.getPassword()));
        user.setNickname(request.getNickname());
        user.setEmail(request.getEmail());
        user.setPhone(request.getPhone());
        user.setStatus(request.getStatus());
        user.setRemark(request.getRemark());
        userMapper.insert(user);

        assignRoles(user.getId(), request.getRoleIds());
        log.info("创建用户 username={} id={}", user.getUsername(), user.getId());
        return user.getId();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void update(Long id, UserUpdateRequest request) {
        SysUser user = requireUser(id);
        // 仅更新资料字段，用户名与密码不可在此变更
        user.setNickname(request.getNickname());
        user.setEmail(request.getEmail());
        user.setPhone(request.getPhone());
        user.setStatus(request.getStatus());
        user.setRemark(request.getRemark());
        userMapper.updateById(user);

        if (request.getRoleIds() != null) {
            assignRoles(id, request.getRoleIds());
        }
        log.info("更新用户 id={}", id);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        requireUser(id);
        // 逻辑删除用户 + 物理清理角色关联
        userMapper.deleteById(id);
        userRoleMapper.delete(new LambdaQueryWrapper<SysUserRole>().eq(SysUserRole::getUserId, id));
        log.info("删除用户 id={}", id);
    }

    @Override
    public void resetPassword(Long id, ResetPasswordRequest request) {
        requireUser(id);
        SysUser update = new SysUser();
        update.setId(id);
        update.setPassword(passwordEncoder.encode(request.getNewPassword()));
        userMapper.updateById(update);
        log.info("重置用户密码 id={}", id);
    }

    /** 用户必须存在，否则 40400 */
    private SysUser requireUser(Long id) {
        SysUser user = userMapper.selectById(id);
        if (user == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "用户不存在: " + id);
        }
        return user;
    }

    /** 全量覆盖用户角色 */
    private void assignRoles(Long userId, List<Long> roleIds) {
        userRoleMapper.delete(new LambdaQueryWrapper<SysUserRole>().eq(SysUserRole::getUserId, userId));
        if (roleIds == null || roleIds.isEmpty()) {
            return;
        }
        // 校验角色存在
        List<SysRole> roles = roleMapper.selectBatchIds(roleIds);
        if (roles.size() != roleIds.stream().distinct().count()) {
            throw new BizException(ErrorCode.BAD_REQUEST, "存在无效的角色 ID");
        }
        for (Long roleId : roleIds.stream().distinct().toList()) {
            SysUserRole userRole = new SysUserRole();
            userRole.setUserId(userId);
            userRole.setRoleId(roleId);
            userRoleMapper.insert(userRole);
        }
    }

    /** 批量装配角色信息，避免逐用户 N+1 查询 */
    private List<UserVO> toVoList(List<SysUser> users) {
        if (users.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> userIds = users.stream().map(SysUser::getId).toList();
        List<SysUserRole> relations = userRoleMapper.selectList(
                new LambdaQueryWrapper<SysUserRole>().in(SysUserRole::getUserId, userIds));
        Map<Long, List<Long>> roleIdsByUser = relations.stream().collect(Collectors.groupingBy(
                SysUserRole::getUserId,
                Collectors.mapping(SysUserRole::getRoleId, Collectors.toList())));

        List<Long> allRoleIds = relations.stream().map(SysUserRole::getRoleId).distinct().toList();
        Map<Long, String> roleCodeById = allRoleIds.isEmpty() ? Collections.emptyMap()
                : roleMapper.selectBatchIds(allRoleIds).stream()
                        .collect(Collectors.toMap(SysRole::getId, SysRole::getRoleCode));

        List<UserVO> result = new ArrayList<>(users.size());
        for (SysUser user : users) {
            UserVO vo = new UserVO();
            vo.setId(user.getId());
            vo.setUsername(user.getUsername());
            vo.setNickname(user.getNickname());
            vo.setEmail(user.getEmail());
            vo.setPhone(user.getPhone());
            vo.setStatus(user.getStatus());
            vo.setRemark(user.getRemark());
            vo.setCreateTime(user.getCreateTime());
            List<Long> roleIds = roleIdsByUser.getOrDefault(user.getId(), Collections.emptyList());
            vo.setRoleIds(roleIds);
            vo.setRoleCodes(roleIds.stream().map(roleCodeById::get)
                    .filter(java.util.Objects::nonNull).toList());
            result.add(vo);
        }
        return result;
    }
}
