package com.idap.streaming.util;

import com.idap.streaming.model.DirtyRecord;
import com.idap.streaming.model.OrderEvent;
import org.apache.flink.table.data.DecimalData;
import org.apache.flink.table.data.GenericRowData;
import org.apache.flink.table.data.RowData;
import org.apache.flink.table.data.StringData;
import org.apache.flink.table.data.TimestampData;
import org.apache.flink.table.types.logical.BigIntType;
import org.apache.flink.table.types.logical.DecimalType;
import org.apache.flink.table.types.logical.IntType;
import org.apache.flink.table.types.logical.LogicalType;
import org.apache.flink.table.types.logical.RowType;
import org.apache.flink.table.types.logical.TimestampType;
import org.apache.flink.table.types.logical.VarCharType;
import org.apache.flink.types.RowKind;

import java.time.LocalDateTime;
import java.util.Arrays;

/**
 * POJO -> Iceberg FlinkSink 所需 RowData 的映射。
 * 字段顺序与 sql/iceberg DDL 严格一致；RowType 与 FlinkSchemaUtil 转换结果对齐
 * （STRING->VarCharType(MAX)、TIMESTAMP->TimestampType(3)、DECIMAL(18,2)）。
 */
public final class RowDataMapper {

    /** dwd.order_detail 行类型：order_id,user_id,product_id,amount,status,create_time,update_time,etl_time,op */
    public static final RowType ORDER_ROW_TYPE = new RowType(Arrays.asList(
            new RowType.RowField("order_id", new BigIntType(false)),
            new RowType.RowField("user_id", new VarCharType(VarCharType.MAX_LENGTH)),
            new RowType.RowField("product_id", new BigIntType()),
            new RowType.RowField("amount", new DecimalType(18, 2)),
            new RowType.RowField("status", new IntType()),
            new RowType.RowField("create_time", new TimestampType(3)),
            new RowType.RowField("update_time", new TimestampType(3)),
            new RowType.RowField("etl_time", new TimestampType(3)),
            new RowType.RowField("op", new VarCharType(VarCharType.MAX_LENGTH))
    ));

    /** dwd.order_detail_dirty 行类型：raw,error_type,error_message,order_id,source_topic,source_partition,source_offset,event_time,etl_time */
    public static final RowType DIRTY_ROW_TYPE = new RowType(Arrays.asList(
            new RowType.RowField("raw", new VarCharType(VarCharType.MAX_LENGTH)),
            new RowType.RowField("error_type", new VarCharType(VarCharType.MAX_LENGTH)),
            new RowType.RowField("error_message", new VarCharType(VarCharType.MAX_LENGTH)),
            new RowType.RowField("order_id", new BigIntType()),
            new RowType.RowField("source_topic", new VarCharType(VarCharType.MAX_LENGTH)),
            new RowType.RowField("source_partition", new IntType()),
            new RowType.RowField("source_offset", new BigIntType()),
            new RowType.RowField("event_time", new TimestampType(3)),
            new RowType.RowField("etl_time", new TimestampType(3))
    ));

    private RowDataMapper() {
    }

    /**
     * 订单事件 -> RowData。
     * op=d 映射为 RowKind.DELETE：Iceberg upsert sink 按 order_id 生成 equality delete；
     * c/u/r 映射为 INSERT（upsert 模式下即覆盖写）。
     */
    public static RowData toOrderRow(OrderEvent e) {
        RowKind kind = "d".equals(e.op) ? RowKind.DELETE : RowKind.INSERT;
        return GenericRowData.ofKind(kind,
                e.orderId,
                StringData.fromString(e.userId),
                e.productId,
                DecimalData.fromBigDecimal(e.amount, 18, 2),
                e.status,
                timestamp(e.createTime),
                timestamp(e.updateTime),
                timestamp(e.etlTime),
                StringData.fromString(e.op));
    }

    /** 脏数据记录 -> RowData（append 写入） */
    public static RowData toDirtyRow(DirtyRecord d) {
        return GenericRowData.ofKind(RowKind.INSERT,
                StringData.fromString(d.raw),
                StringData.fromString(d.errorType),
                StringData.fromString(d.errorMessage),
                d.orderId,
                StringData.fromString(d.sourceTopic),
                d.sourcePartition,
                d.sourceOffset,
                timestamp(d.eventTime),
                timestamp(d.etlTime));
    }

    /** ISO 字符串 -> TimestampData（可空） */
    private static TimestampData timestamp(String iso) {
        LocalDateTime t = TimeUtil.parseFlexible(iso);
        return t == null ? null : TimestampData.fromLocalDateTime(t);
    }

    /** 显式声明 LogicalType 数组（供 InternalTypeInfo 使用） */
    public static LogicalType[] orderFieldTypes() {
        return ORDER_ROW_TYPE.getChildren().toArray(new LogicalType[0]);
    }
}
