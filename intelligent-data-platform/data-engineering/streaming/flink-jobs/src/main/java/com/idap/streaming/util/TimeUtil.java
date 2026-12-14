package com.idap.streaming.util;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;

/**
 * 时间工具：兼容多种 CDC 时间表达。
 * - Flink debezium-json 输出 DATETIME 为 ISO 字符串（2026-12-14T10:00:00）
 * - 原生 Debezium 可能输出 epoch 毫秒数值
 * - MySQL 客户端常见 "yyyy-MM-dd HH:mm:ss"
 * 事件时间毫秒统一按 UTC 解释本地时间（仅用于排序/窗口划分，展示仍为本地时间字符串）。
 */
public final class TimeUtil {

    /** ISO 本地时间格式（秒级） */
    public static final DateTimeFormatter ISO_LOCAL = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");
    /** 空格分隔本地时间格式 */
    public static final DateTimeFormatter SPACE_LOCAL = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    /** 日期格式 */
    public static final DateTimeFormatter DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private TimeUtil() {
    }

    /**
     * 宽松解析时间：ISO / 空格分隔 / epoch 毫秒（数值或字符串），失败返回 null。
     */
    public static LocalDateTime parseFlexible(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String s = value.trim();
        // epoch 毫秒（原生 Debezium io.debezium.time.Timestamp）
        if (s.matches("-?\\d{10,}")) {
            try {
                return LocalDateTime.ofInstant(Instant.ofEpochMilli(Long.parseLong(s)), ZoneOffset.UTC);
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        // 截断毫秒/纳秒与可能的时区后缀，统一按本地时间解析
        String normalized = s.replace('T', ' ');
        int dot = normalized.indexOf('.');
        if (dot > 0) {
            normalized = normalized.substring(0, dot);
        }
        if (normalized.length() > 19) {
            normalized = normalized.substring(0, 19);
        }
        try {
            return LocalDateTime.parse(normalized, SPACE_LOCAL);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** 本地时间字符串 -> epoch 毫秒（UTC 解释）；解析失败返回 0 */
    public static long toEpochMillis(String value) {
        LocalDateTime t = parseFlexible(value);
        return t == null ? 0L : t.toInstant(ZoneOffset.UTC).toEpochMilli();
    }

    /** epoch 毫秒 -> 本地时间字符串（UTC） */
    public static String formatMillis(long millis) {
        return LocalDateTime.ofInstant(Instant.ofEpochMilli(millis), ZoneOffset.UTC).format(ISO_LOCAL);
    }

    /** 当前时间（ISO 字符串） */
    public static String now() {
        return LocalDateTime.now(ZoneOffset.UTC).format(ISO_LOCAL);
    }

    /** epoch 毫秒 -> 统计日期（yyyy-MM-dd，UTC） */
    public static String statDateOf(long epochMillis) {
        return LocalDate.ofInstant(Instant.ofEpochMilli(epochMillis), ZoneOffset.UTC).format(DATE_FMT);
    }

    /** LocalDateTime -> ISO 字符串 */
    public static String format(LocalDateTime t) {
        return t == null ? null : t.format(ISO_LOCAL);
    }
}
