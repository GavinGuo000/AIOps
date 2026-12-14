package com.idap.web.dashboard;

import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 首页 Dashboard（契约 §9：GET /dashboard/overview）。
 * 聚合真实统计与外部服务连通状态；未接入服务显式 connected:false。
 */
@Tag(name = "Dashboard", description = "首页总览")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/dashboard")
@RequiredArgsConstructor
public class DashboardController {

    private final DashboardService dashboardService;

    /** 总览：系统/数据工程真实统计 + ml-api/ai-api/kafka/flink/doris 连通性 */
    @Operation(summary = "首页总览", description = "真实统计 + 外部服务连通性探测，不可达返回 connected:false")
    @GetMapping("/overview")
    @PreAuthorize("hasAuthority('monitor:overview:view')")
    public R<Map<String, Object>> overview() {
        return R.ok(dashboardService.overview());
    }
}
