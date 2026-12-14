package com.idap.datasource.dto;

import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 数据源视图对象（契约：响应脱敏，绝不回显密码明文）。
 */
@Data
public class DatasourceVO implements Serializable {

    /** 数据源 ID */
    private Long id;

    /** 名称 */
    private String name;

    /** 类型 */
    private String type;

    /** 主机 */
    private String host;

    /** 端口 */
    private Integer port;

    /** 默认数据库名 */
    private String databaseName;

    /** 用户名 */
    private String username;

    /** 是否已配置密码（脱敏标记，替代密码明文） */
    private Boolean hasPassword;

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

    /** 创建时间 */
    private OffsetDateTime createTime;

    /** 更新时间 */
    private OffsetDateTime updateTime;
}
