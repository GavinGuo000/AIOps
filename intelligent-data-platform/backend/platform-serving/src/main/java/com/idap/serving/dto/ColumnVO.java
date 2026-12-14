package com.idap.serving.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * 表字段信息（与前端 ColumnInfo 对齐）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ColumnVO implements Serializable {

    /** 字段名 */
    private String name;

    /** 类型 */
    private String type;

    /** 是否可空 */
    private Boolean nullable;

    /** 是否主键（Doris Key 列） */
    private Boolean primaryKey;

    /** 注释 */
    private String comment;
}
