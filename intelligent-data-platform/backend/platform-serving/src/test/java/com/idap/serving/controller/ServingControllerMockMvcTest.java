package com.idap.serving.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.serving.dto.ColumnVO;
import com.idap.serving.dto.DorisQueryRequest;
import com.idap.serving.dto.QueryHistoryQuery;
import com.idap.serving.dto.QueryHistoryVO;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import com.idap.serving.service.ServingService;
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
 * Doris 数据服务控制器 MockMvc 测试（standalone）。
 * 覆盖统一响应、只读校验 40000、Doris 不可达 50300、Stream Load 透传与权限注解。
 */
@ExtendWith(MockitoExtension.class)
class ServingControllerMockMvcTest {

    @Mock
    private ServingService servingService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new ServingController(servingService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void databasesShouldReturnList() throws Exception {
        when(servingService.databases()).thenReturn(List.of("ads", "information_schema"));
        mockMvc.perform(get("/api/v1/serving/doris/databases"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data[0]").value("ads"));
    }

    @Test
    void tableSchemaShouldReturnColumns() throws Exception {
        when(servingService.tableSchema(eq("ads"), eq("ads_order_daily")))
                .thenReturn(List.of(new ColumnVO("stat_date", "date", false, true, "统计日期")));
        mockMvc.perform(get("/api/v1/serving/doris/table-schema")
                        .param("database", "ads").param("table", "ads_order_daily"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].name").value("stat_date"))
                .andExpect(jsonPath("$.data[0].primaryKey").value(true));
    }

    @Test
    void queryShouldReturnColumnsAndRows() throws Exception {
        QueryResultVO result = new QueryResultVO();
        result.setColumns(List.of("cnt"));
        result.setRows(List.of(List.of(42)));
        result.setRowCount(1);
        result.setCostMs(15);
        when(servingService.query(any())).thenReturn(result);

        DorisQueryRequest request = new DorisQueryRequest();
        request.setSql("SELECT COUNT(*) cnt FROM ads_order_daily");
        mockMvc.perform(post("/api/v1/serving/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.rows[0][0]").value(42))
                .andExpect(jsonPath("$.data.costMs").value(15));
    }

    @Test
    void queryRejectedShouldReturn40000() throws Exception {
        when(servingService.query(any()))
                .thenThrow(new BizException(ErrorCode.BAD_REQUEST, "仅允许只读语句"));
        DorisQueryRequest request = new DorisQueryRequest();
        request.setSql("DROP TABLE t");
        mockMvc.perform(post("/api/v1/serving/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void queryUnreachableShouldReturn50300() throws Exception {
        when(servingService.query(any()))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Doris 查询失败"));
        DorisQueryRequest request = new DorisQueryRequest();
        request.setSql("SELECT 1");
        mockMvc.perform(post("/api/v1/serving/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void queryHistoryShouldReturnPage() throws Exception {
        QueryHistoryVO vo = new QueryHistoryVO();
        vo.setId(9L);
        vo.setStatus("SUCCESS");
        when(servingService.queryHistory(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/serving/query-history"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].status").value("SUCCESS"));
    }

    @Test
    void streamLoadShouldReturnDorisStatus() throws Exception {
        StreamLoadResultVO result = new StreamLoadResultVO();
        result.setStatus("Success");
        result.setNumberLoadedRows(3L);
        when(servingService.streamLoad(any())).thenReturn(result);

        StreamLoadRequest request = new StreamLoadRequest();
        request.setDatabase("ads");
        request.setTable("ads_order_daily");
        request.setData("[{}]");
        mockMvc.perform(post("/api/v1/serving/stream-load")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("Success"))
                .andExpect(jsonPath("$.data.numberLoadedRows").value(3));
    }

    @Test
    void streamLoadMissingDatabaseShouldReturn40000() throws Exception {
        StreamLoadRequest request = new StreamLoadRequest();
        request.setTable("t");
        request.setData("x");
        mockMvc.perform(post("/api/v1/serving/stream-load")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:doris:* 编码一致
        assertEquals("hasAuthority('de:doris:list')",
                ServingController.class.getMethod("databases")
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:doris:query')",
                ServingController.class.getMethod("query", DorisQueryRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:doris:query')",
                ServingController.class.getMethod("queryHistory", QueryHistoryQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:doris:stream-load')",
                ServingController.class.getMethod("streamLoad", StreamLoadRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
    }
}
