package com.idap.datasource.controller;

import com.idap.common.api.PageResult;
import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.datasource.dto.ColumnInfo;
import com.idap.datasource.dto.DatasourceQuery;
import com.idap.datasource.dto.DatasourceRequest;
import com.idap.datasource.dto.DatasourceTestResult;
import com.idap.datasource.dto.DatasourceVO;
import com.idap.datasource.dto.TableInfo;
import com.idap.datasource.service.DatasourceService;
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
 * 数据源管理（契约 §9：/datasources CRUD、test、databases/tables/columns）。
 * 权限编码与 05_seed.sql 一致（de:datasource:*）。
 */
@Tag(name = "数据源管理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/datasources")
@RequiredArgsConstructor
public class DatasourceController {

    private final DatasourceService datasourceService;

    /** 分页查询（密码脱敏） */
    @Operation(summary = "数据源分页列表")
    @GetMapping
    @PreAuthorize("hasAuthority('de:datasource:list')")
    public R<PageResult<DatasourceVO>> page(@Valid DatasourceQuery query) {
        return R.ok(datasourceService.page(query));
    }

    /** 详情 */
    @Operation(summary = "数据源详情")
    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('de:datasource:list')")
    public R<DatasourceVO> getById(@PathVariable Long id) {
        return R.ok(datasourceService.getById(id));
    }

    /** 创建 */
    @Operation(summary = "创建数据源")
    @PostMapping
    @PreAuthorize("hasAuthority('de:datasource:create')")
    public R<Long> create(@Valid @RequestBody DatasourceRequest request) {
        return R.ok(datasourceService.create(request));
    }

    /** 更新 */
    @Operation(summary = "更新数据源")
    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('de:datasource:edit')")
    public R<Void> update(@PathVariable Long id, @Valid @RequestBody DatasourceRequest request) {
        datasourceService.update(id, request);
        return R.ok();
    }

    /** 删除 */
    @Operation(summary = "删除数据源")
    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('de:datasource:delete')")
    public R<Void> delete(@PathVariable Long id) {
        datasourceService.delete(id);
        return R.ok();
    }

    /** 连接测试 */
    @Operation(summary = "JDBC 连接测试")
    @PostMapping("/{id}/test")
    @PreAuthorize("hasAuthority('de:datasource:test')")
    public R<DatasourceTestResult> test(@PathVariable Long id) {
        return R.ok(datasourceService.test(id));
    }

    /** 数据库列表 */
    @Operation(summary = "数据库列表")
    @GetMapping("/{id}/databases")
    @PreAuthorize("hasAuthority('de:datasource:list')")
    public R<List<String>> databases(@PathVariable Long id) {
        return R.ok(datasourceService.databases(id));
    }

    /** 表列表 */
    @Operation(summary = "数据表列表")
    @GetMapping("/{id}/tables")
    @PreAuthorize("hasAuthority('de:datasource:list')")
    public R<List<TableInfo>> tables(@PathVariable Long id,
                                     @RequestParam(required = false) String database) {
        return R.ok(datasourceService.tables(id, database));
    }

    /** 字段列表 */
    @Operation(summary = "字段列表")
    @GetMapping("/{id}/columns")
    @PreAuthorize("hasAuthority('de:datasource:list')")
    public R<List<ColumnInfo>> columns(@PathVariable Long id,
                                       @RequestParam(required = false) String database,
                                       @RequestParam String table) {
        return R.ok(datasourceService.columns(id, database, table));
    }
}
