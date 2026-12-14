package com.idap.serving.client;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.serving.dto.ColumnVO;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.dto.TableVO;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;

/**
 * Doris FE MySQL 协议 JDBC 客户端（契约 §8：jdbc:mysql://doris-fe:9030，查询用只读账号
 * DORIS_READONLY_USER/DORIS_READONLY_PASSWORD）。
 * 独立组件便于单元测试 mock，不依赖真实 Doris。
 */
@Slf4j
@Component
public class DorisJdbcClient {

    /** 连接超时（毫秒） */
    private static final int CONNECT_TIMEOUT_MS = 5000;

    /** Socket 超时（毫秒，兜底防长挂起） */
    private static final int SOCKET_TIMEOUT_MS = 300_000;

    private final String host;

    private final int queryPort;

    private final String readonlyUser;

    private final String readonlyPassword;

    public DorisJdbcClient(
            @Value("${DORIS_FE_HOST:doris-fe}") String host,
            @Value("${DORIS_QUERY_PORT:9030}") int queryPort,
            @Value("${DORIS_READONLY_USER:idap_reader}") String readonlyUser,
            @Value("${DORIS_READONLY_PASSWORD:reader_dev_pwd}") String readonlyPassword) {
        this.host = host;
        this.queryPort = queryPort;
        this.readonlyUser = readonlyUser;
        this.readonlyPassword = readonlyPassword;
    }

    /** 数据库列表（SHOW DATABASES，过滤系统库） */
    public List<String> listDatabases() {
        return querySingleColumnStrings("SHOW DATABASES", 1).stream()
                .filter(name -> !name.equals("information_schema") && !name.equals("__internal_schema"))
                .toList();
    }

    /** 库下表列表（SHOW TABLES） */
    public List<TableVO> listTables(String database) {
        String db = requireIdentifier(database, "database");
        List<String> names = querySingleColumnStrings("SHOW TABLES FROM `" + db + "`", 1);
        List<TableVO> tables = new ArrayList<>();
        for (String name : names) {
            tables.add(new TableVO(name, db, null));
        }
        return tables;
    }

    /** 表结构（information_schema.columns，Doris 2.x 支持） */
    public List<ColumnVO> tableSchema(String database, String table) {
        String db = requireIdentifier(database, "database");
        String tb = requireIdentifier(table, "table");
        String sql = "SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_COMMENT "
                + "FROM information_schema.columns WHERE TABLE_SCHEMA = '" + db
                + "' AND TABLE_NAME = '" + tb + "' ORDER BY ORDINAL_POSITION";
        List<ColumnVO> columns = new ArrayList<>();
        try (Connection conn = open(null);
             Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                ColumnVO vo = new ColumnVO();
                vo.setName(rs.getString("COLUMN_NAME"));
                vo.setType(rs.getString("DATA_TYPE"));
                vo.setNullable("YES".equalsIgnoreCase(rs.getString("IS_NULLABLE")));
                vo.setPrimaryKey(StringUtils.hasText(rs.getString("COLUMN_KEY")));
                vo.setComment(rs.getString("COLUMN_COMMENT"));
                columns.add(vo);
            }
        } catch (SQLException e) {
            throw unavailable("Doris 表结构查询失败", e);
        }
        return columns;
    }

    /**
     * 执行只读查询：setQueryTimeout + setMaxRows 双保险（契约 §8 强制超时/LIMIT）。
     * 调用方已通过 ReadOnlySqlValidator 校验，本方法不再重复校验。
     */
    public QueryResultVO execute(String sql, String database, int maxRows, int timeoutSeconds) {
        long start = System.currentTimeMillis();
        QueryResultVO result = new QueryResultVO();
        try (Connection conn = open(database);
             Statement st = conn.createStatement()) {
            st.setQueryTimeout(timeoutSeconds);
            st.setMaxRows(maxRows);
            try (ResultSet rs = st.executeQuery(sql)) {
                ResultSetMetaData meta = rs.getMetaData();
                int columnCount = meta.getColumnCount();
                List<String> columns = new ArrayList<>(columnCount);
                for (int i = 1; i <= columnCount; i++) {
                    columns.add(meta.getColumnLabel(i));
                }
                List<List<Object>> rows = new ArrayList<>();
                while (rs.next()) {
                    List<Object> row = new ArrayList<>(columnCount);
                    for (int i = 1; i <= columnCount; i++) {
                        row.add(normalizeValue(rs.getObject(i)));
                    }
                    rows.add(row);
                }
                result.setColumns(columns);
                result.setRows(rows);
                result.setRowCount(rows.size());
            }
        } catch (SQLException e) {
            // 超时（Doris 侧 QueryTimeoutException / MySQL 错误码）与其他 SQL 错误统一业务异常
            if (isTimeout(e)) {
                throw new BizException(ErrorCode.BAD_REQUEST,
                        "查询超时（" + timeoutSeconds + "s），请缩小扫描范围", e);
            }
            throw new BizException(ErrorCode.BAD_REQUEST, "Doris 查询失败: " + e.getMessage(), e);
        }
        result.setCostMs(System.currentTimeMillis() - start);
        return result;
    }

    /** 打开只读连接（database 为空连默认库；附加短连接超时参数） */
    private Connection open(String database) throws SQLException {
        Properties props = new Properties();
        props.setProperty("user", readonlyUser);
        props.setProperty("password", readonlyPassword == null ? "" : readonlyPassword);
        props.setProperty("connectTimeout", String.valueOf(CONNECT_TIMEOUT_MS));
        props.setProperty("socketTimeout", String.valueOf(SOCKET_TIMEOUT_MS));
        props.setProperty("useSSL", "false");
        props.setProperty("allowPublicKeyRetrieval", "true");
        String url = "jdbc:mysql://" + host + ":" + queryPort + "/"
                + (StringUtils.hasText(database) ? database : "");
        return DriverManager.getConnection(url, props);
    }

    /** 单列字符串结果查询（SHOW DATABASES/TABLES） */
    private List<String> querySingleColumnStrings(String sql, int columnIndex) {
        List<String> values = new ArrayList<>();
        try (Connection conn = open(null);
             Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                values.add(rs.getString(columnIndex));
            }
        } catch (SQLException e) {
            throw unavailable("Doris 元数据查询失败", e);
        }
        return values;
    }

    /** 连接类失败统一 50300（契约 §5 服务未连接） */
    private BizException unavailable(String action, SQLException e) {
        log.warn("{}: {}", action, e.getMessage());
        return new BizException(ErrorCode.SERVICE_UNAVAILABLE, action + ": " + e.getMessage(), e);
    }

    /** JDBC 值 → JSON 友好类型（时间/大数转字符串，避免序列化歧义） */
    private Object normalizeValue(Object value) {
        if (value == null || value instanceof Number || value instanceof String || value instanceof Boolean) {
            return value;
        }
        return value.toString();
    }

    /** MySQL 驱动超时错误特征：SQLState 'HY000' + error code 3024（query exceeded timeout）或 communications link failure */
    private boolean isTimeout(SQLException e) {
        String message = e.getMessage() == null ? "" : e.getMessage().toLowerCase();
        return message.contains("timeout") || message.contains("query exceeded")
                || message.contains("communications link failure");
    }

    /** 库/表名白名单校验（防标识符注入） */
    private String requireIdentifier(String value, String field) {
        if (!StringUtils.hasText(value) || !value.matches("[A-Za-z0-9_]+")) {
            throw new BizException(ErrorCode.BAD_REQUEST, "非法的 " + field + " 名称: " + value);
        }
        return value;
    }
}
