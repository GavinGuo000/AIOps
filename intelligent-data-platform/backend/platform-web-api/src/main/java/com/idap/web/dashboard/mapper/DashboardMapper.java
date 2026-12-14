package com.idap.web.dashboard.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

/**
 * Dashboard 统计 Mapper：只读统计 sys_*/de_* 表真实数量（契约 §8 禁止假数据）。
 * ml_*/ai_* 表归属 Python 服务，Java 不直接查询（契约 §7 表所有权）。
 */
@Mapper
public interface DashboardMapper {

    /** 用户数 */
    @Select("SELECT COUNT(*) FROM sys_user WHERE deleted = 0")
    long countUsers();

    /** 角色数 */
    @Select("SELECT COUNT(*) FROM sys_role WHERE deleted = 0")
    long countRoles();

    /** 数据源数 */
    @Select("SELECT COUNT(*) FROM de_datasource WHERE deleted = 0")
    long countDatasources();

    /** 采集任务数 */
    @Select("SELECT COUNT(*) FROM de_data_task WHERE deleted = 0")
    long countDataTasks();

    /** Kafka Topic 登记数 */
    @Select("SELECT COUNT(*) FROM de_kafka_topic WHERE deleted = 0")
    long countKafkaTopics();

    /** Flink 作业数 */
    @Select("SELECT COUNT(*) FROM de_flink_job WHERE deleted = 0")
    long countFlinkJobs();

    /** 运行中 Flink 作业数 */
    @Select("SELECT COUNT(*) FROM de_flink_job WHERE deleted = 0 AND status = 'RUNNING'")
    long countRunningFlinkJobs();

    /** Iceberg Catalog 数 */
    @Select("SELECT COUNT(*) FROM de_iceberg_catalog WHERE deleted = 0")
    long countIcebergCatalogs();

    /** Iceberg 表登记数 */
    @Select("SELECT COUNT(*) FROM de_iceberg_table WHERE deleted = 0")
    long countIcebergTables();

    /** Spark 作业数 */
    @Select("SELECT COUNT(*) FROM de_spark_job WHERE deleted = 0")
    long countSparkJobs();

    /** 质量规则数 */
    @Select("SELECT COUNT(*) FROM de_quality_rule WHERE deleted = 0")
    long countQualityRules();
}
