package com.idap.streaming.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.streaming.client.FlinkRestClient;
import com.idap.streaming.dto.FlinkClusterOverviewVO;
import com.idap.streaming.dto.FlinkJobQuery;
import com.idap.streaming.dto.FlinkJobRequest;
import com.idap.streaming.dto.FlinkJobVO;
import com.idap.streaming.dto.JobActionResultVO;
import com.idap.streaming.dto.JobLogVO;
import com.idap.streaming.dto.JobStatusVO;
import com.idap.streaming.entity.DeFlinkJob;
import com.idap.streaming.mapper.DeFlinkJobMapper;
import com.idap.streaming.service.FlinkJobService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Flink 作业服务实现（契约 §8/§9）。
 *
 * <p>submit：校验 jar（共享卷 flink-jobs 路径存在）→ GET /jars 按文件名匹配已上传 jar →
 * 未上传则 POST /jars/upload → POST /jars/{id}/run（entryClass + programArgsList +
 * parallelism + savepointPath）；job_config JSON 展开为 --key value 程序参数，
 * checkpoint 间隔追加 --checkpoint.interval.ms。</p>
 *
 * <p>stop/status/logs 经 Flink REST；外部不可达统一 50300。
 * overview 返回 connected:false 而非抛错（Dashboard 语义）。</p>
 */
@Slf4j
@Service
public class FlinkJobServiceImpl implements FlinkJobService {

    /** lastError 落库最大长度 */
    private static final int ERROR_MAX_LENGTH = 4000;

    private final DeFlinkJobMapper jobMapper;

    private final FlinkRestClient flinkRestClient;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public FlinkJobServiceImpl(DeFlinkJobMapper jobMapper, FlinkRestClient flinkRestClient) {
        this.jobMapper = jobMapper;
        this.flinkRestClient = flinkRestClient;
    }

