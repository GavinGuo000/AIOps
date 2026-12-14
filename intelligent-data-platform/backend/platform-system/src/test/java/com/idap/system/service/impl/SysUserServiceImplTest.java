package com.idap.system.service.impl;

import com.idap.common.exception.BizException;
import com.idap.system.dto.ResetPasswordRequest;
import com.idap.system.dto.UserCreateRequest;
import com.idap.system.entity.SysUser;
import com.idap.system.mapper.SysRoleMapper;
import com.idap.system.mapper.SysUserMapper;
import com.idap.system.mapper.SysUserRoleMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 用户服务单元测试（Mockito，不依赖数据库/外部服务）。
 */
@ExtendWith(MockitoExtension.class)
class SysUserServiceImplTest {

    @Mock
    private SysUserMapper userMapper;

    @Mock
    private SysUserRoleMapper userRoleMapper;

    @Mock
    private SysRoleMapper roleMapper;

    @Mock
    private PasswordEncoder passwordEncoder;

    @InjectMocks
    private SysUserServiceImpl userService;

    private UserCreateRequest createRequest() {
        UserCreateRequest request = new UserCreateRequest();
        request.setUsername("tester");
        request.setPassword("test123456");
        request.setNickname("测试员");
        request.setStatus(1);
        request.setRoleIds(List.of(2L));
        return request;
    }

    @Test
    void createShouldEncodePasswordAndInsert() {
        when(userMapper.selectCount(any())).thenReturn(0L);
        when(passwordEncoder.encode("test123456")).thenReturn("$2a$10$encodedhash");
        when(roleMapper.selectBatchIds(List.of(2L))).thenReturn(List.of(role(2L, "data_engineer")));

        userService.create(createRequest());

        ArgumentCaptor<SysUser> captor = ArgumentCaptor.forClass(SysUser.class);
        verify(userMapper).insert(captor.capture());
        assertEquals("tester", captor.getValue().getUsername());
        // 密码必须为 BCrypt 哈希，禁止明文落库
        assertEquals("$2a$10$encodedhash", captor.getValue().getPassword());
        assertNotEquals("test123456", captor.getValue().getPassword());
        verify(userRoleMapper).insert(any());
    }

    @Test
    void createDuplicateUsernameShouldFail() {
        when(userMapper.selectCount(any())).thenReturn(1L);

        BizException e = assertThrows(BizException.class, () -> userService.create(createRequest()));
        assertEquals(40000, e.getCode());
        verify(userMapper, never()).insert(any(SysUser.class));
    }

    @Test
    void resetPasswordShouldEncodeNewPassword() {
        SysUser existing = new SysUser();
        existing.setId(9L);
        existing.setUsername("tester");
        when(userMapper.selectById(9L)).thenReturn(existing);
        when(passwordEncoder.encode("new-pass-123")).thenReturn("$2a$10$newhash");

        ResetPasswordRequest request = new ResetPasswordRequest();
        request.setNewPassword("new-pass-123");
        userService.resetPassword(9L, request);

        ArgumentCaptor<SysUser> captor = ArgumentCaptor.forClass(SysUser.class);
        verify(userMapper).updateById(captor.capture());
        assertEquals("$2a$10$newhash", captor.getValue().getPassword());
    }

    @Test
    void resetPasswordForMissingUserShouldReturn40400() {
        when(userMapper.selectById(404L)).thenReturn(null);
        ResetPasswordRequest request = new ResetPasswordRequest();
        request.setNewPassword("new-pass-123");

        BizException e = assertThrows(BizException.class, () -> userService.resetPassword(404L, request));
        assertEquals(40400, e.getCode());
    }

    @Test
    void deleteShouldRemoveUserAndRelations() {
        SysUser existing = new SysUser();
        existing.setId(9L);
        when(userMapper.selectById(9L)).thenReturn(existing);

        userService.delete(9L);

        verify(userMapper).deleteById(9L);
        verify(userRoleMapper).delete(any());
    }

    private com.idap.system.entity.SysRole role(Long id, String code) {
        com.idap.system.entity.SysRole role = new com.idap.system.entity.SysRole();
        role.setId(id);
        role.setRoleCode(code);
        return role;
    }
}
