package com.idap.ingestion.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.ingestion.client.FlinkRestClient;
import com.idap.ingestion.client.FlinkSqlGatewayClient;
import com.idap.ingestion.client.SourceSchemaReader;
import com.idap.ingestion.dto.SourceColumnMeta;
import com.idap.ingestion.dto.TaskLogVO;
import com.idap.ingestion.dto.TaskQuery;
import com.idap.ingestion.dto.TaskRequest;
import com.idap.ingestion.dto.TaskStatusVO;
import com.idap.ingestion.dto.TaskVO;
import com.idap.ingestion.entity.DatasourceRef;
import com.idap.ingestion.entity.DeDataTask;
import com.idap.ingestion.mapper.DatasourceRefMapper;
import com.idap.ingestion.mapper.DeDataTaskMapper;
import com.idap.ingestion.service.CdcSqlGenerator;
import com.idap.ingestion.service.DataTaskService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 采集任务服务实现（契约 §9/§11）。
 *
 * <p>start：校验任务/数据源 → JDBC 读源表结构 → 生成 CDC SQL →
 * SQL Gateway 逐条执行（SET/CREATE 轮询至 FINISHED，INSERT 轮询后取 JobID）→
 * 运行时句柄存 config_json.runtime → 状态 RUNNING。失败记 lastError 并清理会话。</p>
 *
 * <p>stop/status/logs 经 Flink REST（http://flink-jobmanager:8081）；
 * 外部服务不可达统一 50300，禁止假状态。</p>
 */
@Slf4j
@Service
public class DataTaskServiceImpl implements DataTaskService {

    /** SET/CREATE 语句轮询上限（60 次 × 200ms = 12s） */
    private static final int DDL_POLL_MAX = 60;

    /** INSERT 提交轮询上限（120 次 × 500ms = 60s） */
    private static final int INSERT_POLL_MAX = 120;

    /** lastError 落库最大长度 */
    private static final int ERROR_MAX_LENGTH = 4000;

    private final DeDataTaskMapper taskMapper;

    private final DatasourceRefMapper datasourceRefMapper;

    private final SourceSchemaReader schemaReader;

    private final CdcSqlGenerator sqlGenerator;

    private final FlinkSqlGatewayClient gatewayClient;

    private final FlinkRestClient flinkRestClient;

    private final String kafkaBootstrap;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public DataTaskServiceImpl(DeDataTaskMapper taskMapper,
                               DatasourceRefMapper datasourceRefMapper,
                               SourceSchemaReader schemaReader,
                               CdcSqlGenerator sqlGenerator,
                               FlinkSqlGatewayClient gatewayClient,
                               FlinkRestClient flinkRestClient,
                               @Value("${KAFKA_BOOTSTRAP_SERVERS:kafka:9092}") String kafkaBootstrap) {
        this.taskMapper = taskMapper;
        this.datasourceRefMapper = datasourceRefMapper;
        this.schemaReader = schemaReader;
        this.sqlGenerator = sqlGenerator;
        this.gatewayClient = gatewayClient;
        this.flinkRestClient = flinkRestClient;
        this.kafkaBootstrap = kafkaBootstrap;
    }

