package com.idap.ingestion.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据源只读引用（de_datasource，归属 datasource 模块写入）。
 * ingestion 启动 CDC 任务时读取源库连接信息，本模块不做任何写操作。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("de_datasource")
public class DatasourceRef extends BaseEntity {

    /** 数据源名称 */
    private String name;

    /** 类型：MYSQL/POSTGRESQL/DORIS（CDC 仅支持 MYSQL） */
    private String type;

    /** 主机地址 */
    private String host;

    /** 端口 */
    private Integer port;

    /** 默认数据库名 */
    private String databaseName;

    /** 连接用户名（需 REPLICATION SLAVE/CLIENT 权限） */
    private String username;

    /** 连接密码 */
    private String password;

    /** 状态：1 启用，0 禁用 */
    private Integer status;
}
