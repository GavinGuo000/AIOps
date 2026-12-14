package com.idap.governance.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

/**
 * 血缘图（节点 + 边，供前端 reactflow 渲染；与 LineageGraph 对齐）。
 */
@Data
public class LineageGraphVO implements Serializable {

    /** 中心表 */
    private String table;

    /** 节点列表 */
    private List<Node> nodes = new ArrayList<>();

    /** 边列表 */
    private List<Edge> edges = new ArrayList<>();

    /** 血缘节点 */
    @Data
    public static class Node implements Serializable {

        /** 节点 ID（库.表或 topic） */
        private String id;

        /** 类型：MYSQL/KAFKA/ICEBERG/DORIS */
        private String type;

        /** 展示名 */
        private String name;

        public Node() {
        }

        public Node(String id, String type, String name) {
            this.id = id;
            this.type = type;
            this.name = name;
        }
    }

    /** 血缘边 */
    @Data
    public static class Edge implements Serializable {

        /** 源节点 ID */
        private String source;

        /** 目标节点 ID */
        private String target;

        /** 产生血缘的作业 */
        private String jobName;

        public Edge() {
        }

        public Edge(String source, String target, String jobName) {
            this.source = source;
            this.target = target;
            this.jobName = jobName;
        }
    }
}