    @Override
    public PageResult<TaskVO> page(TaskQuery query) {
        LambdaQueryWrapper<DeDataTask> wrapper = new LambdaQueryWrapper<DeDataTask>()
                .like(StringUtils.hasText(query.getName()), DeDataTask::getName, query.getName())
                .eq(StringUtils.hasText(query.getStatus()), DeDataTask::getStatus, query.getStatus())
                .eq(query.getDatasourceId() != null, DeDataTask::getDatasourceId, query.getDatasourceId())
                .orderByDesc(DeDataTask::getCreateTime);
        Page<DeDataTask> page = taskMapper.selectPage(query.toPage(), wrapper);
        List<TaskVO> records = page.getRecords().stream().map(this::toVo).toList();
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public TaskVO getById(Long id) {
        return toVo(requireTask(id));
    }

    @Override
    public Long create(TaskRequest request) {
        checkNameUnique(request.getName(), null);
        requireDatasource(request.getDatasourceId());
        DeDataTask task = new DeDataTask();
        applyRequest(task, request);
        task.setStatus("DRAFT");
        taskMapper.insert(task);
        log.info("创建采集任务 name={} topic={} id={}", task.getName(), task.getTargetTopic(), task.getId());
        return task.getId();
    }

    @Override
    public void update(Long id, TaskRequest request) {
        DeDataTask task = requireTask(id);
        if ("RUNNING".equals(task.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "运行中的任务不可编辑，请先停止");
        }
        checkNameUnique(request.getName(), id);
        requireDatasource(request.getDatasourceId());
        // 保留运行时句柄节点（编辑配置不丢历史 JobID）
        String runtime = runtimeJson(task);
        applyRequest(task, request);
        task.setConfigJson(mergeRuntime(task.getConfigJson(), runtime));
        taskMapper.updateById(task);
        log.info("更新采集任务 id={}", id);
    }

    @Override
    public void delete(Long id) {
        DeDataTask task = requireTask(id);
        if ("RUNNING".equals(task.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "运行中的任务不可删除，请先停止");
        }
        taskMapper.deleteById(id);
        log.info("删除采集任务 id={}", id);
    }

    @Override
    public String start(Long id) {
        DeDataTask task = requireTask(id);
        if ("RUNNING".equals(task.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "任务已在运行，请勿重复启动");
        }
        DatasourceRef ds = requireDatasource(task.getDatasourceId());
        if (!"MYSQL".equalsIgnoreCase(ds.getType())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "CDC 采集仅支持 MYSQL 数据源，当前: " + ds.getType());
        }
        if (ds.getStatus() != null && ds.getStatus() == 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "数据源已禁用: " + ds.getName());
        }
        String sessionHandle = null;
        try {
            // 1. 读源表结构（字段 + 主键）
            List<SourceColumnMeta> columns = schemaReader.read(ds.getHost(), ds.getPort(),
                    ds.getUsername(), ds.getPassword(), task.getSourceDatabase(), task.getSourceTable());
            // 2. 生成 CDC SQL（SET → mysql-cdc 源表 → kafka sink → INSERT）
            List<String> statements = sqlGenerator.generate(task, ds.getHost(), ds.getPort(),
                    ds.getUsername(), ds.getPassword(), columns, kafkaBootstrap);
            // 3. Gateway 会话内逐条执行
            sessionHandle = gatewayClient.openSession("idap-cdc-" + task.getName());
            String insertOperation = null;
            String flinkJobId = null;
            for (String sql : statements) {
                String operation = gatewayClient.executeStatement(sessionHandle, sql);
                if (sql.startsWith("INSERT")) {
                    insertOperation = operation;
                    flinkJobId = awaitInsertJobId(sessionHandle, operation);
                } else {
                    awaitFinished(sessionHandle, operation);
                }
            }
            if (!StringUtils.hasText(flinkJobId)) {
                throw new BizException(ErrorCode.INTERNAL_ERROR, "Gateway 未返回 Flink JobID");
            }
            // 4. 回填运行时句柄与状态
            String configJson = mergeRuntime(task.getConfigJson(), runtimeNode(sessionHandle, insertOperation, flinkJobId));
            taskMapper.update(null, new LambdaUpdateWrapper<DeDataTask>()
                    .eq(DeDataTask::getId, id)
                    .set(DeDataTask::getStatus, "RUNNING")
                    .set(DeDataTask::getStartedTime, OffsetDateTime.now())
                    .set(DeDataTask::getLastError, null)
                    .set(DeDataTask::getConfigJson, configJson));
            log.info("采集任务启动成功 id={} flinkJobId={}", id, flinkJobId);
            return flinkJobId;
        } catch (RuntimeException e) {
            closeSessionQuietly(sessionHandle);
            taskMapper.update(null, new LambdaUpdateWrapper<DeDataTask>()
                    .eq(DeDataTask::getId, id)
                    .set(DeDataTask::getStatus, "FAILED")
                    .set(DeDataTask::getLastError, brief(e.getMessage())));
            log.warn("采集任务启动失败 id={}: {}", id, e.getMessage());
            throw e;
        }
    }

    @Override
    public void stop(Long id) {
        DeDataTask task = requireTask(id);
        JsonNode runtime = readRuntime(task);
        String flinkJobId = runtime.path("flinkJobId").asText(null);
        if (!StringUtils.hasText(flinkJobId)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "任务无运行中的 Flink 作业，无法停止");
        }
        // Flink REST 停止（404 视为已停止）；Gateway 会话尽力清理
        flinkRestClient.stopJob(flinkJobId);
        closeSessionQuietly(runtime.path("gatewaySessionHandle").asText(null));
        // 保留 flinkJobId 供审计，移除会话句柄
        ObjectNode kept = objectMapper.createObjectNode();
        kept.put("flinkJobId", flinkJobId);
        String configJson = mergeRuntime(task.getConfigJson(), kept.toString());
        taskMapper.update(null, new LambdaUpdateWrapper<DeDataTask>()
                .eq(DeDataTask::getId, id)
                .set(DeDataTask::getStatus, "STOPPED")
                .set(DeDataTask::getStoppedTime, OffsetDateTime.now())
                .set(DeDataTask::getConfigJson, configJson));
        log.info("采集任务停止 id={} flinkJobId={}", id, flinkJobId);
    }

    @Override
    public TaskStatusVO status(Long id) {
        DeDataTask task = requireTask(id);
        TaskStatusVO vo = new TaskStatusVO();
        vo.setTaskId(task.getId());
        vo.setName(task.getName());
        vo.setStatus(task.getStatus());
        vo.setStartedTime(task.getStartedTime());
        vo.setStoppedTime(task.getStoppedTime());
        vo.setLastError(task.getLastError());
        String flinkJobId = readRuntime(task).path("flinkJobId").asText(null);
        vo.setFlinkJobId(flinkJobId);
        if (!StringUtils.hasText(flinkJobId)) {
            return vo;
        }
        JsonNode job = flinkRestClient.getJob(flinkJobId);
        if (job == null) {
            // 作业已不存在（集群重启/被清理）：平台状态收敛为 STOPPED
            vo.setFlinkState("NOT_FOUND");
            vo.setStatus("STOPPED");
        } else {
            String state = job.path("state").asText("UNKNOWN");
            vo.setFlinkState(state);
            vo.setStatus(mapFlinkState(state, task.getStatus()));
        }
        if (!vo.getStatus().equals(task.getStatus())) {
            LambdaUpdateWrapper<DeDataTask> wrapper = new LambdaUpdateWrapper<DeDataTask>()
                    .eq(DeDataTask::getId, id)
                    .set(DeDataTask::getStatus, vo.getStatus());
            if ("STOPPED".equals(vo.getStatus())) {
                wrapper.set(DeDataTask::getStoppedTime, OffsetDateTime.now());
            }
            taskMapper.update(null, wrapper);
        }
        return vo;
    }

    @Override
    public TaskLogVO logs(Long id) {
        DeDataTask task = requireTask(id);
        TaskLogVO vo = new TaskLogVO();
        vo.setLastError(task.getLastError());
        String flinkJobId = readRuntime(task).path("flinkJobId").asText(null);
        vo.setFlinkJobId(flinkJobId);
        if (!StringUtils.hasText(flinkJobId)) {
            return vo;
        }
        JsonNode exceptions = flinkRestClient.getExceptions(flinkJobId);
        if (exceptions == null) {
            return vo;
        }
        String root = exceptions.path("root-exception").asText(null);
        vo.setRootException(root);
        vo.setTruncated(exceptions.path("truncated").asBoolean(false));
        vo.setTimestamp(exceptions.path("timestamp").asLong(0));
        List<TaskLogVO.ExceptionEntry> history = new ArrayList<>();
        for (JsonNode entry : exceptions.path("exceptionHistory").path("entries")) {
            TaskLogVO.ExceptionEntry item = new TaskLogVO.ExceptionEntry();
            item.setExceptionName(entry.path("exceptionName").asText(null));
            item.setTimestamp(entry.path("timestamp").asLong(0));
            item.setStacktrace(brief(entry.path("stacktrace").asText(null)));
            history.add(item);
        }
        vo.setExceptionHistory(history);
        // 根异常回填平台 lastError，便于列表页直接展示
        if (StringUtils.hasText(root) && !root.equals(task.getLastError())) {
            taskMapper.update(null, new LambdaUpdateWrapper<DeDataTask>()
                    .eq(DeDataTask::getId, id)
                    .set(DeDataTask::getLastError, brief(root)));
            vo.setLastError(brief(root));
        }
        return vo;
    }

    // ---------- 内部工具 ----------

    /** 轮询 SET/CREATE 操作至 FINISHED；ERROR/CANCELED/CLOSED 抛业务异常 */
    private void awaitFinished(String sessionHandle, String operationHandle) {
        for (int i = 0; i < DDL_POLL_MAX; i++) {
            String status = gatewayClient.operationStatus(sessionHandle, operationHandle);
            if ("FINISHED".equals(status)) {
                return;
            }
            if ("ERROR".equals(status) || "CANCELED".equals(status) || "CLOSED".equals(status)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "CDC SQL 执行失败，Gateway 操作状态: " + status);
            }
            sleep(200);
        }
        throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Gateway 操作超时（SET/CREATE 未在 12s 内完成）");
    }

    /** 轮询 INSERT 操作：RUNNING/FINISHED 后拉取结果提取 Flink JobID */
    private String awaitInsertJobId(String sessionHandle, String operationHandle) {
        for (int i = 0; i < INSERT_POLL_MAX; i++) {
            String status = gatewayClient.operationStatus(sessionHandle, operationHandle);
            if ("ERROR".equals(status) || "CANCELED".equals(status) || "CLOSED".equals(status)) {
                throw new BizException(ErrorCode.BAD_REQUEST, "CDC INSERT 提交失败，Gateway 操作状态: " + status);
            }
            if ("RUNNING".equals(status) || "FINISHED".equals(status)) {
                JsonNode result = gatewayClient.fetchResult(sessionHandle, operationHandle);
                // 优先 jobID 字段，其次结果集首行首列（Flink 1.18 PAYLOAD 格式）
                String jobId = result.path("jobID").asText(null);
                if (!StringUtils.hasText(jobId)) {
                    jobId = result.path("data").path(0).path("row").path(0).asText(null);
                }
                if (StringUtils.hasText(jobId)) {
                    return jobId;
                }
            }
            sleep(500);
        }
        throw new BizException(ErrorCode.SERVICE_UNAVAILABLE, "Gateway INSERT 提交超时（60s 内未取得 JobID）");
    }

    private void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BizException(ErrorCode.INTERNAL_ERROR, "等待 Gateway 操作被中断");
        }
    }

    /** Flink 原始状态 → 平台状态（DRAFT/RUNNING/STOPPED/FAILED） */
    private String mapFlinkState(String state, String current) {
        return switch (state) {
            case "RUNNING", "RESTARTING", "CREATED", "INITIALIZING", "RECONCILING" -> "RUNNING";
            case "FINISHED", "CANCELED", "SUSPENDED" -> "STOPPED";
            case "FAILED" -> "FAILED";
            default -> current;
        };
    }

    private DeDataTask requireTask(Long id) {
        DeDataTask task = taskMapper.selectById(id);
        if (task == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "采集任务不存在: " + id);
        }
        return task;
    }

    private DatasourceRef requireDatasource(Long datasourceId) {
        DatasourceRef ds = datasourceId == null ? null : datasourceRefMapper.selectById(datasourceId);
        if (ds == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "数据源不存在: " + datasourceId);
        }
        return ds;
    }

    private void checkNameUnique(String name, Long excludeId) {
        Long count = taskMapper.selectCount(new LambdaQueryWrapper<DeDataTask>()
                .eq(DeDataTask::getName, name)
                .ne(excludeId != null, DeDataTask::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "任务名称已存在: " + name);
        }
    }

    private void applyRequest(DeDataTask task, TaskRequest request) {
        task.setName(request.getName());
        task.setDatasourceId(request.getDatasourceId());
        task.setTaskType(request.getTaskType());
        task.setSourceDatabase(request.getSourceDatabase());
        task.setSourceTable(request.getSourceTable());
        task.setTargetTopic(request.getTargetTopic());
        task.setParallelism(request.getParallelism());
        task.setCheckpointIntervalMs(request.getCheckpointIntervalMs());
        task.setStartupMode(request.getStartupMode());
        task.setConfigJson(request.getConfigJson());
    }

    private TaskVO toVo(DeDataTask task) {
        TaskVO vo = new TaskVO();
        vo.setId(task.getId());
        vo.setName(task.getName());
        vo.setDatasourceId(task.getDatasourceId());
        vo.setTaskType(task.getTaskType());
        vo.setSourceDatabase(task.getSourceDatabase());
        vo.setSourceTable(task.getSourceTable());
        vo.setTargetTopic(task.getTargetTopic());
        vo.setParallelism(task.getParallelism());
        vo.setCheckpointIntervalMs(task.getCheckpointIntervalMs());
        vo.setStartupMode(task.getStartupMode());
        vo.setStatus(task.getStatus());
        vo.setFlinkJobId(readRuntime(task).path("flinkJobId").asText(null));
        vo.setLastError(task.getLastError());
        vo.setStartedTime(task.getStartedTime());
        vo.setStoppedTime(task.getStoppedTime());
        vo.setCreateTime(task.getCreateTime());
        vo.setUpdateTime(task.getUpdateTime());
        return vo;
    }

    /** 读取 config_json.runtime 节点（无则空对象） */
    private JsonNode readRuntime(DeDataTask task) {
        if (StringUtils.hasText(task.getConfigJson())) {
            try {
                return objectMapper.readTree(task.getConfigJson()).path("runtime");
            } catch (Exception e) {
                log.warn("任务 config_json 解析失败 taskId={}: {}", task.getId(), e.getMessage());
            }
        }
        return objectMapper.createObjectNode();
    }

    private String runtimeJson(DeDataTask task) {
        JsonNode runtime = readRuntime(task);
        return runtime.isMissingNode() || runtime.isEmpty() ? null : runtime.toString();
    }

    private String runtimeNode(String sessionHandle, String insertOperation, String flinkJobId) {
        ObjectNode runtime = objectMapper.createObjectNode();
        runtime.put("gatewaySessionHandle", sessionHandle);
        runtime.put("insertOperationHandle", insertOperation);
        runtime.put("flinkJobId", flinkJobId);
        return runtime.toString();
    }

    /** 将 runtime JSON 合并进 config_json（保留用户扩展配置如 serverId） */
    private String mergeRuntime(String configJson, String runtimeJson) {
        ObjectNode root;
        try {
            root = StringUtils.hasText(configJson)
                    ? (ObjectNode) objectMapper.readTree(configJson)
                    : objectMapper.createObjectNode();
        } catch (Exception e) {
            root = objectMapper.createObjectNode();
        }
        if (StringUtils.hasText(runtimeJson)) {
            try {
                root.set("runtime", objectMapper.readTree(runtimeJson));
            } catch (Exception e) {
                log.warn("runtime 节点解析失败: {}", e.getMessage());
            }
        }
        return root.toString();
    }

    private void closeSessionQuietly(String sessionHandle) {
        if (!StringUtils.hasText(sessionHandle)) {
            return;
        }
        try {
            gatewayClient.closeSession(sessionHandle);
        } catch (Exception e) {
            log.warn("关闭 Gateway 会话失败（忽略）: {}", e.getMessage());
        }
    }

    private String brief(String text) {
        if (text == null) {
            return null;
        }
        return text.length() > ERROR_MAX_LENGTH ? text.substring(0, ERROR_MAX_LENGTH) : text;
    }
}
