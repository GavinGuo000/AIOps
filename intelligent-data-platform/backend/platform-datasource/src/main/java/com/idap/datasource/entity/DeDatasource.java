package com.idap.datasource.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.OffsetDateTime;

/**
 * 数据源登记（de_datasource，契约 §9 datasource）。
 * 类型：MYSQL/POSTGRESQL/DORIS（Doris 走 MySQL 协议）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_datasource")
public class DeDatasource extends BaseEntity {

    /** 数据源名称（未删除记录内唯一） */
    private String name;

    /** 类型：MYSQL/POSTGRESQL/DORIS */
    private String type;

    /** 主机地址（服务名或 IP） */
    private String host;

    /** 端口 */
    private Integer port;

    /** 默认数据库名 */
    private String databaseName;

    /** 连接用户名 */
    private String username;

    /** 连接密码（仅写入，响应脱敏不回显） */
    private String password;

    /** JDBC 附加参数 */
    private String jdbcParams;

    /** 描述 */
    private String description;

    /** 状态：1 启用，0 禁用 */
    private Integer status;

    /** 最近连接测试时间 */
    private OffsetDateTime lastTestTime;

    /** 最近连接测试结果：1 成功，0 失败 */
    private Integer lastTestResult;
}
