package com.idap.scheduler.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.JsonNode;
import com.idap.common.api.PageResult;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.scheduler.client.DolphinSchedulerClient;
import com.idap.scheduler.dto.SchedulerStatusVO;
import com.idap.scheduler.dto.SchedulerTaskQuery;
import com.idap.scheduler.dto.SchedulerTaskRequest;
import com.idap.scheduler.dto.SchedulerTaskVO;
import com.idap.scheduler.dto.TriggerResultVO;
import com.idap.scheduler.entity.DeSchedulerTask;
import com.idap.scheduler.mapper.DeSchedulerTaskMapper;
import com.idap.scheduler.service.SchedulerService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;

/**
 * 调度服务实现（契约 §9）。
 *
 * <p>trigger：DOLPHINSCHEDULER_BASE_URL 未配置 → 50300 未连接；已配置时经 DS 3.2
 * start-process（先取流程定义最新版本）触发一次流程实例，成功/失败均回写
 * last_trigger_time/last_trigger_status/last_error。</p>
 *
 * <p>status：未配置 connected:false；已配置经 /projects/list 探测。</p>
 */
@Slf4j
@Service
public class SchedulerServiceImpl implements SchedulerService {

    private final DeSchedulerTaskMapper taskMapper;

    private final DolphinSchedulerClient dsClient;

    public SchedulerServiceImpl(DeSchedulerTaskMapper taskMapper, DolphinSchedulerClient dsClient) {
        this.taskMapper = taskMapper;
        this.dsClient = dsClient;
    }

    @Override
    public PageResult<SchedulerTaskVO> page(SchedulerTaskQuery query) {
        LambdaQueryWrapper<DeSchedulerTask> wrapper = new LambdaQueryWrapper<DeSchedulerTask>()
                .like(StringUtils.hasText(query.getName()), DeSchedulerTask::getName, query.getName())
                .eq(StringUtils.hasText(query.getTaskType()), DeSchedulerTask::getTaskType, query.getTaskType())
                .eq(query.getEnabled() != null, DeSchedulerTask::getEnabled, query.getEnabled())
                .orderByDesc(DeSchedulerTask::getCreateTime);
        Page<DeSchedulerTask> page = taskMapper.selectPage(query.toPage(), wrapper);
        return new PageResult<>(page.getRecords().stream().map(this::toVo).toList(),
                page.getTotal(), page.getCurrent(), page.getSize());
    }

    @Override
    public SchedulerTaskVO getById(Long id) {
        return toVo(requireTask(id));
    }

    @Override
    public SchedulerTaskVO create(SchedulerTaskRequest request) {
        checkNameUnique(request.getName(), null);
        DeSchedulerTask task = new DeSchedulerTask();
        applyRequest(task, request);
        taskMapper.insert(task);
        log.info("创建调度任务 name={} dsProcess={} id={}", task.getName(), task.getDsProcessCode(), task.getId());
        return toVo(task);
    }

    @Override
    public SchedulerTaskVO update(Long id, SchedulerTaskRequest request) {
        DeSchedulerTask task = requireTask(id);
        checkNameUnique(request.getName(), id);
        applyRequest(task, request);
        taskMapper.updateById(task);
        return toVo(task);
    }

    @Override
    public void delete(Long id) {
        requireTask(id);
        taskMapper.deleteById(id);
    }

