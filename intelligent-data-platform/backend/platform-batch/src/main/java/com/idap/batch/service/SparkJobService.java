package com.idap.batch.service;

import com.idap.batch.dto.JobActionResultVO;
import com.idap.batch.dto.JobLogVO;
import com.idap.batch.dto.JobStatusVO;
import com.idap.batch.dto.SparkJobQuery;
import com.idap.batch.dto.SparkJobRequest;
import com.idap.batch.dto.SparkJobVO;
import com.idap.common.api.PageResult;

import java.util.List;

/**
 * Spark 批作业服务（契约 §9：/batch/jobs CRUD、submit/stop/status/logs）。
 */
public interface SparkJobService {

    /** 分页查询 */
    PageResult<SparkJobVO> page(SparkJobQuery query);

    /** 详情 */
    SparkJobVO getById(Long id);

    /** 创建 */
    SparkJobVO create(SparkJobRequest request);

    /** 更新 */
    SparkJobVO update(Long id, SparkJobRequest request);

    /** 删除（运行中禁止） */
    void delete(Long id);

    /** 提交（Spark REST /v1/submissions/create） */
    JobActionResultVO submit(Long id);

    /** 停止（Spark REST /v1/submissions/kill/{id}） */
    JobActionResultVO stop(Long id);

    /** 运行时状态（Spark REST status，回写平台） */
    JobStatusVO status(Long id);

    /** 作业日志（REST 状态 + 平台异常信息组装） */
    List<JobLogVO> logs(Long id);
}
