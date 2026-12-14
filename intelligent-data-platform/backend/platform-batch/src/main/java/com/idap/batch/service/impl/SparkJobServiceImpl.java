package com.idap.batch.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.batch.client.SparkRestClient;
import com.idap.batch.dto.JobActionResultVO;
import com.idap.batch.dto.JobLogVO;
import com.idap.batch.dto.JobStatusVO;
import com.idap.batch.dto.SparkJobQuery;
import com.idap.batch.dto.SparkJobRequest;
import com.idap.batch.dto.SparkJobVO;
import com.idap.batch.entity.DeSparkJob;
import com.idap.batch.mapper.DeSparkJobMapper;
import com.idap.batch.service.SparkJobService;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Spark 批作业服务实现（契约 §8/§9）。
 *
 * <p>submit：POST /v1/submissions/create，mainClass/appArgs 来自作业配置，
 * jar 路径 file: 前缀（共享卷 spark-jobs）；SQL 作业写入共享卷
 * {SPARK_SQL_CUSTOM_DIR}/{id}.sql 后交给 com.idap.spark.SparkSqlRunnerJob 执行。
 * status 经 /v1/submissions/status/{id} 映射 driverState 回写；logs 由 REST 状态
 * 与平台 lastError 组装（Standalone REST 无日志端点，见 README 说明）。</p>
 */
@Slf4j
@Service
public class SparkJobServiceImpl implements SparkJobService {

    /** SparkSqlRunnerJob 主类（data-engineering/batch/spark 约定） */
    private static final String SQL_RUNNER_MAIN_CLASS = "com.idap.spark.SparkSqlRunnerJob";

    private final DeSparkJobMapper jobMapper;

    private final SparkRestClient sparkRestClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    /** Spark 主地址（sparkProperties spark.master） */
    private final String sparkMaster;

    /** Spark 版本（clientSparkVersion） */
    private final String sparkVersion;

    /** SQL 作业共享卷目录（与 worker 可见路径一致） */
    private final String sqlCustomDir;

    public SparkJobServiceImpl(DeSparkJobMapper jobMapper,
                               SparkRestClient sparkRestClient,
                               @Value("${SPARK_MASTER_URL:spark://spark-master:7077}") String sparkMaster,
                               @Value("${SPARK_VERSION:3.5.1}") String sparkVersion,
                               @Value("${SPARK_SQL_CUSTOM_DIR:/opt/spark-jobs/sql/custom}") String sqlCustomDir) {
        this.jobMapper = jobMapper;
        this.sparkRestClient = sparkRestClient;
        this.sparkMaster = sparkMaster;
        this.sparkVersion = sparkVersion;
        this.sqlCustomDir = sqlCustomDir;
    }

