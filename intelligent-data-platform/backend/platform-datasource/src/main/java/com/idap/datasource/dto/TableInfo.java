package com.idap.datasource.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 数据表元数据（DatabaseMetaData.getTables）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TableInfo implements Serializable {

    /** 表名 */
    private String name;

    /** 所属库 */
    private String database;

    /** 表注释 */
    private String comment;

    /** 表类型（TABLE/VIEW 等） */
    private String type;
}
