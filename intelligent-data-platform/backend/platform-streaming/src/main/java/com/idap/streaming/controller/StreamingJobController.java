package com.idap.streaming.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.streaming.dto.FlinkClusterOverviewVO;
import com.idap.streaming.dto.FlinkJobQuery;
import com.idap.streaming.dto.FlinkJobRequest;
import com.idap.streaming.dto.FlinkJobVO;
import com.idap.streaming.dto.JobActionResultVO;
import com.idap.streaming.dto.JobLogVO;
import com.idap.streaming.dto.JobStatusVO;
import com.idap.streaming.service.FlinkJobService;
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
 * Flink 实时计算（契约 §9：/streaming/jobs CRUD、submit/stop/status/logs、/streaming/flink/overview）。
 * 权限编码与 05_seed.sql 一致（de:flink:*）。
 */
@Tag(name = "Flink 实时计算")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/streaming")
@RequiredArgsConstructor
public class StreamingJobController {

    private final FlinkJobService flinkJobService;

    /** 分页查询 */
    @Operation(summary = "Flink 作业分页列表")
    @GetMapping("/jobs")
    @PreAuthorize("hasAuthority('de:flink:list')")
    public R<PageResult<FlinkJobVO>> page(@Valid FlinkJobQuery query) {
        return R.ok(flinkJobService.page(query));
    }

    /** 详情 */
    @Operation(summary = "Flink 作业详情")
    @GetMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:flink:list')")
    public R<FlinkJobVO> getById(@PathVariable Long id) {
        return R.ok(flinkJobService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建 Flink 作业")
    @PostMapping("/jobs")
    @PreAuthorize("hasAuthority('de:flink:create')")
    public R<FlinkJobVO> create(@Valid @RequestBody FlinkJobRequest request) {
        return R.ok(flinkJobService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新 Flink 作业")
    @PutMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:flink:edit')")
    public R<FlinkJobVO> update(@PathVariable Long id, @Valid @RequestBody FlinkJobRequest request) {
        return R.ok(flinkJobService.update(id, request));
    }

    /** 删除 */
    @Operation(summary = "删除 Flink 作业")
    @DeleteMapping("/jobs/{id}")
    @PreAuthorize("hasAuthority('de:flink:delete')")
    public R<Void> delete(@PathVariable Long id) {
        flinkJobService.delete(id);
        return R.ok();
    }

    /** 提交（Flink REST /jars/upload → /jars/{id}/run） */
    @Operation(summary = "提交 Flink 作业")
    @PostMapping("/jobs/{id}/submit")
    @PreAuthorize("hasAuthority('de:flink:submit')")
    public R<JobActionResultVO> submit(@PathVariable Long id) {
        return R.ok(flinkJobService.submit(id));
    }

    /** 停止 */
    @Operation(summary = "停止 Flink 作业")
    @PostMapping("/jobs/{id}/stop")
    @PreAuthorize("hasAuthority('de:flink:stop')")
    public R<JobActionResultVO> stop(@PathVariable Long id) {
        return R.ok(flinkJobService.stop(id));
    }

    /** 运行时状态 */
    @Operation(summary = "Flink 作业运行状态")
    @GetMapping("/jobs/{id}/status")
    @PreAuthorize("hasAuthority('de:flink:list')")
    public R<JobStatusVO> status(@PathVariable Long id) {
        return R.ok(flinkJobService.status(id));
    }

    /** 异常日志 */
    @Operation(summary = "Flink 作业异常日志")
    @GetMapping("/jobs/{id}/logs")
    @PreAuthorize("hasAuthority('de:flink:list')")
    public R<List<JobLogVO>> logs(@PathVariable Long id) {
        return R.ok(flinkJobService.logs(id));
    }

    /** 集群资源概览（未连接 connected:false） */
    @Operation(summary = "Flink 集群概览")
    @GetMapping("/flink/overview")
    @PreAuthorize("hasAuthority('de:flink:list')")
    public R<FlinkClusterOverviewVO> clusterOverview() {
        return R.ok(flinkJobService.clusterOverview());
    }
}
