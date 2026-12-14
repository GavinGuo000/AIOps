package com.idap.governance.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 血缘边（de_lineage，source→target，覆盖 MySQL→Kafka→Flink→Iceberg→Spark→Doris）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_lineage")
public class DeLineage extends BaseEntity {

    /** 源类型：MYSQL/KAFKA/ICEBERG/DORIS */
    private String sourceType;

    /** 源名称（库.表或 topic） */
    private String sourceName;

    /** 目标类型 */
    private String targetType;

    /** 目标名称（库.表或 topic） */
    private String targetName;

    /** 产生血缘的作业名称 */
    private String jobName;

    /** 作业类型：CDC/FLINK/SPARK/STREAM_LOAD */
    private String jobType;

    /** 描述 */
    private String description;
}
