package com.idap.governance.service;

import com.idap.common.api.PageResult;
import com.idap.governance.dto.LineageGraphVO;
import com.idap.governance.dto.MetadataQuery;
import com.idap.governance.dto.MetadataVO;
import com.idap.governance.dto.QualityResultQuery;
import com.idap.governance.dto.QualityResultVO;
import com.idap.governance.dto.QualityRuleQuery;
import com.idap.governance.dto.QualityRuleRequest;
import com.idap.governance.dto.QualityRuleVO;

/**
 * 数据治理服务（契约 §9：/governance/rules CRUD/execute、/results、/metadata、/lineage）。
 */
public interface GovernanceService {

    /** 规则分页（含最近一次结果） */
    PageResult<QualityRuleVO> rulePage(QualityRuleQuery query);

    /** 规则详情 */
    QualityRuleVO ruleGet(Long id);

    /** 创建规则 */
    QualityRuleVO ruleCreate(QualityRuleRequest request);

    /** 更新规则 */
    QualityRuleVO ruleUpdate(Long id, QualityRuleRequest request);

    /** 删除规则 */
    void ruleDelete(Long id);

    /** 执行质量检查（Doris 聚合 SQL / Iceberg 抽样内存评估），写 de_quality_result */
    QualityResultVO execute(Long ruleId);

    /** 质量结果分页 */
    PageResult<QualityResultVO> resultPage(QualityResultQuery query);

    /** 元数据分页 */
    PageResult<MetadataVO> metadataPage(MetadataQuery query);

    /** 血缘图（上下游一跳） */
    LineageGraphVO lineage(String table);
}
