package com.idap.lakehouse.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.lakehouse.dto.CatalogQuery;
import com.idap.lakehouse.dto.CatalogRequest;
import com.idap.lakehouse.dto.CatalogVO;
import com.idap.lakehouse.dto.LakehouseQueryRequest;
import com.idap.lakehouse.dto.MaintenanceRequest;
import com.idap.lakehouse.dto.MaintenanceResultVO;
import com.idap.lakehouse.dto.QueryResultVO;
import com.idap.lakehouse.dto.TableRequest;
import com.idap.lakehouse.dto.TableVO;
import com.idap.lakehouse.service.LakehouseService;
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
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 湖仓控制器 MockMvc 测试（standalone，不依赖 Spring 容器/Iceberg）。
 */
@ExtendWith(MockitoExtension.class)
class LakehouseControllerMockMvcTest {

    @Mock
    private LakehouseService lakehouseService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new LakehouseController(lakehouseService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void catalogPageShouldReturnUnifiedStructure() throws Exception {
        CatalogVO vo = new CatalogVO();
        vo.setId(1L);
        vo.setName("default");
        vo.setType("JDBC");
        when(lakehouseService.catalogPage(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/lakehouse/catalogs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].type").value("JDBC"));
    }

    @Test
    void databasesShouldReturnNamespaces() throws Exception {
        when(lakehouseService.databases(1L)).thenReturn(List.of("ods", "dwd", "ads"));
        mockMvc.perform(get("/api/v1/lakehouse/catalogs/1/databases"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[1]").value("dwd"));
    }

    @Test
    void tableDetailShouldReturnSchemaAndSnapshots() throws Exception {
        TableVO vo = new TableVO();
        vo.setId(10L);
        vo.setName("order_detail");
        when(lakehouseService.tableDetail(10L)).thenReturn(vo);
        mockMvc.perform(get("/api/v1/lakehouse/tables/10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("order_detail"));
    }

    @Test
    void previewShouldReturnRows() throws Exception {
        QueryResultVO result = new QueryResultVO();
        result.setColumns(List.of("order_id"));
        result.setRows(List.of(List.of(1)));
        result.setRowCount(1);
        when(lakehouseService.preview(eq(10L), anyInt())).thenReturn(result);
        mockMvc.perform(get("/api/v1/lakehouse/tables/10/preview").param("limit", "5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.rows[0][0]").value(1));
    }

    @Test
    void queryNonSelectShouldReturn40000() throws Exception {
        when(lakehouseService.query(any()))
                .thenThrow(new BizException(ErrorCode.BAD_REQUEST, "湖仓查询仅支持单表投影 SELECT"));
        LakehouseQueryRequest request = new LakehouseQueryRequest();
        request.setSql("DROP TABLE dwd.x");
        mockMvc.perform(post("/api/v1/lakehouse/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void maintenanceShouldReturnSubmissionId() throws Exception {
        when(lakehouseService.maintenance(eq(10L), any()))
                .thenReturn(new MaintenanceResultVO(true, "COMPACT", "已提交 Spark 维护作业", "driver-1"));
        MaintenanceRequest request = new MaintenanceRequest();
        request.setAction("COMPACT");
        mockMvc.perform(post("/api/v1/lakehouse/tables/10/maintenance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.detail").value("driver-1"));
    }

    @Test
    void maintenanceInvalidActionShouldReturn40000() throws Exception {
        MaintenanceRequest request = new MaintenanceRequest();
        request.setAction("VACUUM");
        mockMvc.perform(post("/api/v1/lakehouse/tables/10/maintenance")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void catalogUnreachableShouldReturn50300() throws Exception {
        when(lakehouseService.databases(1L))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Iceberg Catalog 不可达"));
        mockMvc.perform(get("/api/v1/lakehouse/catalogs/1/databases"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void tableCreateShouldReturnVo() throws Exception {
        TableVO vo = new TableVO();
        vo.setId(11L);
        when(lakehouseService.tableCreate(any())).thenReturn(vo);
        TableRequest request = new TableRequest();
        request.setCatalogId(1L);
        request.setDatabase("dws");
        request.setName("order_daily");
        mockMvc.perform(post("/api/v1/lakehouse/tables")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value(11));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:iceberg:* 编码一致
        assertEquals("hasAuthority('de:iceberg:list')",
                LakehouseController.class.getMethod("catalogPage", CatalogQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:iceberg:create')",
                LakehouseController.class.getMethod("catalogCreate", CatalogRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:iceberg:query')",
                LakehouseController.class.getMethod("query", LakehouseQueryRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:iceberg:maintenance')",
                LakehouseController.class.getMethod("maintenance", Long.class, MaintenanceRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
    }
}
