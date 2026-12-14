package com.idap.streaming.util;

import com.idap.streaming.model.DirtyRecord;

/**
 * 脏数据异常：携带完整脏数据记录（原始报文+错误原因+来源位点），
 * 由算子捕获后写入侧输出脏数据通道，绝不静默丢弃。
 */
public class DirtyDataException extends Exception {

    /** 脏数据记录 */
    public final DirtyRecord record;

    public DirtyDataException(DirtyRecord record) {
        super(record.errorMessage);
        this.record = record;
    }
}
