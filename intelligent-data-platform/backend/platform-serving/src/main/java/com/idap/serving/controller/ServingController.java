package com.idap.serving.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.serving.dto.ColumnVO;
import com.idap.serving.dto.DorisQueryRequest;
import com.idap.serving.dto.QueryHistoryQuery;
import com.idap.serving.dto.QueryHistoryVO;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import com.idap.serving.dto.TableVO;
import com.idap.serving.service.ServingService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Doris 数据服务（契约 §9 serving）。
 * 权限编码与 05_seed.sql 一致（de:doris:list/query/stream-load）。
 */
@Tag(name = "Doris 数据服务")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/serving")
@RequiredArgsConstructor
public class ServingController {

    private final ServingService servingService;

    /** 数据库列表 */
    @Operation(summary = "Doris 数据库列表")
    @GetMapping("/doris/databases")
    @PreAuthorize("hasAuthority('de:doris:list')")
    public R<List<String>> databases() {
        return R.ok(servingService.databases());
    }

    /** 表列表 */
    @Operation(summary = "Doris 表列表")
    @GetMapping("/doris/tables")
    @PreAuthorize("hasAuthority('de:doris:list')")
    public R<List<TableVO>> tables(@RequestParam String database) {
        return R.ok(servingService.tables(database));
    }

    /** 表结构 */
    @Operation(summary = "Doris 表结构")
    @GetMapping("/doris/table-schema")
    @PreAuthorize("hasAuthority('de:doris:list')")
    public R<List<ColumnVO>> tableSchema(@RequestParam String database, @RequestParam String table) {
        return R.ok(servingService.tableSchema(database, table));
    }

    /** 只读查询（强制 SELECT 校验+LIMIT+超时，写查询历史） */
    @Operation(summary = "Doris SQL 查询")
    @PostMapping("/query")
    @PreAuthorize("hasAuthority('de:doris:query')")
    public R<QueryResultVO> query(@Valid @RequestBody DorisQueryRequest request) {
        return R.ok(servingService.query(request));
    }

    /** 查询历史 */
    @Operation(summary = "查询历史分页")
    @GetMapping("/query-history")
    @PreAuthorize("hasAuthority('de:doris:query')")
    public R<PageResult<QueryHistoryVO>> queryHistory(@Valid QueryHistoryQuery query) {
        return R.ok(servingService.queryHistory(query));
    }

    /** Stream Load 写入（FE 8030 PUT，跟随 307 到 BE） */
    @Operation(summary = "Stream Load 写入")
    @PostMapping("/stream-load")
    @PreAuthorize("hasAuthority('de:doris:stream-load')")
    public R<StreamLoadResultVO> streamLoad(@Valid @RequestBody StreamLoadRequest request) {
        return R.ok(servingService.streamLoad(request));
    }
}
