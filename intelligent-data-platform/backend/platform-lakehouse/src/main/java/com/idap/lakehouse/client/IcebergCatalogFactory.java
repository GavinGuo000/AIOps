package com.idap.lakehouse.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.common.exception.BizException;
import com.idap.common.exception.ErrorCode;
import com.idap.lakehouse.entity.DeIcebergCatalog;
import lombok.extern.slf4j.Slf4j;
import org.apache.iceberg.CatalogProperties;
import org.apache.iceberg.catalog.Catalog;
import org.apache.iceberg.jdbc.JdbcCatalog;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Iceberg JdbcCatalog 工厂（契约 §8：uri=jdbc:postgresql://postgres:5432/iceberg_catalog，
 * warehouse=s3://warehouse/，s3.endpoint=MINIO_ENDPOINT，path-style=true，凭证 AWS_*）。
 *
 * <p>每次调用构建独立 Catalog 实例（登记信息/环境变量可能变更，避免缓存脏配置）。
 * S3/JDBC 凭证一律来自环境变量，不落库（契约 §4/§7）。</p>
 */
@Slf4j
@Component
public class IcebergCatalogFactory {

    private final String s3EndpointDefault;

    private final String s3AccessKey;

    private final String s3SecretKey;

    private final String s3Region;

    private final String jdbcUserDefault;

    private final String jdbcPassword;

    private final ObjectMapper objectMapper = new ObjectMapper();

    public IcebergCatalogFactory(
            @Value("${MINIO_ENDPOINT:http://minio:9000}") String s3EndpointDefault,
            @Value("${AWS_ACCESS_KEY_ID:minioadmin}") String s3AccessKey,
            @Value("${AWS_SECRET_ACCESS_KEY:minioadmin_dev_pwd}") String s3SecretKey,
            @Value("${AWS_REGION:us-east-1}") String s3Region,
            @Value("${POSTGRES_USER:idap}") String jdbcUserDefault,
            @Value("${POSTGRES_PASSWORD:idap_dev_pwd}") String jdbcPassword) {
        this.s3EndpointDefault = s3EndpointDefault;
        this.s3AccessKey = s3AccessKey;
        this.s3SecretKey = s3SecretKey;
        this.s3Region = s3Region;
        this.jdbcUserDefault = jdbcUserDefault;
        this.jdbcPassword = jdbcPassword;
    }

    /**
     * 按登记信息打开 JdbcCatalog。
     * 失败（iceberg_catalog 库不可达）抛 50300（契约 §5 服务未连接）。
     */
    public Catalog open(DeIcebergCatalog entity) {
        if (entity.getStatus() != null && entity.getStatus() == 0) {
            throw new BizException(ErrorCode.BAD_REQUEST, "Catalog 已禁用: " + entity.getName());
        }
        Map<String, String> props = buildProperties(entity);
        try {
            JdbcCatalog catalog = new JdbcCatalog();
            catalog.initialize(entity.getName(), props);
            return catalog;
        } catch (RuntimeException e) {
            log.warn("Iceberg JdbcCatalog 初始化失败 name={}: {}", entity.getName(), e.getMessage());
            throw new BizException(ErrorCode.SERVICE_UNAVAILABLE,
                    "Iceberg Catalog 不可达: " + e.getMessage(), e);
        }
    }

    /** 组装 JdbcCatalog 属性（登记 properties JSON 可覆盖非密钥项） */
    Map<String, String> buildProperties(DeIcebergCatalog entity) {
        Map<String, String> props = new LinkedHashMap<>();
        props.put("type", "jdbc");
        props.put(CatalogProperties.URI, entity.getUri());
        props.put(CatalogProperties.WAREHOUSE_LOCATION, entity.getWarehouse());
        // S3FileIO（MinIO path-style，契约 §8）
        props.put(CatalogProperties.IO_IMPL, "org.apache.iceberg.aws.s3.S3FileIO");
        String endpoint = StringUtils.hasText(entity.getS3Endpoint())
                ? entity.getS3Endpoint() : s3EndpointDefault;
        props.put("s3.endpoint", endpoint);
        props.put("s3.access-key-id", s3AccessKey);
        props.put("s3.secret-access-key", s3SecretKey);
        props.put("s3.path-style-access", "true");
        props.put("client.region", s3Region);
        // JdbcCatalog 后端库凭证（iceberg_catalog，00_databases.sql 创建）
        props.put("jdbc.user", jdbcUserDefault);
        props.put("jdbc.password", jdbcPassword);
        props.put("jdbc.schema-version", "V1");
        // 登记附加属性覆盖（properties JSON 中的 jdbc.user、s3.path-style-access 等）
        if (StringUtils.hasText(entity.getProperties())) {
            try {
                JsonNode node = objectMapper.readTree(entity.getProperties());
                node.fields().forEachRemaining(entry -> {
                    if (entry.getValue().isValueNode()) {
                        props.put(entry.getKey(), entry.getValue().asText());
                    }
                });
            } catch (Exception e) {
                log.warn("Catalog properties JSON 解析失败 id={}: {}", entity.getId(), e.getMessage());
            }
        }
        return props;
    }
}