    @Override
    public PageResult<FlinkJobVO> page(FlinkJobQuery query) {
        LambdaQueryWrapper<DeFlinkJob> wrapper = new LambdaQueryWrapper<DeFlinkJob>()
                .like(StringUtils.hasText(query.getName()), DeFlinkJob::getName, query.getName())
                .eq(StringUtils.hasText(query.getStatus()), DeFlinkJob::getStatus, query.getStatus())
                .eq(StringUtils.hasText(query.getJobType()), DeFlinkJob::getJobType, query.getJobType())
                .orderByDesc(DeFlinkJob::getCreateTime);
        Page<DeFlinkJob> page = jobMapper.selectPage(query.toPage(), wrapper);
        List<FlinkJobVO> records = page.getRecords().stream().map(this::toVo).toList();
        return new PageResult<>(records, page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public FlinkJobVO getById(Long id) {
        return toVo(requireJob(id));
    }

    @Override
    public FlinkJobVO create(FlinkJobRequest request) {
        checkNameUnique(request.getName(), null);
        DeFlinkJob job = new DeFlinkJob();
        applyRequest(job, request);
        job.setStatus("CREATED");
        jobMapper.insert(job);
        log.info("创建 Flink 作业 name={} entryClass={} id={}", job.getName(), job.getEntryClass(), job.getId());
        return toVo(job);
    }

    @Override
    public FlinkJobVO update(Long id, FlinkJobRequest request) {
        DeFlinkJob job = requireJob(id);
        if ("RUNNING".equals(job.getStatus()) || "SUBMITTED".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已提交/运行中的作业不可编辑，请先停止");
        }
        checkNameUnique(request.getName(), id);
        applyRequest(job, request);
        jobMapper.updateById(job);
        log.info("更新 Flink 作业 id={}", id);
        return toVo(job);
    }

    @Override
    public void delete(Long id) {
        DeFlinkJob job = requireJob(id);
        if ("RUNNING".equals(job.getStatus()) || "SUBMITTED".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "已提交/运行中的作业不可删除，请先停止");
        }
        jobMapper.deleteById(id);
        log.info("删除 Flink 作业 id={}", id);
    }

    @Override
    public JobActionResultVO submit(Long id) {
        DeFlinkJob job = requireJob(id);
        if ("SUBMITTED".equals(job.getStatus()) || "RUNNING".equals(job.getStatus())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业已提交，请勿重复提交");
        }
        if (!"JAR".equalsIgnoreCase(job.getJobType())) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "仅 JAR 类型作业支持 REST 提交（SQL/CDC 作业经 ingestion Gateway 执行）");
        }
        if (!StringUtils.hasText(job.getJarPath()) || !StringUtils.hasText(job.getEntryClass())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "jarPath 与 entryClass 不能为空");
        }
        // 1. 共享卷 jar 必须存在（backend 与 jobmanager 共享 flink-jobs 卷）
        Path jar = Path.of(job.getJarPath());
        if (!Files.isRegularFile(jar)) {
            throw new BizException(ErrorCode.BAD_REQUEST, "共享卷中不存在作业 jar: " + job.getJarPath());
        }
        // 2. GET /jars 按文件名匹配已上传 jar，未命中则 POST /jars/upload
        String jarId = findUploadedJarId(jar.getFileName().toString());
        if (jarId == null) {
            jarId = flinkRestClient.uploadJar(jar);
            log.info("Flink jar 已上传 id={} jarId={}", id, jarId);
        }
        // 3. POST /jars/{id}/run：entryClass + programArgsList + parallelism
        Map<String, Object> runRequest = new LinkedHashMap<>();
        runRequest.put("entryClass", job.getEntryClass());
        runRequest.put("programArgsList", buildProgramArgs(job));
        runRequest.put("parallelism", job.getParallelism() == null ? 1 : job.getParallelism());
        if (StringUtils.hasText(job.getSavepointPath())) {
            runRequest.put("savepointPath", job.getSavepointPath());
            runRequest.put("allowNonRestoredState", true);
        }
        String flinkJobId = flinkRestClient.runJar(jarId, runRequest);
        // 4. 回填运行时 JobID 与状态
        jobMapper.update(null, new LambdaUpdateWrapper<DeFlinkJob>()
                .eq(DeFlinkJob::getId, id)
                .set(DeFlinkJob::getFlinkJobId, flinkJobId)
                .set(DeFlinkJob::getStatus, "SUBMITTED")
                .set(DeFlinkJob::getSubmitTime, OffsetDateTime.now())
                .set(DeFlinkJob::getEndTime, null)
                .set(DeFlinkJob::getLastError, null));
        log.info("Flink 作业提交成功 id={} flinkJobId={}", id, flinkJobId);
        return new JobActionResultVO("SUBMITTED", flinkJobId, "作业已提交至 Flink 集群");
    }

    @Override
    public JobActionResultVO stop(Long id) {
        DeFlinkJob job = requireJob(id);
        if (!StringUtils.hasText(job.getFlinkJobId())) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业未提交，无 Flink JobID 可停止");
        }
        // REST 404 视为已停止（作业已被集群清理）
        flinkRestClient.stopJob(job.getFlinkJobId());
        jobMapper.update(null, new LambdaUpdateWrapper<DeFlinkJob>()
                .eq(DeFlinkJob::getId, id)
                .set(DeFlinkJob::getStatus, "STOPPED")
                .set(DeFlinkJob::getEndTime, OffsetDateTime.now()));
        log.info("Flink 作业停止 id={} flinkJobId={}", id, job.getFlinkJobId());
        return new JobActionResultVO("STOPPED", job.getFlinkJobId(), "作业已停止");
    }

    @Override
    public JobStatusVO status(Long id) {
        DeFlinkJob job = requireJob(id);
        JobStatusVO vo = new JobStatusVO();
        vo.setStatus(job.getStatus());
        vo.setFlinkJobId(job.getFlinkJobId());
        vo.setLastError(job.getLastError());
        if (!StringUtils.hasText(job.getFlinkJobId())) {
            vo.setMessage("作业尚未提交");
            return vo;
        }
        JsonNode detail = flinkRestClient.getJob(job.getFlinkJobId());
        if (detail == null) {
            // 集群已无该作业（重启/清理）：平台状态收敛为 STOPPED
            vo.setFlinkState("NOT_FOUND");
            vo.setStatus("STOPPED");
            vo.setMessage("Flink 集群中已无该作业记录");
        } else {
            String state = detail.path("state").asText("UNKNOWN");
            vo.setFlinkState(state);
            vo.setStatus(mapFlinkState(state, job.getStatus()));
            vo.setMessage("Flink 原始状态: " + state);
        }
        if (!vo.getStatus().equals(job.getStatus())) {
            LambdaUpdateWrapper<DeFlinkJob> wrapper = new LambdaUpdateWrapper<DeFlinkJob>()
                    .eq(DeFlinkJob::getId, id)
                    .set(DeFlinkJob::getStatus, vo.getStatus());
            if ("FINISHED".equals(vo.getStatus()) || "STOPPED".equals(vo.getStatus())
                    || "FAILED".equals(vo.getStatus())) {
                wrapper.set(DeFlinkJob::getEndTime, OffsetDateTime.now());
            }
            jobMapper.update(null, wrapper);
        }
        return vo;
    }

    @Override
    public List<JobLogVO> logs(Long id) {
        DeFlinkJob job = requireJob(id);
        List<JobLogVO> logs = new ArrayList<>();
        if (!StringUtils.hasText(job.getFlinkJobId())) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "作业尚未提交，无运行日志"));
            return logs;
        }
        JsonNode exceptions = flinkRestClient.getExceptions(job.getFlinkJobId());
        if (exceptions == null) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "Flink 集群中已无该作业记录"));
            return logs;
        }
        String root = exceptions.path("root-exception").asText(null);
        long timestamp = exceptions.path("timestamp").asLong(0);
        if (StringUtils.hasText(root)) {
            logs.add(new JobLogVO(timestamp, "ERROR", brief(root)));
            // 根异常回填平台 lastError，便于列表页直接展示
            jobMapper.update(null, new LambdaUpdateWrapper<DeFlinkJob>()
                    .eq(DeFlinkJob::getId, id)
                    .set(DeFlinkJob::getLastError, brief(root)));
        }
        for (JsonNode entry : exceptions.path("exceptionHistory").path("entries")) {
            String name = entry.path("exceptionName").asText(null);
            String stacktrace = entry.path("stacktrace").asText(null);
            if (StringUtils.hasText(name) || StringUtils.hasText(stacktrace)) {
                logs.add(new JobLogVO(entry.path("timestamp").asLong(0), "ERROR",
                        brief(name == null ? stacktrace : name + "\n" + stacktrace)));
            }
        }
        if (logs.isEmpty()) {
            logs.add(new JobLogVO(System.currentTimeMillis(), "INFO", "作业无异常记录"));
        }
        return logs;
    }

    @Override
    public FlinkClusterOverviewVO clusterOverview() {
        FlinkClusterOverviewVO vo = new FlinkClusterOverviewVO();
        try {
            JsonNode node = flinkRestClient.getClusterOverview();
            vo.setConnected(true);
            vo.setTaskManagers(node.path("taskmanagers").asInt(0));
            vo.setSlotsTotal(node.path("slots-total").asInt(0));
            vo.setSlotsAvailable(node.path("slots-free").asInt(0));
            vo.setJobsRunning(node.path("jobs-running").asInt(0));
            vo.setJobsFinished(node.path("jobs-finished").asInt(0));
            vo.setJobsFailed(node.path("jobs-failed").asInt(0));
            vo.setFlinkVersion(node.path("flink-version").asText(null));
        } catch (BizException e) {
            // Dashboard 语义：不可达返回 connected:false，不抛错
            vo.setConnected(false);
            vo.setMessage(e.getMessage());
        }
        return vo;
    }

    // ---------- 内部工具 ----------

    /** GET /jars 按文件名匹配已上传 jar，返回 jar id（未命中 null） */
    private String findUploadedJarId(String fileName) {
        JsonNode jars = flinkRestClient.listJars();
        if (jars == null) {
            return null;
        }
        for (JsonNode file : jars.path("files")) {
            if (fileName.equals(file.path("name").asText(null))) {
                return file.path("id").asText(null);
            }
        }
        return null;
    }

    /**
     * 组装 programArgsList：job_config JSON 键值对展开为 --key value；
     * checkpoint 间隔未被用户参数覆盖时追加 --checkpoint.interval.ms（data-engineering 作业约定）。
     */
    List<String> buildProgramArgs(DeFlinkJob job) {
        List<String> args = new ArrayList<>();
        boolean hasCheckpointArg = false;
        if (StringUtils.hasText(job.getJobConfig())) {
            try {
                JsonNode config = objectMapper.readTree(job.getJobConfig());
                Iterator<Map.Entry<String, JsonNode>> fields = config.fields();
                while (fields.hasNext()) {
                    Map.Entry<String, JsonNode> field = fields.next();
                    String key = field.getKey();
                    // sql/description/runtime 等平台元数据键不作为作业参数下发
                    if ("sql".equals(key) || "description".equals(key) || "runtime".equals(key)) {
                        continue;
                    }
                    args.add("--" + key);
                    args.add(field.getValue().isValueNode()
                            ? field.getValue().asText() : field.getValue().toString());
                    if ("checkpoint.interval.ms".equals(key)) {
                        hasCheckpointArg = true;
                    }
                }
            } catch (Exception e) {
                log.warn("job_config 解析失败 jobId={}: {}", job.getId(), e.getMessage());
            }
        }
        if (!hasCheckpointArg && job.getCheckpointIntervalMs() != null) {
            args.add("--checkpoint.interval.ms");
            args.add(String.valueOf(job.getCheckpointIntervalMs()));
        }
        return args;
    }

    /** Flink 原始状态 → 平台状态（CREATED/SUBMITTED/RUNNING/STOPPED/FAILED/FINISHED） */
    private String mapFlinkState(String state, String current) {
        return switch (state) {
            case "RUNNING", "RESTARTING", "RECONCILING" -> "RUNNING";
            case "CREATED", "INITIALIZING" -> "SUBMITTED";
            case "FINISHED" -> "FINISHED";
            case "CANCELED", "SUSPENDED" -> "STOPPED";
            case "FAILED" -> "FAILED";
            default -> current;
        };
    }

    private DeFlinkJob requireJob(Long id) {
        DeFlinkJob job = jobMapper.selectById(id);
        if (job == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "Flink 作业不存在: " + id);
        }
        return job;
    }

    private void checkNameUnique(String name, Long excludeId) {
        Long count = jobMapper.selectCount(new LambdaQueryWrapper<DeFlinkJob>()
                .eq(DeFlinkJob::getName, name)
                .ne(excludeId != null, DeFlinkJob::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "作业名称已存在: " + name);
        }
    }

    /** 请求 → 实体；SQL/描述合并进 job_config JSON（表无独立列） */
    private void applyRequest(DeFlinkJob job, FlinkJobRequest request) {
        job.setName(request.getName());
        job.setJobType(request.getJobType());
        job.setJarPath(request.getJarPath());
        job.setEntryClass(request.getEntryClass());
        job.setParallelism(request.getParallelism());
        job.setCheckpointIntervalMs(request.getCheckpointIntervalMs());
        job.setSavepointPath(request.getSavepointPath());
        job.setJobConfig(mergeMetaKeys(request.getJobConfig(), request.getSql(), request.getDescription()));
    }

    /** 将 sql/description 合并进 job_config JSON（空值移除对应键） */
    private String mergeMetaKeys(String jobConfig, String sql, String description) {
        ObjectNode root;
        try {
            root = StringUtils.hasText(jobConfig)
                    ? (ObjectNode) objectMapper.readTree(jobConfig)
                    : objectMapper.createObjectNode();
        } catch (Exception e) {
            root = objectMapper.createObjectNode();
        }
        if (StringUtils.hasText(sql)) {
            root.put("sql", sql);
        } else {
            root.remove("sql");
        }
        if (StringUtils.hasText(description)) {
            root.put("description", description);
        } else {
            root.remove("description");
        }
        return root.toString();
    }

    private FlinkJobVO toVo(DeFlinkJob job) {
        FlinkJobVO vo = new FlinkJobVO();
        vo.setId(job.getId());
        vo.setName(job.getName());
        vo.setJobType(job.getJobType());
        vo.setJarPath(job.getJarPath());
        vo.setEntryClass(job.getEntryClass());
        vo.setFlinkJobId(job.getFlinkJobId());
        vo.setParallelism(job.getParallelism());
        vo.setCheckpointIntervalMs(job.getCheckpointIntervalMs());
        vo.setSavepointPath(job.getSavepointPath());
        vo.setJobConfig(job.getJobConfig());
        vo.setStatus(job.getStatus());
        vo.setSubmitTime(job.getSubmitTime());
        vo.setEndTime(job.getEndTime());
        vo.setLastError(job.getLastError());
        vo.setCreateTime(job.getCreateTime());
        vo.setUpdateTime(job.getUpdateTime());
        if (StringUtils.hasText(job.getJobConfig())) {
            try {
                JsonNode config = objectMapper.readTree(job.getJobConfig());
                vo.setSql(config.path("sql").asText(null));
                vo.setDescription(config.path("description").asText(null));
            } catch (Exception e) {
                log.warn("job_config 解析失败（VO 提取）jobId={}: {}", job.getId(), e.getMessage());
            }
        }
        return vo;
    }

    private String brief(String text) {
        if (text == null) {
            return null;
        }
        return text.length() > ERROR_MAX_LENGTH ? text.substring(0, ERROR_MAX_LENGTH) : text;
    }
}