    @Override
    public TriggerResultVO trigger(Long id) {
        DeSchedulerTask task = requireTask(id);
        if (!dsClient.configured()) {
            // 契约：未配置返回 50300 未连接
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "DolphinScheduler 未配置（DOLPHINSCHEDULER_BASE_URL 为空）");
        }
        if (task.getDsProjectCode() == null || task.getDsProcessCode() == null) {
            throw new BizException(ErrorCode.BAD_REQUEST,
                    "任务未绑定 DolphinScheduler 项目/流程 Code（dsProjectCode/dsProcessCode）");
        }
        try {
            long version = dsClient.getLatestProcessVersion(task.getDsProjectCode(), task.getDsProcessCode());
            long instanceId = dsClient.startProcess(task.getDsProjectCode(), task.getDsProcessCode(),
                    version, "default", task.getParamsJson());
            taskMapper.update(null, new LambdaUpdateWrapper<DeSchedulerTask>()
                    .eq(DeSchedulerTask::getId, id)
                    .set(DeSchedulerTask::getLastTriggerTime, OffsetDateTime.now())
                    .set(DeSchedulerTask::getLastTriggerStatus, "SUCCESS")
                    .set(DeSchedulerTask::getLastError, null));
            log.info("调度触发成功 task={} instanceId={}", id, instanceId);
            return new TriggerResultVO(true, instanceId, "流程实例已启动: " + instanceId);
        } catch (BizException e) {
            taskMapper.update(null, new LambdaUpdateWrapper<DeSchedulerTask>()
                    .eq(DeSchedulerTask::getId, id)
                    .set(DeSchedulerTask::getLastTriggerTime, OffsetDateTime.now())
                    .set(DeSchedulerTask::getLastTriggerStatus, "FAILED")
                    .set(DeSchedulerTask::getLastError, e.getMessage()));
            throw e;
        }
    }

    @Override
    public SchedulerStatusVO status() {
        SchedulerStatusVO vo = new SchedulerStatusVO();
        vo.setBaseUrl(dsClient.getBaseUrl());
        vo.setTaskCount(Math.toIntExact(taskMapper.selectCount(new LambdaQueryWrapper<DeSchedulerTask>()
                .eq(DeSchedulerTask::getEnabled, 1))));
        if (!dsClient.configured()) {
            vo.setConnected(false);
            vo.setMessage("DOLPHINSCHEDULER_BASE_URL 未配置");
            return vo;
        }
        try {
            JsonNode node = dsClient.probe();
            vo.setConnected(true);
            vo.setMessage("DolphinScheduler 可达");
            // 探测响应若含版本信息则透出（部分部署 data 无版本，保持 null）
            String version = node.path("data").path("version").asText(null);
            vo.setVersion(version);
        } catch (BizException e) {
            vo.setConnected(false);
            vo.setMessage(e.getMessage());
        }
        return vo;
    }

    // ---------- 内部 ----------

    private DeSchedulerTask requireTask(Long id) {
        DeSchedulerTask task = taskMapper.selectById(id);
        if (task == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "调度任务不存在: " + id);
        }
        return task;
    }

    private void checkNameUnique(String name, Long excludeId) {
        Long count = taskMapper.selectCount(new LambdaQueryWrapper<DeSchedulerTask>()
                .eq(DeSchedulerTask::getName, name)
                .ne(excludeId != null, DeSchedulerTask::getId, excludeId));
        if (count != null && count > 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "任务名称已存在: " + name);
        }
    }

    private void applyRequest(DeSchedulerTask task, SchedulerTaskRequest request) {
        task.setName(request.getName());
        task.setTaskType(request.getTaskType());
        task.setTargetId(request.getTargetId());
        task.setCronExpression(request.getCron());
        task.setDsProjectCode(request.getDsProjectCode());
        task.setDsProcessCode(request.getDsProcessCode());
        task.setParamsJson(request.getParams());
        task.setEnabled(request.getEnabled() == null ? 1 : request.getEnabled());
        task.setDescription(request.getDescription());
    }

    private SchedulerTaskVO toVo(DeSchedulerTask task) {
        SchedulerTaskVO vo = new SchedulerTaskVO();
        vo.setId(task.getId());
        vo.setName(task.getName());
        vo.setCron(task.getCronExpression());
        vo.setTaskType(task.getTaskType());
        vo.setJobType(task.getTaskType());
        vo.setTargetId(task.getTargetId());
        vo.setTarget(task.getTaskType() + (task.getTargetId() == null ? "" : "#" + task.getTargetId()));
        vo.setStatus(task.getLastTriggerStatus());
        vo.setLastTriggerStatus(task.getLastTriggerStatus());
        vo.setLastTriggerTime(task.getLastTriggerTime());
        vo.setLastError(task.getLastError());
        vo.setDescription(task.getDescription());
        vo.setDsProjectCode(task.getDsProjectCode());
        vo.setDsProcessCode(task.getDsProcessCode());
        vo.setParamsJson(task.getParamsJson());
        vo.setEnabled(task.getEnabled());
        vo.setCreateTime(task.getCreateTime());
        vo.setUpdateTime(task.getUpdateTime());
        return vo;
    }
}
