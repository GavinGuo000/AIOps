package com.idap.ingestion.service;

import com.idap.common.api.PageResult;
import com.idap.ingestion.dto.TaskLogVO;
import com.idap.ingestion.dto.TaskQuery;
import com.idap.ingestion.dto.TaskRequest;
import com.idap.ingestion.dto.TaskStatusVO;
import com.idap.ingestion.dto.TaskVO;

/**
 * 数据采集任务服务（契约 §9 ingestion：/ingestion/tasks CRUD、start/stop/status/logs）。
 * CDC 链路：MySQL → Flink SQL Gateway（mysql-cdc + kafka sink）→ Kafka。
 */
public interface DataTaskService {

    /** 分页查询 */
    PageResult<TaskVO> page(TaskQuery query);

    /** 详情 */
    TaskVO getById(Long id);

    /** 创建（初始 DRAFT） */
    Long create(TaskRequest request);

    /** 更新（RUNNING 状态禁止编辑） */
    void update(Long id, TaskRequest request);

    /** 逻辑删除（RUNNING 状态禁止删除） */
    void delete(Long id);

    /** 启动：读源表结构 → 生成 CDC SQL → Gateway 提交 → 回填运行时句柄，返回 Flink JobID */
    String start(Long id);

    /** 停止：Flink REST stop + 关闭 Gateway 会话 */
    void stop(Long id);

    /** 运行状态（Flink 实时状态映射平台状态） */
    TaskStatusVO status(Long id);

    /** 异常日志（Flink /jobs/{id}/exceptions） */
    TaskLogVO logs(Long id);
}
