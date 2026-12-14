package com.idap.batch.util;

import org.apache.spark.sql.SparkSession;

/**
 * SparkSession 工厂：统一注入 Iceberg JdbcCatalog + MinIO（S3FileIO / s3a）配置。
 * 与 lakehouse/catalog/spark-catalog.properties、sql/iceberg/01_catalog.sql 保持一致。
 * master 由 spark-submit 指定；本地调试可用 --spark.master local[*]。
 */
public final class SparkSessionFactory {

    private SparkSessionFactory() {
    }

    public static SparkSession create(String appName, ArgsUtil args) {
        String uri = args.get("iceberg.uri", "ICEBERG_CATALOG_URI",
                "jdbc:postgresql://postgres:5432/iceberg_catalog");
        String jdbcUser = args.get("iceberg.jdbc.user", "POSTGRES_USER", "idap");
        String jdbcPassword = args.get("iceberg.jdbc.password", "POSTGRES_PASSWORD", "idap_dev_pwd");
        String warehouse = args.get("iceberg.warehouse", "ICEBERG_WAREHOUSE", "s3://warehouse/");
        String s3Endpoint = args.get("s3.endpoint", "MINIO_ENDPOINT", "http://minio:9000");
        String s3AccessKey = args.get("s3.access.key", "AWS_ACCESS_KEY_ID", "minioadmin");
        String s3SecretKey = args.get("s3.secret.key", "AWS_SECRET_ACCESS_KEY", "minioadmin_dev_pwd");
        String s3PathStyle = args.get("s3.path.style", "S3_PATH_STYLE_ACCESS", "true");

        SparkSession.Builder builder = SparkSession.builder()
                .appName(appName)
                // Iceberg Catalog（JdbcCatalog + S3FileIO）
                .config("spark.sql.extensions", "org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions")
                .config("spark.sql.catalog.iceberg", "org.apache.iceberg.spark.SparkCatalog")
                .config("spark.sql.catalog.iceberg.catalog-impl", "org.apache.iceberg.jdbc.JdbcCatalog")
                .config("spark.sql.catalog.iceberg.uri", uri)
                .config("spark.sql.catalog.iceberg.jdbc.user", jdbcUser)
                .config("spark.sql.catalog.iceberg.jdbc.password", jdbcPassword)
                .config("spark.sql.catalog.iceberg.warehouse", warehouse)
                .config("spark.sql.catalog.iceberg.io-impl", "org.apache.iceberg.aws.s3.S3FileIO")
                .config("spark.sql.catalog.iceberg.s3.endpoint", s3Endpoint)
                .config("spark.sql.catalog.iceberg.s3.path-style-access", s3PathStyle)
                .config("spark.sql.catalog.iceberg.s3.access-key-id", s3AccessKey)
                .config("spark.sql.catalog.iceberg.s3.secret-access-key", s3SecretKey)
                // s3a（Parquet 特征输出等 Hadoop FS 路径）
                .config("spark.hadoop.fs.s3a.endpoint", s3Endpoint)
                .config("spark.hadoop.fs.s3a.access.key", s3AccessKey)
                .config("spark.hadoop.fs.s3a.secret.key", s3SecretKey)
                .config("spark.hadoop.fs.s3a.path.style.access", s3PathStyle)
                .config("spark.hadoop.fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem")
                .config("spark.hadoop.fs.s3a.aws.credentials.provider",
                        "org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider")
                // 与流式链路时间口径一致（UTC）；示例规模 shuffle 分区调小
                .config("spark.sql.session.timeZone", "UTC")
                .config("spark.sql.shuffle.partitions", "8");

        String master = args.get("spark.master", null);
        if (master != null) {
            builder.master(master);
        }
        return builder.getOrCreate();
    }
}
