package com.idap.spark;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * SQL 脚本解析器（纯逻辑，便于单元测试）：
 * 1) parse：去除 -- 行注释与 slash-star 块注释，按分号切分语句；
 *    引号（单引号/双引号/反引号）内的分号与注释符不参与切分，
 *    支持 '' 双写转义与反斜杠转义。
 * 2) render：替换 ${KEY} 模板占位符（与 lakehouse/maintenance 模板约定一致），
 *    存在未提供变量的占位符时抛 IllegalArgumentException（执行前快速失败）。
 */
public final class SqlScriptParser {

    /** 模板占位符：${KEY}（KEY 为字母/下划线开头的标识符） */
    private static final Pattern PLACEHOLDER = Pattern.compile("\\$\\{([A-Za-z_][A-Za-z0-9_]*)\\}");

    private SqlScriptParser() {
    }

    /** 将 SQL 脚本切分为语句列表（去注释、去空白、忽略空语句） */
    public static List<String> parse(String script) {
        List<String> statements = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        int i = 0;
        int n = script.length();
        while (i < n) {
            char c = script.charAt(i);
            // 行注释：-- 到行尾（引号内的 -- 已在引号分支整体消费，不会误判）
            if (c == '-' && i + 1 < n && script.charAt(i + 1) == '-') {
                while (i < n && script.charAt(i) != '\n') {
                    i++;
                }
                current.append(' ');
                continue;
            }
            // 块注释：/* ... */（不支持嵌套，与 Spark SQL 一致）
            if (c == '/' && i + 1 < n && script.charAt(i + 1) == '*') {
                i += 2;
                while (i + 1 < n && !(script.charAt(i) == '*' && script.charAt(i + 1) == '/')) {
                    i++;
                }
                i = Math.min(i + 2, n);
                current.append(' ');
                continue;
            }
            // 引号字符串/标识符：整体消费，内部分号不切分
            if (c == '\'' || c == '"' || c == '`') {
                i = consumeQuoted(script, i, current);
                continue;
            }
            if (c == ';') {
                addIfNotBlank(statements, current);
                current.setLength(0);
                i++;
                continue;
            }
            current.append(c);
            i++;
        }
        // 末尾无分号的语句
        addIfNotBlank(statements, current);
        return statements;
    }

    /** 消费一段引号内容（含转义），返回结束后的下标 */
    private static int consumeQuoted(String script, int start, StringBuilder out) {
        char quote = script.charAt(start);
        int n = script.length();
        int i = start + 1;
        out.append(quote);
        while (i < n) {
            char c = script.charAt(i);
            // 反斜杠转义：\' \" \\ 等
            if (c == '\\' && i + 1 < n) {
                out.append(c).append(script.charAt(i + 1));
                i += 2;
                continue;
            }
            if (c == quote) {
                // 双写转义：'' "" ``
                if (i + 1 < n && script.charAt(i + 1) == quote) {
                    out.append(c).append(c);
                    i += 2;
                    continue;
                }
                out.append(c);
                return i + 1;
            }
            out.append(c);
            i++;
        }
        // 未闭合引号：原样保留，交由 Spark 解析报错
        return i;
    }

    private static void addIfNotBlank(List<String> statements, StringBuilder current) {
        String stmt = current.toString().trim();
        if (!stmt.isEmpty()) {
            statements.add(stmt);
        }
    }

    /**
     * 替换 ${KEY} 占位符；替换后仍残留占位符则抛异常（列出全部缺失变量名）。
     * 调用方应先 parse 去注释再 render，避免注释中的占位符说明触发误报。
     */
    public static String render(String statement, Map<String, String> vars) {
        String result = statement;
        for (Map.Entry<String, String> entry : vars.entrySet()) {
            result = result.replace("${" + entry.getKey() + "}", entry.getValue());
        }
        Matcher matcher = PLACEHOLDER.matcher(result);
        Set<String> unresolved = new LinkedHashSet<>();
        while (matcher.find()) {
            unresolved.add(matcher.group(1));
        }
        if (!unresolved.isEmpty()) {
            throw new IllegalArgumentException("存在未提供的模板变量（请用 --var KEY=VALUE 传入）: " + unresolved);
        }
        return result;
    }
}