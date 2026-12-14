package com.idap.batch.controller;

import com.idap.batch.dto.JobActionResultVO;
import com.idap.batch.dto.JobLogVO;
import com.idap.batch.dto.JobStatusVO;
import com.idap.batch.dto.SparkJobQuery;
import com.idap.batch.dto.SparkJobRequest;
import com.idap.batch.dto.SparkJobVO;
import com.idap.batch.service.SparkJobService;
import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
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
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Spark 离线计算（契约 §9 /batch/jobs）。权限与 05_seed.sql de:spark:* 一致。
 */
@Tag(name = "Spark 离线计算")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/batch")
@RequiredArgsConstructor
public class BatchJobController {

    private final SparkJobService sparkJobService;

    /** 分页查询 */
    @Operation(summary = "Spark 作业分页列表")
    @GetMapping("/jobs")
    @PreAuthorize("hasAuthority('de:spark:list')")
    public R<PageResult<SparkJobVO>> page(@Valid SparkJobQuery query) {
        return R.ok(sparkJobService.page(query));
    }

    /** 详情 */
    @Operation(summary = "Spark 作业详情")
    @GetMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:spark:list')")
    public R<SparkJobVO> getById(@PathVariable Long id) {
        return R.ok(sparkJobService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建 Spark 作业")
    @PostMapping("/jobs")
    @PreAuthorize("hasAuthority('de:spark:create')")
    public R<SparkJobVO> create(@Valid @RequestBody SparkJobRequest request) {
        return R.ok(sparkJobService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新 Spark 作业")
    @PutMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:spark:edit')")
    public R<SparkJobVO> update(@PathVariable Long id, @Valid @RequestBody SparkJobRequest request) {
        return R.ok(sparkJobService.update(id, request));
    }

    /** 删除 */
    @Operation(summary = "删除 Spark 作业")
    @DeleteMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:spark:delete')")
    public R<Void> delete(@PathVariable Long id) {
        sparkJobService.delete(id);
        return R.ok();
    }

    /** 提交 */
    @Operation(summary = "提交 Spark 作业")
    @PostMapping("/jobs/{id}/submit")
    @PreAuthorize("hasAuthority('de:spark:submit')")
    public R<JobActionResultVO> submit(@PathVariable Long id) {
        return R.ok(sparkJobService.submit(id));
    }

    /** 停止 */
    @Operation(summary = "停止 Spark 作业")
    @PostMapping("/jobs/{id}/stop")
    @PreAuthorize("hasAuthority('de:spark:stop')")
    public R<JobActionResultVO> stop(@PathVariable Long id) {
        return R.ok(sparkJobService.stop(id));
    }

    /** 运行时状态 */
    @Operation(summary = "Spark 作业运行状态")
    @GetMapping("/jobs/{id}/status")
    @PreAuthorize("hasAuthority('de:spark:list')")
    public R<JobStatusVO> status(@PathVariable Long id) {
        return R.ok(sparkJobService.status(id));
    }

    /** 作业日志 */
    @Operation(summary = "Spark 作业日志")
    @GetMapping("/jobs/{id}/logs")
    @PreAuthorize("hasAuthority('de:spark:list')")
    public R<List<JobLogVO>> logs(@PathVariable Long id) {
        return R.ok(sparkJobService.logs(id));
    }
}
