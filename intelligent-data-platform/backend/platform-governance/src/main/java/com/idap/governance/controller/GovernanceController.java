package com.idap.governance.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.governance.dto.LineageGraphVO;
import com.idap.governance.dto.MetadataQuery;
import com.idap.governance.dto.MetadataVO;
import com.idap.governance.dto.QualityResultQuery;
import com.idap.governance.dto.QualityResultVO;
import com.idap.governance.dto.QualityRuleQuery;
import com.idap.governance.dto.QualityRuleRequest;
import com.idap.governance.dto.QualityRuleVO;
import com.idap.governance.service.GovernanceService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 数据治理（契约 §9：质量规则/结果、元数据、血缘）。
 * 权限编码与 05_seed.sql 一致（de:quality:*、de:metadata:list、de:lineage:list）。
 */
@Tag(name = "数据治理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/governance")
@RequiredArgsConstructor
public class GovernanceController {

    private final GovernanceService governanceService;

    /** 规则分页 */
    @Operation(summary = "质量规则分页列表")
    @GetMapping("/rules")
    @PreAuthorize("hasAuthority('de:quality:list')")
    public R<PageResult<QualityRuleVO>> rulePage(@Valid QualityRuleQuery query) {
        return R.ok(governanceService.rulePage(query));
    }

    /** 规则详情 */
    @Operation(summary = "质量规则详情")
    @GetMapping("/rules/{id}")
    @PreAuthorize("hasAuthority('de:quality:list')")
    public R<QualityRuleVO> ruleGet(@PathVariable Long id) {
        return R.ok(governanceService.ruleGet(id));
    }

    /** 创建规则 */
    @Operation(summary = "创建质量规则")
    @PostMapping("/rules")
    @PreAuthorize("hasAuthority('de:quality:create')")
    public R<QualityRuleVO> ruleCreate(@Valid @RequestBody QualityRuleRequest request) {
        return R.ok(governanceService.ruleCreate(request));
    }

    /** 更新规则 */
    @Operation(summary = "更新质量规则")
    @PutMapping("/rules/{id}")
    @PreAuthorize("hasAuthority('de:quality:edit')")
    public R<QualityRuleVO> ruleUpdate(@PathVariable Long id, @Valid @RequestBody QualityRuleRequest request) {
        return R.ok(governanceService.ruleUpdate(id, request));
    }

    /** 删除规则 */
    @Operation(summary = "删除质量规则")
    @DeleteMapping("/rules/{id}")
    @PreAuthorize("hasAuthority('de:quality:delete')")
    public R<Void> ruleDelete(@PathVariable Long id) {
        governanceService.ruleDelete(id);
        return R.ok();
    }

    /** 执行质量检查 */
    @Operation(summary = "执行质量检查")
    @PostMapping("/rules/{id}/execute")
    @PreAuthorize("hasAuthority('de:quality:execute')")
    public R<QualityResultVO> execute(@PathVariable Long id) {
        return R.ok(governanceService.execute(id));
    }

    /** 质量结果分页 */
    @Operation(summary = "质量结果分页")
    @GetMapping("/results")
    @PreAuthorize("hasAuthority('de:quality:list')")
    public R<PageResult<QualityResultVO>> resultPage(@Valid QualityResultQuery query) {
        return R.ok(governanceService.resultPage(query));
    }

    /** 元数据分页 */
    @Operation(summary = "元数据分页查询")
    @GetMapping("/metadata")
    @PreAuthorize("hasAuthority('de:metadata:list')")
    public R<PageResult<MetadataVO>> metadataPage(@Valid MetadataQuery query) {
        return R.ok(governanceService.metadataPage(query));
    }

    /** 血缘图（上下游一跳） */
    @Operation(summary = "表血缘查询")
    @GetMapping("/lineage")
    @PreAuthorize("hasAuthority('de:lineage:list')")
    public R<LineageGraphVO> lineage(@RequestParam String table) {
        return R.ok(governanceService.lineage(table));
    }
}
