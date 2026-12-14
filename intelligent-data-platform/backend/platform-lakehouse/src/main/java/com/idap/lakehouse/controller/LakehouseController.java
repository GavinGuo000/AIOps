package com.idap.lakehouse.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.lakehouse.dto.CatalogQuery;
import com.idap.lakehouse.dto.CatalogRequest;
import com.idap.lakehouse.dto.CatalogVO;
import com.idap.lakehouse.dto.LakehouseQueryRequest;
import com.idap.lakehouse.dto.MaintenanceRequest;
import com.idap.lakehouse.dto.MaintenanceResultVO;
import com.idap.lakehouse.dto.QueryResultVO;
import com.idap.lakehouse.dto.TableQuery;
import com.idap.lakehouse.dto.TableRequest;
import com.idap.lakehouse.dto.TableVO;
import com.idap.lakehouse.service.LakehouseService;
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

import java.util.List;

/**
 * Iceberg 湖仓（契约 §9 lakehouse）。
 * 权限编码与 05_seed.sql 一致（de:iceberg:*）。
 */
@Tag(name = "Iceberg 湖仓")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/lakehouse")
@RequiredArgsConstructor
public class LakehouseController {

    private final LakehouseService lakehouseService;

    /* ---------------- Catalog ---------------- */

    /** Catalog 分页 */
    @Operation(summary = "Catalog 分页列表")
    @GetMapping("/catalogs")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<PageResult<CatalogVO>> catalogPage(@Valid CatalogQuery query) {
        return R.ok(lakehouseService.catalogPage(query));
    }

    /** Catalog 详情 */
    @Operation(summary = "Catalog 详情")
    @GetMapping("/catalogs/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<CatalogVO> catalogGet(@PathVariable Long id) {
        return R.ok(lakehouseService.catalogGet(id));
    }

    /** 创建 Catalog */
    @Operation(summary = "创建 Catalog")
    @PostMapping("/catalogs")
    @PreAuthorize("hasAuthority('de:iceberg:create')")
    public R<CatalogVO> catalogCreate(@Valid @RequestBody CatalogRequest request) {
        return R.ok(lakehouseService.catalogCreate(request));
    }

    /** 更新 Catalog */
    @Operation(summary = "更新 Catalog")
    @PutMapping("/catalogs/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:edit')")
    public R<CatalogVO> catalogUpdate(@PathVariable Long id, @Valid @RequestBody CatalogRequest request) {
        return R.ok(lakehouseService.catalogUpdate(id, request));
    }

    /** 删除 Catalog */
    @Operation(summary = "删除 Catalog")
    @DeleteMapping("/catalogs/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:delete')")
    public R<Void> catalogDelete(@PathVariable Long id) {
        lakehouseService.catalogDelete(id);
        return R.ok();
    }

    /** 命名空间（库）列表 */
    @Operation(summary = "Catalog 数据库列表")
    @GetMapping("/catalogs/{catalogId}/databases")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<List<String>> databases(@PathVariable Long catalogId) {
        return R.ok(lakehouseService.databases(catalogId));
    }

    /** 库下表列表 */
    @Operation(summary = "库下表列表")
    @GetMapping("/catalogs/{catalogId}/tables")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<List<TableVO>> tables(@PathVariable Long catalogId, @RequestParam String database) {
        return R.ok(lakehouseService.tables(catalogId, database));
    }

    /* ---------------- 表 ---------------- */

    /** 表登记分页 */
    @Operation(summary = "表登记分页列表")
    @GetMapping("/tables")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<PageResult<TableVO>> tablePage(@Valid TableQuery query) {
        return R.ok(lakehouseService.tablePage(query));
    }

    /** 登记表 */
    @Operation(summary = "登记 Iceberg 表")
    @PostMapping("/tables")
    @PreAuthorize("hasAuthority('de:iceberg:create')")
    public R<TableVO> tableCreate(@Valid @RequestBody TableRequest request) {
        return R.ok(lakehouseService.tableCreate(request));
    }

    /** 表详情（schema/partitions/snapshots） */
    @Operation(summary = "表详情")
    @GetMapping("/tables/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:list')")
    public R<TableVO> tableDetail(@PathVariable Long id) {
        return R.ok(lakehouseService.tableDetail(id));
    }

    /** 更新登记 */
    @Operation(summary = "更新表登记")
    @PutMapping("/tables/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:edit')")
    public R<TableVO> tableUpdate(@PathVariable Long id, @Valid @RequestBody TableRequest request) {
        return R.ok(lakehouseService.tableUpdate(id, request));
    }

    /** 删除登记 */
    @Operation(summary = "删除表登记")
    @DeleteMapping("/tables/{id}")
    @PreAuthorize("hasAuthority('de:iceberg:delete')")
    public R<Void> tableDelete(@PathVariable Long id) {
        lakehouseService.tableDelete(id);
        return R.ok();
    }

    /** 数据预览 */
    @Operation(summary = "表数据预览")
    @GetMapping("/tables/{id}/preview")
    @PreAuthorize("hasAuthority('de:iceberg:query')")
    public R<QueryResultVO> preview(@PathVariable Long id,
                                    @RequestParam(defaultValue = "20") int limit) {
        return R.ok(lakehouseService.preview(id, limit));
    }

    /** 湖仓查询（仅单表投影 SELECT） */
    @Operation(summary = "湖仓 SQL 查询")
    @PostMapping("/query")
    @PreAuthorize("hasAuthority('de:iceberg:query')")
    public R<QueryResultVO> query(@Valid @RequestBody LakehouseQueryRequest request) {
        return R.ok(lakehouseService.query(request));
    }

    /** 表维护（Spark 作业异步执行） */
    @Operation(summary = "表维护")
    @PostMapping("/tables/{id}/maintenance")
    @PreAuthorize("hasAuthority('de:iceberg:maintenance')")
    public R<MaintenanceResultVO> maintenance(@PathVariable Long id,
                                              @Valid @RequestBody MaintenanceRequest request) {
        return R.ok(lakehouseService.maintenance(id, request));
    }
}
