package com.idap.datasource.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.datasource.dto.DatasourceRequest;
import com.idap.datasource.dto.DatasourceTestResult;
import com.idap.datasource.dto.DatasourceVO;
import com.idap.datasource.service.DatasourceService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 数据源控制器 MockMvc 测试（standalone，不依赖 Spring 容器/数据库）。
 * 覆盖统一响应结构、参数校验、密码脱敏与权限注解（与 05_seed.sql 一致）。
 */
@ExtendWith(MockitoExtension.class)
class DatasourceControllerMockMvcTest {

    @Mock
    private DatasourceService datasourceService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new DatasourceController(datasourceService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void pageShouldReturnUnifiedStructureWithoutPassword() throws Exception {
        DatasourceVO vo = new DatasourceVO();
        vo.setId(1L);
        vo.setName("shop-mysql");
        vo.setHasPassword(true);
        when(datasourceService.page(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));

        mockMvc.perform(get("/api/v1/datasources").param("page", "1").param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.records[0].name").value("shop-mysql"))
                .andExpect(jsonPath("$.data.records[0].password").doesNotExist())
                .andExpect(jsonPath("$.data.total").value(1));
    }

    @Test
    void createWithInvalidTypeShouldReturn40000() throws Exception {
        DatasourceRequest request = new DatasourceRequest();
        request.setName("x");
        request.setType("ORACLE");
        request.setHost("h");
        request.setPort(1521);

        mockMvc.perform(post("/api/v1/datasources")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void testShouldReturnConnectedFlag() throws Exception {
        when(datasourceService.test(1L)).thenReturn(new DatasourceTestResult(true, "连接成功", 12));

        mockMvc.perform(post("/api/v1/datasources/1/test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.connected").value(true))
                .andExpect(jsonPath("$.data.costMs").value(12));
    }

    @Test
    void columnsShouldPassDatabaseAndTable() throws Exception {
        when(datasourceService.columns(eq(1L), eq("shop"), eq("orders"))).thenReturn(List.of());

        mockMvc.perform(get("/api/v1/datasources/1/columns")
                        .param("database", "shop").param("table", "orders"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:datasource:* 编码一致
        assertEquals("hasAuthority('de:datasource:list')",
                DatasourceController.class.getMethod("page", com.idap.datasource.dto.DatasourceQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:datasource:create')",
                DatasourceController.class.getMethod("create", DatasourceRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:datasource:edit')",
                DatasourceController.class.getMethod("update", Long.class, DatasourceRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:datasource:delete')",
                DatasourceController.class.getMethod("delete", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:datasource:test')",
                DatasourceController.class.getMethod("test", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
    }
}
