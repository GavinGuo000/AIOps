package com.idap.common.api;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

import java.io.Serializable;

/**
 * 统一分页请求参数（契约 §5）：page 从 1 开始，size 每页条数。
 * 各模块查询 DTO 可继承本类扩展过滤条件。
 */
@Data
public class PageQuery implements Serializable {

    /** 页码（从 1 开始） */
    @Min(value = 1, message = "page 最小为 1")
    private long page = 1;

    /** 每页条数 */
    @Min(value = 1, message = "size 最小为 1")
    @Max(value = 500, message = "size 最大为 500")
    private long size = 10;

    /** 转换为 MyBatis-Plus 分页对象 */
    public <T> Page<T> toPage() {
        return new Page<>(page, size);
    }
}
