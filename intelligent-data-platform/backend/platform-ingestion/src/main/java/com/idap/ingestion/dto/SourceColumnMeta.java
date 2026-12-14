package com.idap.ingestion.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 源表字段元数据（JDBC DatabaseMetaData 读取，供 CDC SQL 生成）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class SourceColumnMeta implements Serializable {

    /** 字段名 */
    private String name;

    /** JDBC 类型（java.sql.Types） */
    private int jdbcType;

    /** 精度（DECIMAL 总位数） */
    private int precision;

    /** 小数位 */
    private int scale;

    /** 是否主键 */
    private boolean primaryKey;
}
