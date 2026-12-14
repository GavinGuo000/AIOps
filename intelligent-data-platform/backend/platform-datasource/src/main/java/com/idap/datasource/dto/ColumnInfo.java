package com.idap.datasource.dto;

import lombok.Data;

import java.io.Serializable;

/**
 * 字段元数据（DatabaseMetaData.getColumns + getPrimaryKeys）。
 */
@Data
public class ColumnInfo implements Serializable {

    /** 字段名 */
    private String name;

    /** 字段类型（数据库原生类型名） */
    private String type;

    /** 是否可空 */
    private Boolean nullable;

    /** 是否主键 */
    private Boolean primaryKey;

    /** 字段注释 */
    private String comment;

    /** 字段序号 */
    private Integer ordinalPosition;
}
