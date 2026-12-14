package com.idap.streaming.service;

import com.idap.common.api.PageResult;
import com.idap.streaming.dto.FlinkClusterOverviewVO;
import com.idap.streaming.dto.FlinkJobQuery;
import com.idap.streaming.dto.FlinkJobRequest;
import com.idap.streaming.dto.FlinkJobVO;
import com.idap.streaming.dto.JobActionResultVO;
import com.idap.streaming.dto.JobLogVO;
import com.idap.streaming.dto.JobStatusVO;

import java.util.List;

/**
 * Flink 作业服务（契约 §9：/streaming/jobs CRUD、submit/stop/status/logs、/streaming/flink/overview）。
 */
public interface FlinkJobService {

    /** 分页查询 */
    PageResult<FlinkJobVO> page(FlinkJobQuery query);

    /** 详情 */
    FlinkJobVO getById(Long id);

    /** 创建，返回作业视图 */
    FlinkJobVO create(FlinkJobRequest request);

    /** 更新，返回作业视图 */
    FlinkJobVO update(Long id, FlinkJobRequest request);

    /** 删除（运行中禁止） */
    void delete(Long id);

    /** 提交作业（REST /jars → /jars/upload → /jars/{id}/run），返回 Flink JobID */
    JobActionResultVO submit(Long id);

    /** 停止作业（REST /jobs/{id}/stop） */
    JobActionResultVO stop(Long id);

    /** 运行时状态（REST /jobs/{id}，状态回写平台） */
    JobStatusVO status(Long id);

    /** 异常日志（REST /jobs/{id}/exceptions） */
    List<JobLogVO> logs(Long id);

    /** 集群资源概览（REST /overview；不可达 connected=false） */
    FlinkClusterOverviewVO clusterOverview();
}
