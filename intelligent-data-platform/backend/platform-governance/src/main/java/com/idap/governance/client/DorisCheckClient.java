package com.idap.governance.client;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;

/**
 * 质量检查 Doris 聚合执行客户端（MySQL 协议只读账号，契约 §8）。
 * 独立于 serving 模块（governance 仅执行生成的聚合校验 SQL，不开放任意查询）。
 */
@Slf4j
@Component
public class DorisCheckClient {

    /** 检查 SQL 超时（秒） */
    private static final int CHECK_TIMEOUT_SECONDS = 60;

    private final String jdbcUrl;

    private final String user;

    private final String password;

    public DorisCheckClient(
            @Value("${DORIS_FE_HOST:doris-fe}") String host,
            @Value("${DORIS_QUERY_PORT:9030}") int port,
            @Value("${DORIS_READONLY_USER:idap_reader}") String user,
            @Value("${DORIS_READONLY_PASSWORD:reader_dev_pwd}") String password) {
        this.jdbcUrl = "jdbc:mysql://" + host + ":" + port + "/";
        this.user = user;
        this.password = password == null ? "" : password;
    }

    /**
     * 执行聚合检查 SQL，返回首行结果（total_count / pass_count）。
     * 连接失败 50300，SQL 错误 40000。
     */
    public Map<String, Object> executeCheck(String sql) {
        Properties props = new Properties();
        props.setProperty("user", user);
        props.setProperty("password", password);
        props.setProperty("connectTimeout", "5000");
        props.setProperty("socketTimeout", (CHECK_TIMEOUT_SECONDS + 5) * 1000 + "");
        props.setProperty("useSSL", "false");
        try (Connection conn = DriverManager.getConnection(jdbcUrl, props);
             Statement st = conn.createStatement()) {
            st.setQueryTimeout(CHECK_TIMEOUT_SECONDS);
            try (ResultSet rs = st.executeQuery(sql)) {
                if (!rs.next()) {
                    throw new BizException(ErrorCode.BAD_REQUEST, "检查 SQL 无返回行: " + sql);
                }
                Map<String, Object> row = new LinkedHashMap<>();
                ResultSetMetaData meta = rs.getMetaData();
                for (int i = 1; i <= meta.getColumnCount(); i++) {
                    row.put(meta.getColumnLabel(i).toLowerCase(), rs.getObject(i));
                }
                return row;
            }
        } catch (SQLException e) {
            String message = e.getMessage() == null ? "" : e.getMessage().toLowerCase();
            if (message.contains("communications link failure") || message.contains("connection refused")
                    || message.contains("unknown host")) {
                log.warn("Doris 检查连接失败: {}", e.getMessage());
                throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                        "Doris 不可达: " + e.getMessage(), e);
            }
            throw new BizException(ErrorCode.BAD_REQUEST, "质量检查 SQL 执行失败: " + e.getMessage(), e);
        }
    }
}
