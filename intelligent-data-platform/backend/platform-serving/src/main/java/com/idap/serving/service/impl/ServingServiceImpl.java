package com.idap.serving.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.idap.auth.util.SecurityUtil;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.serving.client.DorisJdbcClient;
import com.idap.serving.client.StreamLoadClient;
import com.idap.serving.dto.ColumnVO;
import com.idap.serving.dto.DorisQueryRequest;
import com.idap.serving.dto.QueryHistoryQuery;
import com.idap.serving.dto.QueryHistoryVO;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import com.idap.serving.dto.TableVO;
import com.idap.serving.entity.DeQueryLog;
import com.idap.serving.mapper.DeQueryLogMapper;
import com.idap.serving.service.ServingService;
import com.idap.serving.util.ReadOnlySqlValidator;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Doris 数据服务实现（契约 §8/§9）。
 *
 * <p>query：ReadOnlySqlValidator 只读校验（Java 侧轻量校验，ai 侧有 sqlglot AST 强校验）→
 * 强制 LIMIT（缺省补全、超上限改写）→ Statement.setQueryTimeout → 记录耗时 →
 * 无论成功/失败/拦截均写 de_query_log。</p>
 */
@Slf4j
@Service
public class ServingServiceImpl implements ServingService {

    /** 默认返回行数上限 */
    private static final int DEFAULT_LIMIT = 1000;

    private final DorisJdbcClient dorisJdbcClient;

    private final StreamLoadClient streamLoadClient;

    private final DeQueryLogMapper queryLogMapper;

    /** 全局最大返回行数（服务端硬上限） */
    private final int maxRows;

    /** 全局最大超时（秒） */
    private final int maxTimeoutSeconds;

    public ServingServiceImpl(DorisJdbcClient dorisJdbcClient,
                              StreamLoadClient streamLoadClient,
                              DeQueryLogMapper queryLogMapper,
                              @Value("${IDAP_SERVING_MAX_ROWS:5000}") int maxRows,
                              @Value("${IDAP_SERVING_MAX_TIMEOUT_SECONDS:300}") int maxTimeoutSeconds) {
        this.dorisJdbcClient = dorisJdbcClient;
        this.streamLoadClient = streamLoadClient;
        this.queryLogMapper = queryLogMapper;
        this.maxRows = maxRows;
        this.maxTimeoutSeconds = maxTimeoutSeconds;
    }

    @Override
    public List<String> databases() {
        return dorisJdbcClient.listDatabases();
    }

    @Override
    public List<TableVO> tables(String database) {
        return dorisJdbcClient.listTables(database);
    }

    @Override
    public List<ColumnVO> tableSchema(String database, String table) {
        return dorisJdbcClient.tableSchema(database, table);
    }

    @Override
    public QueryResultVO query(DorisQueryRequest request) {
        int limit = clamp(request.getLimit() == null ? DEFAULT_LIMIT : request.getLimit(), 1, maxRows);
        int timeout = clamp(request.getTimeoutSeconds() == null ? 30 : request.getTimeoutSeconds(),
                1, maxTimeoutSeconds);
        String normalized;
        try {
            normalized = ReadOnlySqlValidator.validateReadOnly(request.getSql());
        } catch (BizException e) {
            // 只读校验拦截：记 REJECTED 后原样抛出（40000）
            writeLog(request, null, "REJECTED", 0, 0, e.getMessage());
            throw e;
        }
        String effectiveSql = ReadOnlySqlValidator.enforceLimit(normalized, limit);
        long start = System.currentTimeMillis();
        try {
            QueryResultVO result = dorisJdbcClient.execute(effectiveSql, request.getDatabase(), limit, timeout);
            writeLog(request, effectiveSql, "SUCCESS", result.getRowCount(),
                    System.currentTimeMillis() - start, null);
            return result;
        } catch (BizException e) {
            writeLog(request, effectiveSql, "FAILED", 0, System.currentTimeMillis() - start, e.getMessage());
            throw e;
        }
    }

    @Override
    public PageResult<QueryHistoryVO> queryHistory(QueryHistoryQuery query) {
        LambdaQueryWrapper<DeQueryLog> wrapper = new LambdaQueryWrapper<DeQueryLog>()
                .eq(StringUtils.hasText(query.getDatabase()), DeQueryLog::getDatabaseName, query.getDatabase())
                .like(StringUtils.hasText(query.getUsername()), DeQueryLog::getUsername, query.getUsername())
                .eq(StringUtils.hasText(query.getStatus()), DeQueryLog::getStatus, query.getStatus())
                .orderByDesc(DeQueryLog::getQueryTime);
        Page<DeQueryLog> page = queryLogMapper.selectPage(query.toPage(), wrapper);
        List<QueryHistoryVO> records = page.getRecords().stream().map(entry -> {
            QueryHistoryVO vo = new QueryHistoryVO();
            vo.setId(entry.getId());
            vo.setSql(entry.getSqlText());
            vo.setDatabase(entry.getDatabaseName());
            vo.setUsername(entry.getUsername());
            vo.setStatus(entry.getStatus());
            vo.setRowCount(entry.getRowCount());
            vo.setCostMs(entry.getElapsedMs());
            vo.setErrorMessage(entry.getErrorMessage());
            vo.setCreateTime(entry.getQueryTime());
            return vo;
        }).toList();
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public StreamLoadResultVO streamLoad(StreamLoadRequest request) {
        StreamLoadResultVO result = streamLoadClient.streamLoad(request);
        log.info("Stream Load 完成 db={} table={} label={} status={} loaded={}",
                request.getDatabase(), request.getTable(), result.getLabel(),
                result.getStatus(), result.getNumberLoadedRows());
        return result;
    }

    /** 写查询历史（用户身份取 JWT 上下文；失败仅告警不阻断查询主流程） */
    private void writeLog(DorisQueryRequest request, String executedSql, String status,
                          int rowCount, long elapsedMs, String errorMessage) {
        try {
            DeQueryLog entry = new DeQueryLog();
            entry.setUserId(SecurityUtil.getCurrentUserId());
            entry.setUsername(SecurityUtil.getCurrentUsername());
            entry.setDatabaseName(request.getDatabase());
            entry.setSqlText(StringUtils.hasText(executedSql) ? executedSql : request.getSql());
            entry.setRowCount(rowCount);
            entry.setElapsedMs(elapsedMs);
            entry.setStatus(status);
            entry.setErrorMessage(errorMessage != null && errorMessage.length() > 2000
                    ? errorMessage.substring(0, 2000) : errorMessage);
            entry.setQueryTime(OffsetDateTime.now());
            queryLogMapper.insert(entry);
        } catch (Exception e) {
            log.warn("写入 de_query_log 失败（忽略）: {}", e.getMessage());
        }
    }

    private int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(value, max));
    }
}
