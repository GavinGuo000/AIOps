package com.idap.governance.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.governance.client.DorisCheckClient;
import com.idap.governance.dto.LineageGraphVO;
import com.idap.governance.dto.MetadataQuery;
import com.idap.governance.dto.MetadataVO;
import com.idap.governance.dto.QualityResultQuery;
import com.idap.governance.dto.QualityResultVO;
import com.idap.governance.dto.QualityRuleQuery;
import com.idap.governance.dto.QualityRuleRequest;
import com.idap.governance.dto.QualityRuleVO;
import com.idap.governance.entity.DeLineage;
import com.idap.governance.entity.DeMetadata;
import com.idap.governance.entity.DeQualityResult;
import com.idap.governance.entity.DeQualityRule;
import com.idap.governance.mapper.DeLineageMapper;
import com.idap.governance.mapper.DeMetadataMapper;
import com.idap.governance.mapper.DeQualityResultMapper;
import com.idap.governance.mapper.DeQualityRuleMapper;
import com.idap.governance.service.GovernanceService;
import com.idap.governance.util.QualitySqlGenerator;
import com.idap.lakehouse.service.LakehouseService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * 数据治理服务实现（契约 §9）。
 *
 * <p>execute 按表位置分流：
 * DORIS → QualitySqlGenerator 生成聚合校验 SQL（NOT_NULL/UNIQUE/GREATER_THAN/LESS_THAN/
 * RANGE/REGEX/TIMELINESS 模板）经 Doris 只读连接执行；
 * ICEBERG → 复用 lakehouse 扫描器抽样（默认 1000 行）内存评估。
 * 结果写 de_quality_result：total/pass/fail、通过率、severity 阻断标记（ERROR→FAIL）、
 * detail_json（checkSql、errorSamples、sampled）。</p>
 */
@Slf4j
@Service
public class GovernanceServiceImpl implements GovernanceService {

    /** 支持的执行目标类型 */
    private static final Set<String> EXECUTABLE_TARGETS = Set.of("DORIS", "ICEBERG");

    private final DeQualityRuleMapper ruleMapper;

    private final DeQualityResultMapper resultMapper;

    private final DeMetadataMapper metadataMapper;

    private final DeLineageMapper lineageMapper;

    private final DorisCheckClient dorisCheckClient;

    private final LakehouseService lakehouseService;

    /** Iceberg 抽样行数 */
    private final int icebergSampleLimit;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public GovernanceServiceImpl(DeQualityRuleMapper ruleMapper,
                                 DeQualityResultMapper resultMapper,
                                 DeMetadataMapper metadataMapper,
                                 DeLineageMapper lineageMapper,
                                 DorisCheckClient dorisCheckClient,
                                 LakehouseService lakehouseService,
                                 @Value("${IDAP_QUALITY_SAMPLE_LIMIT:1000}") int icebergSampleLimit) {
        this.ruleMapper = ruleMapper;
        this.resultMapper = resultMapper;
        this.metadataMapper = metadataMapper;
        this.lineageMapper = lineageMapper;
        this.dorisCheckClient = dorisCheckClient;
        this.lakehouseService = lakehouseService;
        this.icebergSampleLimit = icebergSampleLimit;
    }

    // ================= 规则 CRUD =================

