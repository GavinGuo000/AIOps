package com.idap.lakehouse.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * Iceberg 表字段（与前端 ColumnInfo 对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ColumnVO implements Serializable {

    /** 字段名 */
    private String name;

    /** Iceberg 类型（long/string/decimal(18,2)...） */
    private String type;

    /** 是否可空 */
    private Boolean nullable;

    /** 是否主键（登记 primaryKeys 标记） */
    private Boolean primaryKey;

    /** 注释 */
    private String comment;
}
