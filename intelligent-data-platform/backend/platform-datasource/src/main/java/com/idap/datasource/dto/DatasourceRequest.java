package com.idap.datasource.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 数据源创建/更新请求（密码仅写入；更新时留空表示保留原密码）。
 */
@Data
public class DatasourceRequest implements Serializable {

    /** 名称 */
    @NotBlank(message = "名称不能为空")
    @Size(max = 128, message = "名称最长 128 字符")
    private String name;

    /** 类型：MYSQL/POSTGRESQL/DORIS */
    @NotBlank(message = "类型不能为空")
    @Pattern(regexp = "MYSQL|POSTGRESQL|DORIS", message = "类型仅支持 MYSQL/POSTGRESQL/DORIS")
    private String type;

    /** 主机 */
    @NotBlank(message = "主机不能为空")
    @Size(max = 255, message = "主机最长 255 字符")
    private String host;

    /** 端口 */
    @NotNull(message = "端口不能为空")
    @Min(value = 1, message = "端口最小为 1")
    @Max(value = 65535, message = "端口最大为 65535")
    private Integer port;

    /** 默认数据库名 */
    @Size(max = 128, message = "数据库名最长 128 字符")
    private String databaseName;

    /** 用户名 */
    @Size(max = 128, message = "用户名最长 128 字符")
    private String username;

    /** 密码（更新时留空保留原值） */
    @Size(max = 255, message = "密码最长 255 字符")
    private String password;

    /** JDBC 附加参数 */
    @Size(max = 512, message = "JDBC 参数最长 512 字符")
    private String jdbcParams;

    /** 描述 */
    @Size(max = 255, message = "描述最长 255 字符")
    private String description;

    /** 状态：1 启用，0 禁用 */
    private Integer status = 1;
}
