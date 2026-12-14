package com.idap.serving.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 表信息（与前端 TableInfo 对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TableVO implements Serializable {

    /** 表名 */
    private String name;

    /** 所属库 */
    private String database;

    /** 注释 */
    private String comment;
}
