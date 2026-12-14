package com.idap.system.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.system.dto.UserCreateRequest;
import com.idap.system.dto.UserVO;
import com.idap.system.service.SysUserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 用户控制器 MockMvc 测试（standalone，不依赖 Spring 容器/数据库/外部服务）。
 * 验证统一响应结构与参数校验（契约 §5）。
 */
@ExtendWith(MockitoExtension.class)
class SysUserControllerMockMvcTest {

    @Mock
    private SysUserService userService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new SysUserController(userService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void pageShouldReturnUnifiedPageStructure() throws Exception {
        UserVO vo = new UserVO();
        vo.setId(1L);
        vo.setUsername("admin");
        vo.setNickname("管理员");
        when(userService.page(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));

        mockMvc.perform(get("/api/v1/system/users").param("page", "1").param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.message").value("success"))
                .andExpect(jsonPath("$.data.records[0].username").value("admin"))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.page").value(1))
                .andExpect(jsonPath("$.data.size").value(10))
                .andExpect(jsonPath("$.timestamp").exists());
    }

    @Test
    void createShouldReturnNewId() throws Exception {
        when(userService.create(any())).thenReturn(100L);

        UserCreateRequest request = new UserCreateRequest();
        request.setUsername("tester");
        request.setPassword("test123456");
        request.setNickname("测试员");

        mockMvc.perform(post("/api/v1/system/users")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data").value(100));
    }

    @Test
    void createWithBlankUsernameShouldReturn40000() throws Exception {
        UserCreateRequest request = new UserCreateRequest();
        request.setUsername("");
        request.setPassword("test123456");

        mockMvc.perform(post("/api/v1/system/users")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void createWithShortPasswordShouldReturn40000() throws Exception {
        UserCreateRequest request = new UserCreateRequest();
        request.setUsername("tester");
        request.setPassword("123");

        mockMvc.perform(post("/api/v1/system/users")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }
}
