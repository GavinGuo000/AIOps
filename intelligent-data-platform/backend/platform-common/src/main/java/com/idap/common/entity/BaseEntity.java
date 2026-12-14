package com.idap.common.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import lombok.Data;

import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 实体公共字段基类（契约 §7）。
 * 对应表字段：id/create_time/update_time/create_by/update_by/deleted。
 * 日志类表（如 sys_operation_log）不继承本类。
 */
@Data
public abstract class BaseEntity implements Serializable {

    /** 主键（雪花 ID） */
    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    /** 创建时间（TIMESTAMPTZ） */
    @TableField(fill = FieldFill.INSERT)
    private OffsetDateTime createTime;

    /** 更新时间（TIMESTAMPTZ） */
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private OffsetDateTime updateTime;

    /** 创建人 */
    @TableField(fill = FieldFill.INSERT)
    private String createBy;

    /** 更新人 */
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private String updateBy;

    /** 逻辑删除标记：0 未删除，1 已删除 */
    @TableLogic
    private Integer deleted;
}