    @Override
    public PageResult<SparkJobVO> page(SparkJobQuery query) {
        LambdaQueryWrapper<DeSparkJob> wrapper = new LambdaQueryWrapper<DeSparkJob>()
                .like(StringUtils.hasText(query.getName()), DeSparkJob::getName, query.getName())
                .eq(StringUtils.hasText(query.getStatus()), DeSparkJob::getStatus, query.getStatus())
                .eq(StringUtils.hasText(query.getJobType()), DeSparkJob::getJobType, query.getJobType())
                .orderByDesc(DeSparkJob::getCreateTime);
        Page<DeSparkJob> page = jobMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream().map(this::toVo).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public SparkJobVO getById(Long id) {
        return toVo(requireJob(id));
    }

    @Override
    public SparkJobVO create(SparkJobRequest request) {
        checkNameUnique(request.getName(), null);
        DeSparkJob job = new DeSparkJob();
        applyRequest(job, request);
        job.setStatus("CREATED");
        jobMapper.insert(job);
        log.info("创建 Spark 作业 name={} id={}", job.getName(), job.getId());
        return toVo(job);
    }

    @Override
    public SparkJobVO update(Long id, SparkJobRequest request) {
        DeSparkJob job = requireJob(id);
        if ("SUBMITTED".equals(job.getStatus()) || "RUNNING".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已提交/运行中的作业不可编辑，请先停止");
        }
        checkNameUnique(request.getName(), id);
        applyRequest(job, request);
        jobMapper.updateById(job);
        return toVo(job);
    }

    @Override
    public void delete(Long id) {
        DeSparkJob job = requireJob(id);
        if ("SUBMITTED".equals(job.getStatus()) || "RUNNING".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已提交/运行中的作业不可删除，请先停止");
        }
        jobMapper.deleteById(id);
    }

    @Override
    public JobActionResultVO submit(Long id) {
        DeSparkJob job = requireJob(id);
        if ("SUBMITTED".equals(job.getStatus()) || "RUNNING".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业已提交，请勿重复提交");
        }
        Map<String, Object> payload = buildSubmissionPayload(job);
        JsonNode response = sparkRestClient.createSubmission(payload);
        if (!response.path("success").asBoolean(false)) {
            String message = response.path("message").asText("Spark 提交被拒绝");
            jobMapper.update(null, new LambdaUpdateWrapper<DeSparkJob>()
                    .eq(DeSparkJob::getId, id)
                    .set(DeSparkJob::getLastError, message));
            throw new BizException(ErrorCode.BAD_REQUEST, "Spark 提交失败: " + message);
        }
        String submissionId = response.path("submissionId").asText(null);
        jobMapper.update(null, new LambdaUpdateWrapper<DeSparkJob>()
                .eq(DeSparkJob::getId, id)
                .set(DeSparkJob::getSparkSubmissionId, submissionId)
                .set(DeSparkJob::getStatus, "SUBMITTED")
                .set(DeSparkJob::getSubmitTime, OffsetDateTime.now())
                .set(DeSparkJob::getEndTime, null)
                .set(DeSparkJob::getLastError, null));
        log.info("Spark 作业提交成功 id={} submissionId={}", id, submissionId);
        return new JobActionResultVO("SUBMITTED", submissionId, "作业已提交至 Spark 集群");
    }

    @Override
    public JobActionResultVO stop(Long id) {
        DeSparkJob job = requireJob(id);
        if (!StringUtils.hasText(job.getSparkSubmissionId())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业未提交，无 submissionId 可停止");
        }
        sparkRestClient.kill(job.getSparkSubmissionId());
        jobMapper.update(null, new LambdaUpdateWrapper<DeSparkJob>()
                .eq(DeSparkJob::getId, id)
                .set(DeSparkJob::getStatus, "STOPPED")
                .set(DeSparkJob::getEndTime, OffsetDateTime.now()));
        log.info("Spark 作业停止 id={} submissionId={}", id, job.getSparkSubmissionId());
        return new JobActionResultVO("STOPPED", job.getSparkSubmissionId(), "作业已终止");
    }

    @Override
    public JobStatusVO status(Long id) {
        DeSparkJob job = requireJob(id);
        JobStatusVO vo = new JobStatusVO();
        vo.setStatus(job.getStatus());
        vo.setSparkSubmissionId(job.getSparkSubmissionId());
        vo.setLastError(job.getLastError());
        if (!StringUtils.hasText(job.getSparkSubmissionId())) {
            vo.setMessage("作业尚未提交");
            return vo;
        }
        JsonNode node = sparkRestClient.getStatus(job.getSparkSubmissionId());
        if (node == null) {
            vo.setDriverState("NOT_FOUND");
            vo.setStatus("STOPPED");
            vo.setMessage("Spark Master 已无该提交记录");
        } else {
            String driverState = node.path("driverState").asText("UNKNOWN");
            vo.setDriverState(driverState);
            vo.setWebUi(node.path("webUI").asText(null));
            vo.setWorkerHost(node.path("workerHost").asText(null));
            vo.setStatus(mapDriverState(driverState, job.getStatus()));
            vo.setMessage("Spark driverState: " + driverState);
            String message = node.path("message").asText(null);
            if (StringUtils.hasText(message) && !"UNKNOWN".equals(driverState)) {
                vo.setLastError(message);
            }
        }
        if (!vo.getStatus().equals(job.getStatus())) {
            LambdaUpdateWrapper<DeSparkJob> wrapper = new LambdaUpdateWrapper<DeSparkJob>()
                    .eq(DeSparkJob::getId, id)
                    .set(DeSparkJob::getStatus, vo.getStatus())
                    .set(DeSparkJob::getLastError, vo.getLastError());
            if ("FINISHED".equals(vo.getStatus()) || "STOPPED".equals(vo.getStatus())
                    || "FAILED".equals(vo.getStatus())) {
                wrapper.set(DeSparkJob::getEndTime, OffsetDateTime.now());
            }
            jobMapper.update(null, wrapper);
        }
        return vo;
    }

    @Override
    public List<JobLogVO> logs(Long id) {
        DeSparkJob job = requireJob(id);
        List<JobLogVO> logs = new ArrayList<>();
        if (!StringUtils.hasText(job.getSparkSubmissionId())) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "作业尚未提交，无运行日志"));
            return logs;
        }
        JsonNode node = sparkRestClient.getStatus(job.getSparkSubmissionId());
        if (node == null) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "Spark Master 已无该提交记录"));
            return logs;
        }
        String driverState = node.path("driverState").asText("UNKNOWN");
        logs.add(new JobLogVO(System.currentTimeMillis(), "INFO",
                "submissionId=" + job.getSparkSubmissionId() + " driverState=" + driverState));
        String workerHost = node.path("workerHost").asText(null);
        String webUi = node.path("webUI").asText(null);
        if (StringUtils.hasText(workerHost)) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "workerHost=" + workerHost));
        }
        if (StringUtils.hasText(webUi)) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "Driver Web UI: " + webUi));
        }
        String message = node.path("message").asText(null);
        if (StringUtils.hasText(message)) {
            logs.add(new JobLogVO(System.currentTimeMillis(),
                    "ERROR".equals(driverState) ? "ERROR" : "INFO", message));
        }
        if (StringUtils.hasText(job.getLastError())) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "ERROR", job.getLastError()));
        }
        return logs;
    }

    // ---------- 内部工具 ----------

    /** 组装 /v1/submissions/create 请求体（契约 §8 mainClass/appArgs 来自作业配置） */
    Map<String, Object> buildSubmissionPayload(DeSparkJob job) {
        boolean sqlJob = "SQL".equalsIgnoreCase(job.getJobType());
        String mainClass;
        List<String> appArgs = parseAppArgs(job.getAppArgs());
        String jarPath = job.getJarPath();
        if (sqlJob) {
            if (!StringUtils.hasText(job.getSparkSql())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "SQL 作业缺少 sparkSql");
            }
            mainClass = SQL_RUNNER_MAIN_CLASS;
            // SQL 写入共享卷（worker 可见路径），--sql-file 指向该文件
            Path sqlFile = Path.of(sqlCustomDir, job.getId() + ".sql");
            try {
                Files.createDirectories(sqlFile.getParent());
                Files.writeString(sqlFile, job.getSparkSql(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                        "SQL 文件写入共享卷失败（" + sqlFile + "）: " + e.getMessage(), e);
            }
            appArgs.add(0, sqlFile.toString());
            appArgs.add(0, "--sql-file");
            // SQL 作业 jar 固定为 idap-spark-jobs fat-jar
            if (!StringUtils.hasText(jarPath)) {
                jarPath = "/opt/spark-jobs/idap-spark-jobs-1.0.0.jar";
            }
        } else {
            if (!StringUtils.hasText(jarPath) || !StringUtils.hasText(job.getMainClass())) {
                throw new BizException(ErrorCode.BAD_REQUEST, "JAR 作业缺少 jarPath/mainClass");
            }
            if (!Files.isRegularFile(Path.of(jarPath))) {
                throw new BizException(ErrorCode.BAD_REQUEST, "共享卷中不存在作业 jar: " + jarPath);
            }
            mainClass = job.getMainClass();
        }
        Map<String, String> sparkProperties = new LinkedHashMap<>();
        sparkProperties.put("spark.master", sparkMaster);
        sparkProperties.put("spark.submit.deployMode", "cluster");
        sparkProperties.put("spark.app.name", "IDAP-" + job.getName());
        sparkProperties.put("spark.driver.memory",
                StringUtils.hasText(job.getDriverMemory()) ? job.getDriverMemory() : "1g");
        sparkProperties.put("spark.executor.memory",
                StringUtils.hasText(job.getExecutorMemory()) ? job.getExecutorMemory() : "1g");
        if (job.getExecutorCores() != null) {
            sparkProperties.put("spark.executor.cores", String.valueOf(job.getExecutorCores()));
        }
        if (job.getNumExecutors() != null) {
            sparkProperties.put("spark.executor.instances", String.valueOf(job.getNumExecutors()));
        }
        // config_json 扩展属性合并（如 spark.sql.shuffle.partitions）
        if (StringUtils.hasText(job.getConfigJson())) {
            try {
                JsonNode config = objectMapper.readTree(job.getConfigJson());
                config.fields().forEachRemaining(entry -> {
                    if (entry.getValue().isValueNode()) {
                        sparkProperties.put(entry.getKey(), entry.getValue().asText());
                    }
                });
            } catch (Exception e) {
                log.warn("config_json 解析失败 jobId={}: {}", job.getId(), e.getMessage());
            }
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("action", "CreateSubmissionRequest");
        // Standalone REST appResource 须 file: 前缀
        payload.put("appResource", jarPath.startsWith("file:") ? jarPath : "file:" + jarPath);
        payload.put("clientSparkVersion", sparkVersion);
        payload.put("mainClass", mainClass);
        payload.put("appArgs", appArgs);
        payload.put("sparkProperties", sparkProperties);
        return payload;
    }

    /** appArgs 解析：JSON 数组优先，否则按空白分隔 */
    private List<String> parseAppArgs(String appArgs) {
        if (!StringUtils.hasText(appArgs)) {
            return new ArrayList<>();
        }
        String trimmed = appArgs.trim();
        if (trimmed.startsWith("[")) {
            try {
                List<String> list = objectMapper.readValue(trimmed,
                        objectMapper.getTypeFactory().constructCollectionType(List.class, String.class));
                return new ArrayList<>(list);
            } catch (Exception e) {
                log.warn("appArgs JSON 数组解析失败，回退空白分隔: {}", e.getMessage());
            }
        }
        return new ArrayList<>(Arrays.asList(trimmed.split("\\s+")));
    }

    /** driverState → 平台状态 */
    private String mapDriverState(String driverState, String current) {
        return switch (driverState.toUpperCase(Locale.ROOT)) {
            case "SUBMITTED" -> "SUBMITTED";
            case "RUNNING" -> "RUNNING";
            case "FINISHED" -> "FINISHED";
            case "FAILED", "ERROR" -> "FAILED";
            case "KILLED" -> "STOPPED";
            default -> current;
        };
    }

    private DeSparkJob requireJob(Long id) {
        DeSparkJob job = jobMapper.selectById(id);
        if (job == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "Spark 作业不存在: " + id);
        }
        return job;
    }

    private void checkNameUnique(String name, Long excludeId) {
        Long count = jobMapper.selectCount(new LambdaQueryWrapper<DeSparkJob>()
                .eq(DeSparkJob::getName, name)
                .ne(excludeId != null, DeSparkJob::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业名称已存在: " + name);
        }
    }

    private void applyRequest(DeSparkJob job, SparkJobRequest request) {
        job.setName(request.getName());
        job.setJobType(request.getJobType());
        job.setJarPath(request.getJarPath());
        job.setMainClass(request.getMainClass());
        job.setSparkSql(request.getSparkSql());
        job.setAppArgs(request.getAppArgs());
        job.setDriverMemory(request.getDriverMemory());
        job.setExecutorMemory(request.getExecutorMemory());
        job.setExecutorCores(request.getExecutorCores());
        job.setNumExecutors(request.getNumExecutors());
        job.setConfigJson(mergeDescription(request.getConfigJson(), request.getDescription()));
    }

    /** description 合并进 config_json（表无独立列） */
    private String mergeDescription(String configJson, String description) {
        com.fasterxml.jackson.databind.node.ObjectNode root;
        try {
            root = StringUtils.hasText(configJson)
                    ? (com.fasterxml.jackson.databind.node.ObjectNode) objectMapper.readTree(configJson)
                    : objectMapper.createObjectNode();
        } catch (Exception e) {
            root = objectMapper.createObjectNode();
        }
        if (StringUtils.hasText(description)) {
            root.put("description", description);
        } else {
            root.remove("description");
        }
        return root.isEmpty() ? null : root.toString();
    }

    private SparkJobVO toVo(DeSparkJob job) {
        SparkJobVO vo = new SparkJobVO();
        vo.setId(job.getId());
        vo.setName(job.getName());
        vo.setJobType(job.getJobType());
        vo.setJarPath(job.getJarPath());
        vo.setMainClass(job.getMainClass());
        vo.setSparkSql(job.getSparkSql());
        vo.setAppArgs(job.getAppArgs());
        vo.setDriverMemory(job.getDriverMemory());
        vo.setExecutorMemory(job.getExecutorMemory());
        vo.setExecutorCores(job.getExecutorCores());
        vo.setNumExecutors(job.getNumExecutors());
        vo.setSparkSubmissionId(job.getSparkSubmissionId());
        vo.setConfigJson(job.getConfigJson());
        vo.setStatus(job.getStatus());
        vo.setSubmitTime(job.getSubmitTime());
        vo.setEndTime(job.getEndTime());
        vo.setLastError(job.getLastError());
        vo.setCreateTime(job.getCreateTime());
        vo.setUpdateTime(job.getUpdateTime());
        if (StringUtils.hasText(job.getConfigJson())) {
            try {
                vo.setDescription(objectMapper.readTree(job.getConfigJson())
                        .path("description").asText(null));
            } catch (Exception e) {
                log.debug("config_json description 提取失败 jobId={}", job.getId());
            }
        }
        return vo;
    }
}
