package com.idap.datasource.client;

import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.datasource.entity.DeDatasource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Properties;

/**
 * JDBC 连接工厂（契约 §9：DriverManager 直连 MySQL/PostgreSQL，Doris 走 MySQL 协议）。
 * 独立组件便于单元测试 mock，不依赖真实数据库。
 */
@Component
public class JdbcConnectionFactory {

    /** 连接超时（秒） */
    private static final int LOGIN_TIMEOUT_SECONDS = 5;

    /**
     * 创建连接（短超时，失败抛 SQLException 由调用方处理）。
     */
    public Connection create(DeDatasource ds) throws SQLException {
        DriverManager.setLoginTimeout(LOGIN_TIMEOUT_SECONDS);
        Properties props = new Properties();
        if (StringUtils.hasText(ds.getUsername())) {
            props.setProperty("user", ds.getUsername());
        }
        if (ds.getPassword() != null) {
            props.setProperty("password", ds.getPassword());
        }
        return DriverManager.getConnection(buildJdbcUrl(ds), props);
    }

    /**
     * 组装 JDBC URL（附加连接/读取超时参数，避免不可达时长阻塞）。
     */
    public String buildJdbcUrl(DeDatasource ds) {
        String type = ds.getType() == null ? "" : ds.getType().toUpperCase();
        String db = StringUtils.hasText(ds.getDatabaseName()) ? "/" + ds.getDatabaseName() : "";
        String params = ds.getJdbcParams();
        return switch (type) {
            case "MYSQL", "DORIS" -> {
                String extra = StringUtils.hasText(params) ? params
                        : "useSSL=false&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true";
                yield "jdbc:mysql://" + ds.getHost() + ":" + ds.getPort() + db
                        + "?" + extra + "&connectTimeout=5000&socketTimeout=15000";
            }
            case "POSTGRESQL" -> {
                String extra = StringUtils.hasText(params) ? params + "&" : "";
                yield "jdbc:postgresql://" + ds.getHost() + ":" + ds.getPort() + db
                        + "?" + extra + "loginTimeout=5&socketTimeout=15";
            }
            default -> throw new BizException(ErrorCode.BAD_REQUEST, "不支持的数据源类型: " + ds.getType());
        };
    }
}
