package com.idap.ingestion.client;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.ingestion.dto.SourceColumnMeta;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Properties;
import java.util.Set;

/**
 * CDC 源表结构读取器：DriverManager 直连源 MySQL，
 * DatabaseMetaData 读取字段与主键，供 CDC SQL 生成（契约 §9 ingestion）。
 */
@Slf4j
@Component
public class SourceSchemaReader {

    /**
     * 读取源表字段元数据（含主键标记）。源库不可达 → 50300。
     *
     * @param host     源库主机
     * @param port     源库端口
     * @param username 账号（需 REPLICATION SLAVE/CLIENT 权限）
     * @param password 密码
     * @param database 源库
     * @param table    源表
     */
    public List<SourceColumnMeta> read(String host, int port, String username, String password,
                                       String database, String table) {
        String url = "jdbc:mysql://" + host + ":" + port + "/" + database
                + "?useSSL=false&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true"
                + "&connectTimeout=5000&socketTimeout=15000";
        DriverManager.setLoginTimeout(5);
        Properties props = new Properties();
        if (username != null) {
            props.setProperty("user", username);
        }
        if (password != null) {
            props.setProperty("password", password);
        }
        try (Connection conn = DriverManager.getConnection(url, props)) {
            DatabaseMetaData meta = conn.getMetaData();
            Set<String> pks = new HashSet<>();
            try (ResultSet rs = meta.getPrimaryKeys(database, null, table)) {
                while (rs.next()) {
                    pks.add(rs.getString("COLUMN_NAME"));
                }
            }
            List<SourceColumnMeta> columns = new ArrayList<>();
            try (ResultSet rs = meta.getColumns(database, null, table, "%")) {
                while (rs.next()) {
                    columns.add(new SourceColumnMeta(
                            rs.getString("COLUMN_NAME"),
                            rs.getInt("DATA_TYPE"),
                            rs.getInt("COLUMN_SIZE"),
                            rs.getInt("DECIMAL_DIGITS"),
                            pks.contains(rs.getString("COLUMN_NAME"))));
                }
            }
            if (columns.isEmpty()) {
                throw new BizException(ErrorCode.BAD_REQUEST, "源表不存在或无字段: " + database + "." + table);
            }
            return columns;
        } catch (SQLException e) {
            log.warn("CDC 源库不可达 {}:{}/{}: {}", host, port, database, e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "CDC 源库不可达: " + host + ":" + port + " (" + e.getMessage() + ")", e);
        }
    }
}
