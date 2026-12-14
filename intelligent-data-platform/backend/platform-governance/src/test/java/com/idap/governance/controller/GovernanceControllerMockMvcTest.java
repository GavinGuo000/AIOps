package com.idap.governance.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.common.exception.GlobalExceptionHandler;
import com.idap.governance.dto.LineageGraphVO;
import com.idap.governance.dto.MetadataQuery;
import com.idap.governance.dto.MetadataVO;
import com.idap.governance.dto.QualityResultQuery;
import com.idap.governance.dto.QualityResultVO;
import com.idap.governance.dto.QualityRuleQuery;
import com.idap.governance.dto.QualityRuleRequest;
import com.idap.governance.dto.QualityRuleVO;
import com.idap.governance.service.GovernanceService;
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
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 治理控制器 MockMvc 测试（standalone）。
 */
@ExtendWith(MockitoExtension.class)
class GovernanceControllerMockMvcTest {

    @Mock
    private GovernanceService governanceService;

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper();

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new GovernanceController(governanceService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void rulePageShouldReturnUnifiedStructure() throws Exception {
        QualityRuleVO vo = new QualityRuleVO();
        vo.setId(1L);
        vo.setName("订单金额非空");
        vo.setRuleType("NOT_NULL");
        when(governanceService.rulePage(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/governance/rules"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].ruleType").value("NOT_NULL"));
    }

    @Test
    void createInvalidRuleTypeShouldReturn40000() throws Exception {
        QualityRuleRequest request = new QualityRuleRequest();
        request.setName("x");
        request.setRuleType("ENUM");
        request.setTargetType("DORIS");
        request.setTableName("t");
        mockMvc.perform(post("/api/v1/governance/rules")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(40000));
    }

    @Test
    void executeShouldReturnResult() throws Exception {
        QualityResultVO vo = new QualityResultVO();
        vo.setRuleId(1L);
        vo.setStatus("PASS");
        vo.setPassed(true);
        vo.setPassRate(new java.math.BigDecimal("100.00"));
        when(governanceService.execute(1L)).thenReturn(vo);
        mockMvc.perform(post("/api/v1/governance/rules/1/execute"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PASS"))
                .andExpect(jsonPath("$.data.passed").value(true));
    }

    @Test
    void executeDorisUnreachableShouldReturn50300() throws Exception {
        when(governanceService.execute(1L))
                .thenThrow(new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Doris 不可达"));
        mockMvc.perform(post("/api/v1/governance/rules/1/execute"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value(50300));
    }

    @Test
    void resultsShouldReturnPage() throws Exception {
        QualityResultVO vo = new QualityResultVO();
        vo.setId(2L);
        when(governanceService.resultPage(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/governance/results"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1));
    }

    @Test
    void metadataShouldReturnPage() throws Exception {
        MetadataVO vo = new MetadataVO();
        vo.setId(3L);
        vo.setTableName("order_detail");
        when(governanceService.metadataPage(any())).thenReturn(new PageResult<>(List.of(vo), 1, 1, 10));
        mockMvc.perform(get("/api/v1/governance/metadata"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].tableName").value("order_detail"));
    }

    @Test
    void lineageShouldReturnGraph() throws Exception {
        LineageGraphVO graph = new LineageGraphVO();
        graph.setTable("dwd.order_detail");
        graph.getNodes().add(new LineageGraphVO.Node("kafka.ods_order", "KAFKA", "kafka.ods_order"));
        graph.getEdges().add(new LineageGraphVO.Edge("kafka.ods_order", "dwd.order_detail", "ods2dwd"));
        when(governanceService.lineage("dwd.order_detail")).thenReturn(graph);
        mockMvc.perform(get("/api/v1/governance/lineage").param("table", "dwd.order_detail"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.nodes[0].id").value("kafka.ods_order"))
                .andExpect(jsonPath("$.data.edges[0].jobName").value("ods2dwd"));
    }

    @Test
    void permissionAnnotationsShouldMatchSeedCodes() throws Exception {
        // 权限注解必须与 05_seed.sql 的 de:quality/de:metadata/de:lineage 编码一致
        assertEquals("hasAuthority('de:quality:list')",
                GovernanceController.class.getMethod("rulePage", QualityRuleQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:quality:create')",
                GovernanceController.class.getMethod("ruleCreate", QualityRuleRequest.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:quality:execute')",
                GovernanceController.class.getMethod("execute", Long.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:metadata:list')",
                GovernanceController.class.getMethod("metadataPage", MetadataQuery.class)
                        .getAnnotation(PreAuthorize.class).value());
        assertEquals("hasAuthority('de:lineage:list')",
                GovernanceController.class.getMethod("lineage", String.class)
                        .getAnnotation(PreAuthorize.class).value());
    }
}
