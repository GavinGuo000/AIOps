package com.idap.system.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.system.dto.LogQuery;
import com.idap.system.entity.SysOperationLog;
import com.idap.system.service.SysOperationLogService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 操作日志（契约 §9：/system/logs 查询）。
 */
@Tag(name = "操作日志")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/system/logs")
@RequiredArgsConstructor
public class SysOperationLogController {

    private final SysOperationLogService operationLogService;

    /** 分页查询操作日志 */
    @Operation(summary = "操作日志分页查询")
    @GetMapping
    @PreAuthorize("hasAuthority('system:log:list')")
    public R<PageResult<SysOperationLog>> page(@Valid LogQuery query) {
        return R.ok(operationLogService.page(query));
    }
}
