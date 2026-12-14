package com.idap.ml.util;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;

import java.util.Locale;
import java.util.Map;

/**
 * ML 代理权限映射（契约 §6/§8：代理接口 @PreAuthorize 等价校验，编码与 05_seed.sql ml:* 一致）。
 *
 * <p>catch-all 代理无法逐方法标注 @PreAuthorize，改为按「首段路径 + HTTP 方法」
 * 解析所需权限并校验当前用户 authorities，语义与注解一致（40300）。</p>
 */
public final class MlPermissionResolver {

    /** 路径首段 → {GET, POST, PUT, DELETE, STOP} 权限编码 */
    private static final Map<String, Map<String, String>> MAPPING = Map.ofEntries(
            Map.entry("datasets", Map.of(
                    "GET", "ml:dataset:list", "POST", "ml:dataset:create",
                    "PUT", "ml:dataset:edit", "DELETE", "ml:dataset:delete")),
            Map.entry("features", Map.of(
                    "GET", "ml:feature:list", "POST", "ml:feature:create",
                    "PUT", "ml:feature:edit", "DELETE", "ml:feature:delete")),
            Map.entry("algorithms", Map.of("ANY", "ml:algorithm:list")),
            Map.entry("training", Map.of(
                    "GET", "ml:training:list", "POST", "ml:training:create",
                    "PUT", "ml:training:create", "DELETE", "ml:training:create",
                    "STOP", "ml:training:stop")),
            Map.entry("evaluation", Map.of(
                    "GET", "ml:evaluation:list", "POST", "ml:evaluation:create",
                    "PUT", "ml:evaluation:create", "DELETE", "ml:evaluation:create")),
            Map.entry("experiments", Map.of(
                    "GET", "ml:experiment:list", "POST", "ml:experiment:create",
                    "PUT", "ml:experiment:create", "DELETE", "ml:experiment:delete")),
            Map.entry("models", Map.of(
                    "GET", "ml:model:list", "POST", "ml:model:register",
                    "PUT", "ml:model:register", "DELETE", "ml:model:delete")),
            Map.entry("deployments", Map.of(
                    "GET", "ml:deployment:list", "POST", "ml:deployment:create",
                    "PUT", "ml:deployment:create", "DELETE", "ml:deployment:delete")),
            Map.entry("inference", Map.of(
                    "GET", "ml:inference:list", "POST", "ml:inference:predict",
                    "PUT", "ml:inference:list", "DELETE", "ml:inference:list")));

    private MlPermissionResolver() {
    }

    /**
     * 解析所需权限编码；未知路径段拒绝代理（40300，防越权访问 ml-api 未授权端点）。
     */
    public static String requiredAuthority(String subPath, String method) {
        String segment = subPath.split("/", 2)[0].toLowerCase(Locale.ROOT);
        Map<String, String> actions = MAPPING.get(segment);
        if (actions == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "不支持的 ML 代理路径: " + segment);
        }
        if (actions.containsKey("ANY")) {
            return actions.get("ANY");
        }
        // 训练停止等动作端点按后缀特判
        String upper = method.toUpperCase(Locale.ROOT);
        if ("training".equals(segment) && "POST".equals(upper) && subPath.endsWith("/stop")) {
            return actions.get("STOP");
        }
        String authority = actions.get(upper);
        if (authority == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "不支持的 HTTP 方法: " + method);
        }
        return authority;
    }
}
