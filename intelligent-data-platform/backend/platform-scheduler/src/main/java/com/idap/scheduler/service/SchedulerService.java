package com.idap.scheduler.service;

import com.idap.common.api.PageResult;
import com.idap.scheduler.dto.SchedulerStatusVO;
import com.idap.scheduler.dto.SchedulerTaskQuery;
import com.idap.scheduler.dto.SchedulerTaskRequest;
import com.idap.scheduler.dto.SchedulerTaskVO;
import com.idap.scheduler.dto.TriggerResultVO;

/**
 * 调度服务（契约 §9：/scheduler/tasks CRUD、trigger、/scheduler/status）。
 */
public interface SchedulerService {

    /** 分页 */
    PageResult<SchedulerTaskVO> page(SchedulerTaskQuery query);

    /** 详情 */
    SchedulerTaskVO getById(Long id);

    /** 创建 */
    SchedulerTaskVO create(SchedulerTaskRequest request);

    /** 更新 */
    SchedulerTaskVO update(Long id, SchedulerTaskRequest request);

    /** 删除 */
    void delete(Long id);

    /** 手动触发（DS start-process；未配置/不可达 50300） */
    TriggerResultVO trigger(Long id);

    /** DS 连通性探测 */
    SchedulerStatusVO status();
}
