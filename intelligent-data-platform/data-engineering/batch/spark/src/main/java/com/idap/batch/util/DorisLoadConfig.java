package com.idap.batch.util;

import java.io.Serializable;

/**
 * Doris Stream Load 配置（可序列化，随 foreachPartition 分发到 executor）。
 * FE HTTP 端口 8030（契约 §3），307 重定向到 BE 8040。
 */
public class DorisLoadConfig implements Serializable {

    private static final long serialVersionUID = 1L;

    /** FE HTTP 地址，如 http://doris-fe:8030 */
    public String feHttpUrl;
    /** 目标库 */
    public String database;
    /** 目标表 */
    public String table;
    /** 用户名（写入需 LOAD 权限，dev 用 root） */
    public String user;
    /** 密码（dev 默认空） */
    public String password;
    /** 单次 Stream Load 行数上限 */
    public int batchSize;
    /** label 前缀（幂等重试标识） */
    public String labelPrefix;

    public DorisLoadConfig() {
    }

    public DorisLoadConfig(String feHttpUrl, String database, String table,
                           String user, String password, int batchSize, String labelPrefix) {
        this.feHttpUrl = feHttpUrl;
        this.database = database;
        this.table = table;
        this.user = user;
        this.password = password;
        this.batchSize = batchSize;
        this.labelPrefix = labelPrefix;
    }

    /** 从作业参数构建（dev 默认值与 .env.example 一致） */
    public static DorisLoadConfig fromArgs(ArgsUtil args, String database, String table, String labelPrefix) {
        String fe = args.get("doris.fe", "DORIS_FE_HTTP_URL", "http://doris-fe:8030");
        String user = args.get("doris.user", "DORIS_USER", "root");
        String password = args.get("doris.password", "DORIS_PASSWORD", "");
        int batchSize = args.getInt("doris.batch.size", 10000);
        return new DorisLoadConfig(fe, database, table, user, password, batchSize, labelPrefix);
    }
}
