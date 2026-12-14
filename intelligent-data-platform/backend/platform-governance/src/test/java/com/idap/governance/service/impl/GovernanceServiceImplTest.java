package com.idap.governance.service.impl;

import com.idap.common.exception.BizException;
import com.idap.governance.client.DorisCheckClient;
import com.idap.governance.dto.QualityResultVO;
import com.idap.governance.entity.DeQualityResult;
import com.idap.governance.entity.DeQualityRule;
import com.idap.governance.mapper.DeLineageMapper;
import com.idap.governance.mapper.DeMetadataMapper;
import com.idap.governance.mapper.DeQualityResultMapper;
import com.idap.governance.mapper.DeQualityRuleMapper;
import com.idap.lakehouse.service.LakehouseService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 治理服务单元测试（Doris/Iceberg/DB 全部 mock）。
 * 重点：Doris 聚合执行与结果落库、severity 阻断标记、Iceberg 抽样内存评估、血缘图组装。
 */
@ExtendWith(MockitoExtension.class)
class GovernanceServiceImplTest {

    @Mock
    private DeQualityRuleMapper ruleMapper;

    @Mock
    private DeQualityResultMapper resultMapper;

    @Mock
    private DeMetadataMapper metadataMapper;

    @Mock
    private DeLineageMapper lineageMapper;

    @Mock
    private DorisCheckClient dorisCheckClient;

    @Mock
    private LakehouseService lakehouseService;

    private GovernanceServiceImpl service() {
        return new GovernanceServiceImpl(ruleMapper, resultMapper, metadataMapper,
                lineageMapper, dorisCheckClient, lakehouseService, 1000);
    }

    private DeQualityRule dorisRule(String type, String severity, String expression) {
        DeQualityRule rule = new DeQualityRule();
        rule.setId(1L);
        rule.setName("r-" + type);
        rule.setRuleType(type);
        rule.setSeverity(severity);
        rule.setTargetType("DORIS");
        rule.setDatabaseName("dwd");
        rule.setTableName("order_detail");
        rule.setColumnName("amount");
        rule.setRuleExpression(expression);
        rule.setEnabled(1);
        return rule;
    }

    @Test
    void executeDorisShouldRunAggregateAndPersist() {
        when(ruleMapper.selectById(1L)).thenReturn(dorisRule("NOT_NULL", "WARN", null));
        when(dorisCheckClient.executeCheck(anyString()))
                .thenReturn(Map.of("total_count", 100L, "pass_count", 95L));

        QualityResultVO vo = service().execute(1L);

        assertEquals("WARN", vo.getStatus());
        assertEquals(5L, vo.getFailCount());
        assertEquals(new BigDecimal("95.00"), vo.getPassRate());
        ArgumentCaptor<DeQualityResult> captor = ArgumentCaptor.forClass(DeQualityResult.class);
        verify(resultMapper).insert(captor.capture());
        assertEquals("dwd.order_detail", captor.getValue().getTargetTable());
        assertTrue(captor.getValue().getDetailJson().contains("checkSql"));
    }

    @Test
    void executeDorisErrorSeverityShouldBlockFail() {
        when(ruleMapper.selectById(1L)).thenReturn(dorisRule("UNIQUE", "ERROR", null));
        when(dorisCheckClient.executeCheck(anyString()))
                .thenReturn(Map.of("total_count", 10L, "pass_count", 9L));
        QualityResultVO vo = service().execute(1L);
        assertEquals("FAIL", vo.getStatus());
        assertTrue(vo.getDetailJson().contains("\"blocking\":true"));
    }

    @Test
    void executeIcebergShouldSampleInMemory() {
        DeQualityRule rule = dorisRule("NOT_NULL", "WARN", null);
        rule.setTargetType("ICEBERG");
        rule.setCatalogId(1L);
        when(ruleMapper.selectById(1L)).thenReturn(rule);
        when(lakehouseService.sampleRows(eq(1L), eq("dwd"), eq("order_detail"), anyInt()))
                .thenReturn(List.of(
                        Map.of("amount", 1),
                        Map.of("amount", 2),
                        java.util.Collections.singletonMap("amount", null)));
        QualityResultVO vo = service().execute(1L);
        assertEquals(3L, vo.getTotalCount());
        assertEquals(2L, vo.getPassCount());
        assertEquals(1L, vo.getFailCount());
        assertEquals("WARN", vo.getStatus());
    }

    @Test
    void executeIcebergRangeInMemory() {
        DeQualityRule rule = dorisRule("RANGE", "ERROR", "0,100");
        rule.setTargetType("ICEBERG");
        when(ruleMapper.selectById(1L)).thenReturn(rule);
        when(lakehouseService.sampleRows(any(), anyString(), anyString(), anyInt()))
                .thenReturn(List.of(Map.of("amount", 50), Map.of("amount", 150)));
        QualityResultVO vo = service().execute(1L);
        assertEquals("FAIL", vo.getStatus());
        assertEquals(1L, vo.getFailCount());
    }

    @Test
    void executeUnsupportedTargetShouldFail40000() {
        DeQualityRule rule = dorisRule("NOT_NULL", "WARN", null);
        rule.setTargetType("KAFKA");
        when(ruleMapper.selectById(1L)).thenReturn(rule);
        BizException e = assertThrows(BizException.class, () -> service().execute(1L));
        assertEquals(40000, e.getCode());
    }

    @Test
    void executeDorisUnreachableShouldFail50300() {
        when(ruleMapper.selectById(1L)).thenReturn(dorisRule("NOT_NULL", "WARN", null));
        when(dorisCheckClient.executeCheck(anyString()))
                .thenThrow(new BizException(com.idap.common.exception.ErrorCode.SERVICE_UNAVAILABLE,
                        "Doris 不可达"));
        BizException e = assertThrows(BizException.class, () -> service().execute(1L));
        assertEquals(50300, e.getCode());
    }

    @Test
    void lineageShouldBuildGraphOneHop() {
        com.idap.governance.entity.DeLineage up = new com.idap.governance.entity.DeLineage();
        up.setSourceName("kafka.ods_order");
        up.setSourceType("KAFKA");
        up.setTargetName("dwd.order_detail");
        up.setTargetType("ICEBERG");
        up.setJobName("ods2dwd");
        com.idap.governance.entity.DeLineage down = new com.idap.governance.entity.DeLineage();
        down.setSourceName("dwd.order_detail");
        down.setSourceType("ICEBERG");
        down.setTargetName("ads.ads_order_daily");
        down.setTargetType("DORIS");
        down.setJobName("dws_order_daily");
        when(lineageMapper.selectList(any())).thenReturn(List.of(up)).thenReturn(List.of(down));

        var graph = service().lineage("dwd.order_detail");

        // kafka.ods_order / dwd.order_detail / ads.ads_order_daily（中心表去重）
        assertEquals(3, graph.getNodes().size());
        assertEquals(2, graph.getEdges().size());
        assertEquals("ods2dwd", graph.getEdges().get(0).getJobName());
    }

    @Test
    void missingRuleShouldReturn40400() {
        when(ruleMapper.selectById(404L)).thenReturn(null);
        BizException e = assertThrows(BizException.class, () -> service().execute(404L));
        assertEquals(40400, e.getCode());
    }
}
