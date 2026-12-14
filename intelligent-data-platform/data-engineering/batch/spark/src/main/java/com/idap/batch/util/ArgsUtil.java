package com.idap.batch.util;

import java.util.HashMap;
import java.util.Map;

/**
 * 作业参数解析：--key value 形式（Spark 无 Flink ParameterTool，此处自实现）。
 * 支持 --flag 等价于 --flag true。
 */
public class ArgsUtil {

    private final Map<String, String> params = new HashMap<>();

    private ArgsUtil() {
    }

    public static ArgsUtil fromArgs(String[] args) {
        ArgsUtil util = new ArgsUtil();
        for (int i = 0; i < args.length; i++) {
            String arg = args[i];
            if (!arg.startsWith("--")) {
                continue;
            }
            String key = arg.substring(2);
            if (i + 1 < args.length && !args[i + 1].startsWith("--")) {
                util.params.put(key, args[++i]);
            } else {
                util.params.put(key, "true");
            }
        }
        return util;
    }

    /** 取值：参数 > 环境变量 > 默认值 */
    public String get(String key, String envKey, String defaultValue) {
        String v = params.get(key);
        if (v != null) {
            return v;
        }
        if (envKey != null) {
            String env = System.getenv(envKey);
            if (env != null && !env.isBlank()) {
                return env;
            }
        }
        return defaultValue;
    }

    public String get(String key, String defaultValue) {
        return get(key, null, defaultValue);
    }

    /** 必填参数，缺失抛 IllegalArgumentException */
    public String getRequired(String key) {
        String v = params.get(key);
        if (v == null || v.isBlank()) {
            throw new IllegalArgumentException("缺少必填参数 --" + key);
        }
        return v;
    }

    public boolean has(String key) {
        return params.containsKey(key);
    }

    public int getInt(String key, int defaultValue) {
        String v = params.get(key);
        return v == null ? defaultValue : Integer.parseInt(v);
    }

    public boolean getBoolean(String key, boolean defaultValue) {
        String v = params.get(key);
        return v == null ? defaultValue : Boolean.parseBoolean(v);
    }

    public Map<String, String> toMap() {
        return new HashMap<>(params);
    }
}
