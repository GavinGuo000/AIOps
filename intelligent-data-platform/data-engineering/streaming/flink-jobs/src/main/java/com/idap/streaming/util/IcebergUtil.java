package com.idap.streaming.util;

import org.apache.hadoop.conf.Configuration;
import org.apache.iceberg.TableIdentifier;
import org.apache.iceberg.flink.CatalogLoader;
import org.apache.iceberg.flink.TableLoader;

import java.util.HashMap;
import java.util.Map;

/**
 * Iceberg JdbcCatalog / TableLoader 构建工具（Iceberg 1.5.2）。
 * 元数据：PostgreSQL iceberg_catalog 库；数据：MinIO s3://warehouse/（S3FileIO）。
 * 与 sql/iceberg/01_catalog.sql、lakehouse/catalog 配置保持一致。
 */
public final class IcebergUtil {

    private IcebergUtil() {
    }

    /** JdbcCatalog 属性（含 S3FileIO/MinIO 配置） */
    public static Map<String, String> catalogProperties(JobConfig cfg) {
        Map<String, String> props = new HashMap<>();
        props.put("uri", cfg.icebergUri());
        props.put("jdbc.user", cfg.icebergJdbcUser());
        props.put("jdbc.password", cfg.icebergJdbcPassword());
        props.put("warehouse", cfg.icebergWarehouse());
        props.put("s3.endpoint", cfg.s3Endpoint());
        props.put("s3.path-style-access", cfg.s3PathStyle());
        props.put("s3.access-key-id", cfg.s3AccessKey());
        props.put("s3.secret-access-key", cfg.s3SecretKey());
        return props;
    }

    /** 构建表加载器（catalog 名固定 iceberg_catalog，与 Flink SQL DDL 一致） */
    public static TableLoader tableLoader(JobConfig cfg, String database, String table) {
        Configuration hadoopConf = new Configuration();
        CatalogLoader catalogLoader = CatalogLoader.jdbc("iceberg_catalog", catalogProperties(cfg), hadoopConf);
        return TableLoader.fromCatalog(catalogLoader, TableIdentifier.of(database, table));
    }
}