    @Override
    public PageResult<QualityRuleVO> rulePage(QualityRuleQuery query) {
        LambdaQueryWrapper<DeQualityRule> wrapper = new LambdaQueryWrapper<DeQualityRule>()
                .like(StringUtils.hasText(query.getName()), DeQualityRule::getName, query.getName())
                .eq(StringUtils.hasText(query.getRuleType()), DeQualityRule::getRuleType, query.getRuleType())
                .eq(StringUtils.hasText(query.getSeverity()), DeQualityRule::getSeverity, query.getSeverity())
                .like(StringUtils.hasText(query.getTableName()), DeQualityRule::getTableName, query.getTableName())
                .orderByDesc(DeQualityRule::getCreateTime);
        Page<DeQualityRule> page = ruleMapper.selectPage(query.toPage(), wrapper);
        List<QualityRuleVO> records = page.getRecords().stream().map(rule -> {
            QualityRuleVO vo = toRuleVo(rule);
            attachLatestResult(vo);
            return vo;
        }).toList();
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public QualityRuleVO ruleGet(Long id) {
        QualityRuleVO vo = toRuleVo(requireRule(id));
        attachLatestResult(vo);
        return vo;
    }

    @Override
    public QualityRuleVO ruleCreate(QualityRuleRequest request) {
        checkRuleNameUnique(request.getName(), null);
        DeQualityRule rule = new DeQualityRule();
        applyRule(rule, request);
        ruleMapper.insert(rule);
        log.info("创建质量规则 name={} type={} target={}.{} id={}", rule.getName(), rule.getRuleType(),
                rule.getDatabaseName(), rule.getTableName(), rule.getId());
        return toRuleVo(rule);
    }

    @Override
    public QualityRuleVO ruleUpdate(Long id, QualityRuleRequest request) {
        DeQualityRule rule = requireRule(id);
        checkRuleNameUnique(request.getName(), id);
        applyRule(rule, request);
        ruleMapper.updateById(rule);
        return toRuleVo(rule);
    }

    @Override
    public void ruleDelete(Long id) {
        requireRule(id);
        ruleMapper.deleteById(id);
    }

    // ================= 执行 =================

    @Override
    public QualityResultVO execute(Long ruleId) {
        DeQualityRule rule = requireRule(ruleId);
        String targetType = rule.getTargetType() == null
                ? "" : rule.getTargetType().toUpperCase(Locale.ROOT);
        if (!EXECUTABLE_TARGETS.contains(targetType)) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "暂不支持的目标类型: " + rule.getTargetType() + "（仅 DORIS/ICEBERG）");
        }
        long total;
        long pass;
        ObjectNode detail = objectMapper.createObjectNode();
        if ("DORIS".equals(targetType)) {
            String checkSql = QualitySqlGenerator.generate(rule);
            Map<String, Object> row = dorisCheckClient.executeCheck(checkSql);
            total = toLong(row.get("total_count"));
            pass = toLong(row.get("pass_count"));
            detail.put("checkSql", checkSql);
            detail.put("mode", "DORIS_AGGREGATE");
        } else {
            // Iceberg：抽样内存评估（不依赖 Doris，行数上限 IDAP_QUALITY_SAMPLE_LIMIT）
            if (!StringUtils.hasText(rule.getDatabaseName())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "ICEBERG 规则缺少 databaseName");
            }
            List<Map<String, Object>> samples = lakehouseService.sampleRows(
                    rule.getCatalogId(), rule.getDatabaseName(), rule.getTableName(), icebergSampleLimit);
            long[] evaluated = evaluateInMemory(rule, samples);
            total = evaluated[0];
            pass = evaluated[1];
            detail.put("mode", "ICEBERG_SAMPLE");
            detail.put("sampled", samples.size());
        }
        long fail = Math.max(0, total - pass);
        BigDecimal passRate = total == 0 ? BigDecimal.valueOf(100)
                : BigDecimal.valueOf(pass * 100.0 / total).setScale(2, RoundingMode.HALF_UP);
        // 阻断标记：severity=ERROR 且存在失败 → FAIL；WARN 且存在失败 → WARN
        boolean blocking = "ERROR".equalsIgnoreCase(rule.getSeverity());
        String status = fail == 0 ? "PASS" : (blocking ? "FAIL" : "WARN");
        detail.put("errorSamples", fail);
        detail.put("blocking", blocking);

        DeQualityResult result = new DeQualityResult();
        result.setRuleId(rule.getId());
        result.setRuleName(rule.getName());
        result.setTargetTable(StringUtils.hasText(rule.getDatabaseName())
                ? rule.getDatabaseName() + "." + rule.getTableName() : rule.getTableName());
        result.setCheckTime(OffsetDateTime.now());
        result.setTotalCount(total);
        result.setPassCount(pass);
        result.setFailCount(fail);
        result.setPassRate(passRate);
        result.setStatus(status);
        result.setDetailJson(detail.toString());
        resultMapper.insert(result);
        log.info("质量检查完成 rule={} status={} total={} fail={}", ruleId, status, total, fail);
        return toResultVo(result);
    }

    @Override
    public PageResult<QualityResultVO> resultPage(QualityResultQuery query) {
        LambdaQueryWrapper<DeQualityResult> wrapper = new LambdaQueryWrapper<DeQualityResult>()
                .eq(query.getRuleId() != null, DeQualityResult::getRuleId, query.getRuleId())
                .like(StringUtils.hasText(query.getRuleName()), DeQualityResult::getRuleName, query.getRuleName())
                .eq(StringUtils.hasText(query.getStatus()), DeQualityResult::getStatus, query.getStatus())
                .like(StringUtils.hasText(query.getTableName()), DeQualityResult::getTargetTable, query.getTableName())
                .orderByDesc(DeQualityResult::getCheckTime);
        Page<DeQualityResult> page = resultMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream().map(this::toResultVo).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    // ================= 元数据/血缘 =================

    @Override
    public PageResult<MetadataVO> metadataPage(MetadataQuery query) {
        LambdaQueryWrapper<DeMetadata> wrapper = new LambdaQueryWrapper<DeMetadata>()
                .eq(StringUtils.hasText(query.getSourceType()), DeMetadata::getSourceType, query.getSourceType())
                .eq(StringUtils.hasText(query.getDatabaseName()), DeMetadata::getDatabaseName, query.getDatabaseName())
                .like(StringUtils.hasText(query.getTableName()), DeMetadata::getTableName, query.getTableName())
                .like(StringUtils.hasText(query.getColumnName()), DeMetadata::getColumnName, query.getColumnName())
                .orderByAsc(DeMetadata::getSourceType)
                .orderByAsc(DeMetadata::getDatabaseName)
                .orderByAsc(DeMetadata::getTableName)
                .orderByAsc(DeMetadata::getOrdinalPosition);
        Page<DeMetadata> page = metadataMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream().map(this::toMetadataVo).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public LineageGraphVO lineage(String table) {
        if (!StringUtils.hasText(table)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "table 不能为空");
        }
        LineageGraphVO graph = new LineageGraphVO();
        graph.setTable(table);
        Set<String> nodeIds = new LinkedHashSet<>();
        // 上游：target_name = table
        for (DeLineage edge : lineageMapper.selectList(new LambdaQueryWrapper<DeLineage>()
                .eq(DeLineage::getTargetName, table))) {
            addNode(graph, nodeIds, edge.getSourceName(), edge.getSourceType());
            addNode(graph, nodeIds, edge.getTargetName(), edge.getTargetType());
            graph.getEdges().add(new LineageGraphVO.Edge(
                    edge.getSourceName(), edge.getTargetName(), edge.getJobName()));
        }
        // 下游：source_name = table
        for (DeLineage edge : lineageMapper.selectList(new LambdaQueryWrapper<DeLineage>()
                .eq(DeLineage::getSourceName, table))) {
            addNode(graph, nodeIds, edge.getSourceName(), edge.getSourceType());
            addNode(graph, nodeIds, edge.getTargetName(), edge.getTargetType());
            graph.getEdges().add(new LineageGraphVO.Edge(
                    edge.getSourceName(), edge.getTargetName(), edge.getJobName()));
        }
        return graph;
    }

    // ================= Iceberg 内存评估 =================

    /** 返回 [total, pass] */
    long[] evaluateInMemory(DeQualityRule rule, List<Map<String, Object>> rows) {
        String type = rule.getRuleType().toUpperCase(Locale.ROOT);
        String column = rule.getColumnName();
        String expression = rule.getRuleExpression() == null ? "" : rule.getRuleExpression().trim();
        long total = rows.size();
        long pass = 0;
        switch (type) {
            case "NOT_NULL" -> {
                for (Map<String, Object> row : rows) {
                    if (row.get(column) != null) {
                        pass++;
                    }
                }
            }
            case "UNIQUE" -> {
                Map<Object, Integer> freq = new HashMap<>();
                for (Map<String, Object> row : rows) {
                    Object value = row.get(column);
                    if (value != null) {
                        freq.merge(value, 1, Integer::sum);
                    }
                }
                for (Map<String, Object> row : rows) {
                    Object value = row.get(column);
                    if (value != null && freq.get(value) == 1) {
                        pass++;
                    }
                }
            }
            case "GREATER_THAN", "LESS_THAN" -> {
                BigDecimal threshold = parseNumber(expression);
                for (Map<String, Object> row : rows) {
                    BigDecimal value = toNumberOrNull(row.get(column));
                    if (value != null && ("GREATER_THAN".equals(type)
                            ? value.compareTo(threshold) > 0 : value.compareTo(threshold) < 0)) {
                        pass++;
                    }
                }
            }
            case "RANGE" -> {
                String[] bounds = expression.split(",");
                if (bounds.length != 2) {
                    throw new BizException(ErrorCode.BAD_REQUEST, "RANGE 参数须为 min,max");
                }
                BigDecimal min = parseNumber(bounds[0]);
                BigDecimal max = parseNumber(bounds[1]);
                for (Map<String, Object> row : rows) {
                    BigDecimal value = toNumberOrNull(row.get(column));
                    if (value != null && value.compareTo(min) >= 0 && value.compareTo(max) <= 0) {
                        pass++;
                    }
                }
            }
            case "REGEX" -> {
                Pattern pattern;
                try {
                    pattern = Pattern.compile(expression);
                } catch (PatternSyntaxException e) {
                    throw new BizException(ErrorCode.BAD_REQUEST, "非法正则: " + e.getMessage());
                }
                for (Map<String, Object> row : rows) {
                    Object value = row.get(column);
                    if (value != null && pattern.matcher(value.toString()).matches()) {
                        pass++;
                    }
                }
            }
            case "TIMELINESS" -> {
                long minutes = parseNumber(expression).longValue();
                OffsetDateTime boundary = OffsetDateTime.now(ZoneOffset.UTC).minusMinutes(minutes);
                for (Map<String, Object> row : rows) {
                    OffsetDateTime time = parseTime(row.get(column));
                    if (time != null && time.isAfter(boundary)) {
                        pass++;
                    }
                }
            }
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的规则类型: " + type);
        }
        return new long[]{total, pass};
    }

    // ================= 内部工具 =================

    private void addNode(LineageGraphVO graph, Set<String> nodeIds, String id, String type) {
        if (nodeIds.add(id)) {
            graph.getNodes().add(new LineageGraphVO.Node(id, type, id));
        }
    }

    private DeQualityRule requireRule(Long id) {
        DeQualityRule rule = ruleMapper.selectById(id);
        if (rule == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "质量规则不存在: " + id);
        }
        return rule;
    }

    private void checkRuleNameUnique(String name, Long excludeId) {
        Long count = ruleMapper.selectCount(new LambdaQueryWrapper<DeQualityRule>()
                .eq(DeQualityRule::getName, name)
                .ne(excludeId != null, DeQualityRule::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "规则名称已存在: " + name);
        }
    }

    private void applyRule(DeQualityRule rule, QualityRuleRequest request) {
        rule.setName(request.getName());
        rule.setRuleType(request.getRuleType().toUpperCase(Locale.ROOT));
        rule.setSeverity(request.getSeverity() == null ? "WARN" : request.getSeverity().toUpperCase(Locale.ROOT));
        rule.setTargetType(request.getTargetType().toUpperCase(Locale.ROOT));
        rule.setCatalogId(request.getCatalogId());
        rule.setDatasourceId(request.getDatasourceId());
        rule.setDatabaseName(request.getDatabaseName());
        rule.setTableName(request.getTableName());
        rule.setColumnName(request.getColumnName());
        rule.setRuleExpression(request.getRuleExpression());
        rule.setEnabled(request.getEnabled() == null ? 1 : request.getEnabled());
        rule.setDescription(request.getDescription());
        // 创建时即校验规则参数可生成/可评估（避免运行期才暴露配置错误）
        if (!QualitySqlGenerator.SUPPORTED_TYPES.contains(rule.getRuleType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "不支持的规则类型: " + rule.getRuleType());
        }
    }

    /** 最近一次检查结果（status/lastRunAt/lastPassRate） */
    private void attachLatestResult(QualityRuleVO vo) {
        List<DeQualityResult> latest = resultMapper.selectList(new LambdaQueryWrapper<DeQualityResult>()
                .eq(DeQualityResult::getRuleId, vo.getId())
                .orderByDesc(DeQualityResult::getCheckTime)
                .last("LIMIT 1"));
        if (!latest.isEmpty()) {
            DeQualityResult result = latest.get(0);
            vo.setStatus(result.getStatus());
            vo.setLastRunAt(result.getCheckTime());
            vo.setLastPassRate(result.getPassRate());
        }
    }

    private QualityRuleVO toRuleVo(DeQualityRule rule) {
        QualityRuleVO vo = new QualityRuleVO();
        vo.setId(rule.getId());
        vo.setName(rule.getName());
        vo.setRuleType(rule.getRuleType());
        vo.setSeverity(rule.getSeverity());
        vo.setTargetType(rule.getTargetType());
        vo.setCatalogId(rule.getCatalogId());
        vo.setDatasourceId(rule.getDatasourceId());
        vo.setDatabaseName(rule.getDatabaseName());
        vo.setDatabase(rule.getDatabaseName());
        vo.setTableName(rule.getTableName());
        vo.setColumnName(rule.getColumnName());
        vo.setRuleExpression(rule.getRuleExpression());
        vo.setExpression(rule.getRuleExpression());
        vo.setEnabled(rule.getEnabled());
        vo.setDescription(rule.getDescription());
        vo.setCreateTime(rule.getCreateTime());
        vo.setUpdateTime(rule.getUpdateTime());
        return vo;
    }

    private QualityResultVO toResultVo(DeQualityResult result) {
        QualityResultVO vo = new QualityResultVO();
        vo.setId(result.getId());
        vo.setRuleId(result.getRuleId());
        vo.setRuleName(result.getRuleName());
        vo.setTargetTable(result.getTargetTable());
        vo.setTableName(result.getTargetTable());
        vo.setPassed(result.getFailCount() != null && result.getFailCount() == 0);
        vo.setTotalCount(result.getTotalCount());
        vo.setPassCount(result.getPassCount());
        vo.setFailCount(result.getFailCount());
        vo.setFailedCount(result.getFailCount());
        vo.setPassRate(result.getPassRate());
        vo.setStatus(result.getStatus());
        vo.setDetailJson(result.getDetailJson());
        vo.setDetail(result.getDetailJson());
        vo.setCheckTime(result.getCheckTime());
        vo.setExecuteTime(result.getCheckTime());
        vo.setCreateTime(result.getCreateTime());
        return vo;
    }

    private MetadataVO toMetadataVo(DeMetadata entity) {
        MetadataVO vo = new MetadataVO();
        vo.setId(entity.getId());
        vo.setSourceType(entity.getSourceType());
        vo.setDatasourceId(entity.getDatasourceId());
        vo.setCatalogId(entity.getCatalogId());
        vo.setDatabaseName(entity.getDatabaseName());
        vo.setTableName(entity.getTableName());
        vo.setColumnName(entity.getColumnName());
        vo.setColumnType(entity.getColumnType());
        vo.setColumnComment(entity.getColumnComment());
        vo.setIsPrimaryKey(entity.getIsPrimaryKey());
        vo.setIsNullable(entity.getIsNullable());
        vo.setOrdinalPosition(entity.getOrdinalPosition());
        vo.setExtraJson(entity.getExtraJson());
        vo.setSyncedTime(entity.getSyncedTime());
        vo.setCreateTime(entity.getCreateTime());
        return vo;
    }

    private long toLong(Object value) {
        if (value == null) {
            return 0;
        }
        if (value instanceof Number number) {
            return number.longValue();
        }
        try {
            return Long.parseLong(value.toString());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private BigDecimal parseNumber(String value) {
        try {
            return new BigDecimal(value.trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.BAD_REQUEST, "规则参数须为数值: " + value);
        }
    }

    private BigDecimal toNumberOrNull(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof BigDecimal decimal) {
            return decimal;
        }
        if (value instanceof Number number) {
            return BigDecimal.valueOf(number.doubleValue());
        }
        try {
            return new BigDecimal(value.toString().trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** 时间解析（ISO 偏移/本地、空格分隔，失败 null 计为不通过） */
    private OffsetDateTime parseTime(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof OffsetDateTime odt) {
            return odt;
        }
        if (value instanceof java.sql.Timestamp ts) {
            return ts.toInstant().atOffset(ZoneOffset.UTC);
        }
        if (value instanceof LocalDateTime ldt) {
            return ldt.atOffset(ZoneOffset.UTC);
        }
        String text = value.toString().trim();
        try {
            return OffsetDateTime.parse(text);
        } catch (DateTimeParseException ignored) {
            // fallthrough
        }
        try {
            return LocalDateTime.parse(text.replace(' ', 'T')).atOffset(ZoneOffset.UTC);
        } catch (DateTimeParseException e) {
            return null;
        }
    }
}
