package com.idap.serving.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * Doris 查询历史（de_query_log，契约 §9 serving，保留 90 天）。
 * 每次 POST /serving/query 落一条：SUCCESS/FAILED/REJECTED（只读校验拦截）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_query_log")
public class DeQueryLog extends BaseEntity {

    /** 执行人用户 ID（sys_user.id） */
    private Long userId;

    /** 执行人用户名 */
    private String username;

    /** 查询目标库（如 ads） */
    private String databaseName;

    /** 实际执行的 SQL（含 LIMIT 补全） */
    private String sqlText;

    /** 返回行数 */
    private Integer rowCount;

    /** 执行耗时（毫秒） */
    private Long elapsedMs;

    /** 执行结果：SUCCESS/FAILED/REJECTED */
    private String status;

    /** 失败原因 */
    private String errorMessage;

    /** 查询发起时间 */
    private OffsetDateTime queryTime;
}
