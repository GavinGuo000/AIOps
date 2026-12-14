package com.idap.streaming.util;

import com.fasterxml.jackson.databind.JsonNode;

import java.io.IOException;

/**
 * Debezium JSON 信封解析器（契约 §11 ODS 消息）。
 * 信封：{before,after,op(c/u/d/r)[,source,ts_ms]}；
 * Flink debezium-json 格式仅输出 before/after/op，source/ts_ms 视为可选。
 * op 语义：c=INSERT、u=UPDATE、d=DELETE、r=快照 READ；
 * DELETE 时 after 为 null，取 before 作为数据来源。
 */
public final class DebeziumParser {

    private DebeziumParser() {
    }

    /** 解析后的原始变更 */
    public static class RawChange {
        /** 操作类型：c/u/d/r */
        public String op;
        /** 变更前镜像（可能为 null） */
        public JsonNode before;
        /** 变更后镜像（可能为 null） */
        public JsonNode after;
        /** 源端时间戳（可选） */
        public Long tsMs;
        /** 原始报文（脏数据留存用） */
        public String raw;
    }

    /**
     * 解析信封；非法 JSON / 缺失 op / 未知 op 抛出 IOException（由调用方转脏数据）。
     */
    public static RawChange parse(String json) throws IOException {
        JsonNode root;
        try {
            root = JsonUtil.readTree(json);
        } catch (Exception e) {
            throw new IOException("非法 JSON 报文: " + e.getMessage(), e);
        }
        if (root == null || !root.isObject()) {
            throw new IOException("信封必须为 JSON 对象");
        }
        String op = root.path("op").asText(null);
        if (op == null || !(op.equals("c") || op.equals("u") || op.equals("d") || op.equals("r"))) {
            throw new IOException("缺失或非法 op 字段（期望 c/u/d/r）: " + op);
        }
        RawChange change = new RawChange();
        change.op = op;
        change.before = root.hasNonNull("before") ? root.get("before") : null;
        change.after = root.hasNonNull("after") ? root.get("after") : null;
        change.tsMs = root.hasNonNull("ts_ms") ? root.get("ts_ms").asLong() : null;
        change.raw = json;
        return change;
    }

    /** 取有效数据镜像：DELETE 用 before，其余用 after */
    public static JsonNode payload(RawChange change) {
        return "d".equals(change.op) ? change.before : change.after;
    }
}
