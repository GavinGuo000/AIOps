package com.idap.ai.util;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;

import java.util.Locale;
import java.util.Map;

/**
 * AI 代理权限映射（编码与 05_seed.sql ai:* 一致；catch-all 代理等价 @PreAuthorize 校验）。
 */
public final class AiPermissionResolver {

    /** 路径首段 → {GET, POST, PUT, DELETE, TEST, ANY} 权限编码 */
    private static final Map<String, Map<String, String>> MAPPING = Map.ofEntries(
            Map.entry("models", Map.of(
                    "GET", "ai:model:list", "POST", "ai:model:create",
                    "PUT", "ai:model:edit", "DELETE", "ai:model:delete",
                    "TEST", "ai:model:test")),
            Map.entry("embedding", Map.of(
                    "GET", "ai:embedding:list", "POST", "ai:embedding:create",
                    "PUT", "ai:embedding:edit", "DELETE", "ai:embedding:delete")),
            Map.entry("knowledge-bases", Map.of(
                    "GET", "ai:knowledge:list", "POST", "ai:knowledge:create",
                    "PUT", "ai:knowledge:edit", "DELETE", "ai:knowledge:delete")),
            Map.entry("documents", Map.of(
                    "GET", "ai:document:list", "POST", "ai:document:upload",
                    "PUT", "ai:document:upload", "DELETE", "ai:document:delete")),
            Map.entry("rag", Map.of(
                    "GET", "ai:rag:config", "POST", "ai:rag:query",
                    "PUT", "ai:rag:config", "DELETE", "ai:rag:config")),
            Map.entry("agents", Map.of(
                    "GET", "ai:agent:list", "POST", "ai:agent:execute",
                    "PUT", "ai:agent:edit", "DELETE", "ai:agent:delete",
                    "CREATE", "ai:agent:create")),
            Map.entry("workflows", Map.of(
                    "GET", "ai:workflow:list", "POST", "ai:workflow:edit",
                    "PUT", "ai:workflow:edit", "DELETE", "ai:workflow:edit")),
            Map.entry("ask-data", Map.of("ANY", "ai:askdata:query")),
            Map.entry("chat", Map.of(
                    "GET", "ai:chat:list", "POST", "ai:chat:query",
                    "PUT", "ai:chat:query", "DELETE", "ai:chat:delete")),
            Map.entry("prompts", Map.of(
                    "GET", "ai:prompt:list", "POST", "ai:prompt:create",
                    "PUT", "ai:prompt:edit", "DELETE", "ai:prompt:delete")),
            Map.entry("logs", Map.of("ANY", "ai:log:list")));

    private AiPermissionResolver() {
    }

    /**
     * 解析所需权限编码；未知路径段拒绝代理（40300）。
     * 特判：models 的 /test 与 /chat（模型调试对话）→ ai:model:test。
     */
    public static String requiredAuthority(String subPath, String method) {
        String segment = subPath.split("/", 2)[0].toLowerCase(Locale.ROOT);
        Map<String, String> actions = MAPPING.get(segment);
        if (actions == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "不支持的 AI 代理路径: " + segment);
        }
        if (actions.containsKey("ANY")) {
            return actions.get("ANY");
        }
        String upper = method.toUpperCase(Locale.ROOT);
        if ("models".equals(segment) && "POST".equals(upper)
                && (subPath.endsWith("/test") || subPath.endsWith("/chat"))) {
            return actions.get("TEST");
        }
        // 特判：POST /agents（路径恰为段本身）为创建，POST /agents/{code}/run 才是执行
        if ("agents".equals(segment) && "POST".equals(upper) && subPath.equals("agents")) {
            return actions.get("CREATE");
        }
        String authority = actions.get(upper);
        if (authority == null) {
            throw new BizException(ErrorCode.FORBIDDEN, "不支持的 HTTP 方法: " + method);
        }
        return authority;
    }
}
