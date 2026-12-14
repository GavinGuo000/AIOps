package com.idap.scheduler.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.scheduler.dto.SchedulerStatusVO;
import com.idap.scheduler.dto.SchedulerTaskQuery;
import com.idap.scheduler.dto.SchedulerTaskRequest;
import com.idap.scheduler.dto.SchedulerTaskVO;
import com.idap.scheduler.dto.TriggerResultVO;
import com.idap.scheduler.service.SchedulerService;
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

/**
 * 任务调度（契约 §9 /scheduler）。权限与 05_seed.sql scheduler:* 一致。
 */
@Tag(name = "任务调度")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/scheduler")
@RequiredArgsConstructor
public class SchedulerController {

    private final SchedulerService schedulerService;

    /** 分页 */
    @Operation(summary = "调度任务分页列表")
    @GetMapping("/tasks")
    @PreAuthorize("hasAuthority('scheduler:task:list')")
    public R<PageResult<SchedulerTaskVO>> page(@Valid SchedulerTaskQuery query) {
        return R.ok(schedulerService.page(query));
    }

    /** 详情 */
    @Operation(summary = "调度任务详情")
    @GetMapping("/tasks/{id}")
    @PreAuthorize("hasAuthority('scheduler:task:list')")
    public R<SchedulerTaskVO> getById(@PathVariable Long id) {
        return R.ok(schedulerService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建调度任务")
    @PostMapping("/tasks")
    @PreAuthorize("hasAuthority('scheduler:task:create')")
    public R<SchedulerTaskVO> create(@Valid @RequestBody SchedulerTaskRequest request) {
        return R.ok(schedulerService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新调度任务")
    @PutMapping("/tasks/{id}")
    @PreAuthorize("hasAuthority('scheduler:task:edit')")
    public R<SchedulerTaskVO> update(@PathVariable Long id, @Valid @RequestBody SchedulerTaskRequest request) {
        return R.ok(schedulerService.update(id, request));
    }

    /** 删除 */
    @Operation(summary = "删除调度任务")
    @DeleteMapping("/tasks/{id}")
    @PreAuthorize("hasAuthority('scheduler:task:delete')")
    public R<Void> delete(@PathVariable Long id) {
        schedulerService.delete(id);
        return R.ok();
    }

    /** 手动触发（DS start-process） */
    @Operation(summary = "手动触发调度任务")
    @PostMapping("/tasks/{id}/trigger")
    @PreAuthorize("hasAuthority('scheduler:task:trigger')")
    public R<TriggerResultVO> trigger(@PathVariable Long id) {
        return R.ok(schedulerService.trigger(id));
    }

    /** DS 连通性状态 */
    @Operation(summary = "调度器连接状态")
    @GetMapping("/status")
    @PreAuthorize("hasAuthority('scheduler:status:view')")
    public R<SchedulerStatusVO> status() {
        return R.ok(schedulerService.status());
    }
}
