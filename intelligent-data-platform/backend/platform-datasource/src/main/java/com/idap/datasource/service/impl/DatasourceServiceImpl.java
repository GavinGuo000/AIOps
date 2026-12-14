package com.idap.datasource.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.datasource.client.JdbcConnectionFactory;
import com.idap.datasource.dto.ColumnInfo;
import com.idap.datasource.dto.DatasourceQuery;
import com.idap.datasource.dto.DatasourceRequest;
import com.idap.datasource.dto.DatasourceTestResult;
import com.idap.datasource.dto.DatasourceVO;
import com.idap.datasource.dto.TableInfo;
import com.idap.datasource.entity.DeDatasource;
import com.idap.datasource.mapper.DeDatasourceMapper;
import com.idap.datasource.service.DatasourceService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 数据源服务实现：CRUD（密码脱敏）+ DriverManager 连接测试 + DatabaseMetaData 元数据查询。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DatasourceServiceImpl implements DatasourceService {

    private final DeDatasourceMapper datasourceMapper;

    private final JdbcConnectionFactory connectionFactory;

    @Override
    public PageResult<DatasourceVO> page(DatasourceQuery query) {
        LambdaQueryWrapper<DeDatasource> wrapper = new LambdaQueryWrapper<DeDatasource>()
                .like(StringUtils.hasText(query.getName()), DeDatasource::getName, query.getName())
                .eq(StringUtils.hasText(query.getType()), DeDatasource::getType, query.getType())
                .eq(query.getStatus() != null, DeDatasource::getStatus, query.getStatus())
                .orderByDesc(DeDatasource::getCreateTime);
        Page<DeDatasource> page = datasourceMapper.selectPage(query.toPage(), wrapper);
        List<DatasourceVO> records = page.getRecords().stream().map(this::toVo).toList();
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public DatasourceVO getById(Long id) {
        return toVo(requireDatasource(id));
    }

    @Override
    public Long create(DatasourceRequest request) {
        checkNameUnique(request.getName(), null);
        DeDatasource ds = new DeDatasource();
        applyRequest(ds, request);
        datasourceMapper.insert(ds);
        log.info("创建数据源 name={} type={} id={}", ds.getName(), ds.getType(), ds.getId());
        return ds.getId();
    }

    @Override
    public void update(Long id, DatasourceRequest request) {
        DeDatasource ds = requireDatasource(id);
        checkNameUnique(request.getName(), id);
        applyRequest(ds, request);
        // 密码留空表示保留原密码（前端不回显密码）
        if (!StringUtils.hasText(request.getPassword())) {
            ds.setPassword(null);
        }
        datasourceMapper.updateById(ds);
        log.info("更新数据源 id={}", id);
    }

    @Override
    public void delete(Long id) {
        requireDatasource(id);
        datasourceMapper.deleteById(id);
        log.info("删除数据源 id={}", id);
    }

    @Override
    public DatasourceTestResult test(Long id) {
        DeDatasource ds = requireDatasource(id);
        long start = System.currentTimeMillis();
        boolean connected = false;
        String message;
        try (Connection conn = connectionFactory.create(ds)) {
            connected = conn.isValid(5);
            message = connected ? "连接成功" : "连接无效";
        } catch (SQLException e) {
            message = "连接失败: " + e.getMessage();
            log.warn("数据源连接测试失败 id={} url={}: {}", id, ds.getHost(), e.getMessage());
        }
        long cost = System.currentTimeMillis() - start;
        // 回填最近测试结果
        DeDatasource update = new DeDatasource();
        update.setId(id);
        update.setLastTestTime(OffsetDateTime.now());
        update.setLastTestResult(connected ? 1 : 0);
        datasourceMapper.updateById(update);
        return new DatasourceTestResult(connected, message, cost);
    }

    @Override
    public List<String> databases(Long id) {
        DeDatasource ds = requireDatasource(id);
        try (Connection conn = connectionFactory.create(ds)) {
            List<String> names = new ArrayList<>();
            try (ResultSet rs = conn.getMetaData().getCatalogs()) {
                while (rs.next()) {
                    String name = rs.getString("TABLE_CAT");
                    // PostgreSQL 模板库不展示
                    if (name != null && !name.startsWith("template")) {
                        names.add(name);
                    }
                }
            }
            return names;
        } catch (SQLException e) {
            throw unavailable(ds, e);
        }
    }

    @Override
    public List<TableInfo> tables(Long id, String database) {
        DeDatasource ds = requireDatasource(id);
        String catalog = StringUtils.hasText(database) ? database : ds.getDatabaseName();
        try (Connection conn = connectionFactory.create(ds)) {
            List<TableInfo> tables = new ArrayList<>();
            try (ResultSet rs = conn.getMetaData().getTables(catalog, schemaPattern(ds), "%",
                    new String[]{"TABLE", "VIEW"})) {
                while (rs.next()) {
                    tables.add(new TableInfo(rs.getString("TABLE_NAME"), rs.getString("TABLE_CAT"),
                            rs.getString("REMARKS"), rs.getString("TABLE_TYPE")));
                }
            }
            return tables;
        } catch (SQLException e) {
            throw unavailable(ds, e);
        }
    }

    @Override
    public List<ColumnInfo> columns(Long id, String database, String table) {
        DeDatasource ds = requireDatasource(id);
        String catalog = StringUtils.hasText(database) ? database : ds.getDatabaseName();
        try (Connection conn = connectionFactory.create(ds)) {
            DatabaseMetaData meta = conn.getMetaData();
            Set<String> pks = new HashSet<>();
            try (ResultSet rs = meta.getPrimaryKeys(catalog, schemaPattern(ds), table)) {
                while (rs.next()) {
                    pks.add(rs.getString("COLUMN_NAME"));
                }
            }
            List<ColumnInfo> columns = new ArrayList<>();
            try (ResultSet rs = meta.getColumns(catalog, schemaPattern(ds), table, "%")) {
                while (rs.next()) {
                    ColumnInfo col = new ColumnInfo();
                    col.setName(rs.getString("COLUMN_NAME"));
                    col.setType(rs.getString("TYPE_NAME"));
                    col.setNullable("YES".equalsIgnoreCase(rs.getString("IS_NULLABLE")));
                    col.setPrimaryKey(pks.contains(col.getName()));
                    col.setComment(rs.getString("REMARKS"));
                    col.setOrdinalPosition(rs.getInt("ORDINAL_POSITION"));
                    columns.add(col);
                }
            }
            return columns;
        } catch (SQLException e) {
            throw unavailable(ds, e);
        }
    }

    /** PostgreSQL 默认 public schema；MySQL/Doris 无 schema 概念 */
    private String schemaPattern(DeDatasource ds) {
        return "POSTGRESQL".equalsIgnoreCase(ds.getType()) ? "public" : null;
    }

    /** 外部库不可达 → 50300（契约 §5） */
    private BizException unavailable(DeDatasource ds, SQLException e) {
        log.warn("数据源元数据查询失败 id={} host={}: {}", ds.getId(), ds.getHost(), e.getMessage());
        return new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                "数据源不可达: " + ds.getHost() + ":" + ds.getPort() + " (" + e.getMessage() + ")", e);
    }

    private DeDatasource requireDatasource(Long id) {
        DeDatasource ds = datasourceMapper.selectById(id);
        if (ds == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "数据源不存在: " + id);
        }
        return ds;
    }

    private void checkNameUnique(String name, Long excludeId) {
        Long count = datasourceMapper.selectCount(new LambdaQueryWrapper<DeDatasource>()
                .eq(DeDatasource::getName, name)
                .ne(excludeId != null, DeDatasource::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "数据源名称已存在: " + name);
        }
    }

    private void applyRequest(DeDatasource ds, DatasourceRequest request) {
        ds.setName(request.getName());
        ds.setType(request.getType());
        ds.setHost(request.getHost());
        ds.setPort(request.getPort());
        ds.setDatabaseName(request.getDatabaseName());
        ds.setUsername(request.getUsername());
        if (StringUtils.hasText(request.getPassword())) {
            ds.setPassword(request.getPassword());
        }
        ds.setJdbcParams(request.getJdbcParams());
        ds.setDescription(request.getDescription());
        ds.setStatus(request.getStatus() == null ? 1 : request.getStatus());
    }

    /** 实体 → VO（密码脱敏：仅暴露 hasPassword 标记） */
    private DatasourceVO toVo(DeDatasource ds) {
        DatasourceVO vo = new DatasourceVO();
        vo.setId(ds.getId());
        vo.setName(ds.getName());
        vo.setType(ds.getType());
        vo.setHost(ds.getHost());
        vo.setPort(ds.getPort());
        vo.setDatabaseName(ds.getDatabaseName());
        vo.setUsername(ds.getUsername());
        vo.setHasPassword(StringUtils.hasText(ds.getPassword()));
        vo.setJdbcParams(ds.getJdbcParams());
        vo.setDescription(ds.getDescription());
        vo.setStatus(ds.getStatus());
        vo.setLastTestTime(ds.getLastTestTime());
        vo.setLastTestResult(ds.getLastTestResult());
        vo.setCreateTime(ds.getCreateTime());
        vo.setUpdateTime(ds.getUpdateTime());
        return vo;
    }
}
