package com.idap.ingestion.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.ingestion.dto.TaskLogVO;
import com.idap.ingestion.dto.TaskQuery;
import com.idap.ingestion.dto.TaskRequest;
import com.idap.ingestion.dto.TaskStatusVO;
import com.idap.ingestion.dto.TaskVO;
import com.idap.ingestion.service.DataTaskService;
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
 * 数据采集任务（契约 §9：/ingestion/tasks CRUD、start/stop/status/logs）。
 * 权限编码与 05_seed.sql 一致（de:ingestion:*）。
 */
@Tag(name = "数据采集")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/ingestion/tasks")
@RequiredArgsConstructor
public class DataTaskController {

    private final DataTaskService dataTaskService;

    /** 分页查询 */
    @Operation(summary = "采集任务分页列表")
    @GetMapping
    @PreAuthorize("hasAuthority('de:ingestion:list')")
    public R<PageResult<TaskVO>> page(@Valid TaskQuery query) {
        return R.ok(dataTaskService.page(query));
    }

    /** 详情 */
    @Operation(summary = "采集任务详情")
    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('de:ingestion:list')")
    public R<TaskVO> getById(@PathVariable Long id) {
        return R.ok(dataTaskService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建采集任务")
    @PostMapping
    @PreAuthorize("hasAuthority('de:ingestion:create')")
    public R<Long> create(@Valid @RequestBody TaskRequest request) {
        return R.ok(dataTaskService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新采集任务")
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('de:ingestion:edit')")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody TaskRequest request) {
        dataTaskService.update(id, request);
        return R.ok();
    }

    /** 删除 */
    @Operation(summary = "删除采集任务")
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('de:ingestion:delete')")
    public R<Void> delete(@PathVariable Long id) {
        dataTaskService.delete(id);
        return R.ok();
    }

    /** 启动（Gateway 提交 CDC SQL，返回 Flink JobID） */
    @Operation(summary = "启动采集任务")
    @PostMapping("/{id}/start")
    @PreAuthorize("hasAuthority('de:ingestion:start')")
    public R<String> start(@PathVariable Long id) {
        return R.ok(dataTaskService.start(id));
    }

    /** 停止 */
    @Operation(summary = "停止采集任务")
    @PostMapping("/{id}/stop")
    @PreAuthorize("hasAuthority('de:ingestion:stop')")
    public R<Void> stop(@PathVariable Long id) {
        dataTaskService.stop(id);
        return R.ok();
    }

    /** 运行状态 */
    @Operation(summary = "采集任务运行状态")
    @GetMapping("/{id}/status")
    @PreAuthorize("hasAuthority('de:ingestion:list')")
    public R<TaskStatusVO> status(@PathVariable Long id) {
        return R.ok(dataTaskService.status(id));
    }

    /** 异常日志 */
    @Operation(summary = "采集任务异常日志")
    @GetMapping("/{id}/logs")
    @PreAuthorize("hasAuthority('de:ingestion:list')")
    public R<TaskLogVO> logs(@PathVariable Long id) {
        return R.ok(dataTaskService.logs(id));
    }
}
