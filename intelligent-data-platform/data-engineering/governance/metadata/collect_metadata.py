#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""IDAP 元数据采集脚本（契约 §12.4）。

采集三类来源的库表字段元数据，写入 PG idap 库 de_metadata
（表结构见 sql/postgres/02_data_engineering.sql，后端 /governance/metadata 可查）：
  - MYSQL   ：mysql CLI 查 shop 库 information_schema.COLUMNS
  - DORIS   ：mysql CLI 查 Doris FE 9030 ads 库 information_schema.COLUMNS
  - ICEBERG ：spark-sql（JdbcCatalog + MinIO）SHOW TABLES / DESCRIBE TABLE，
              覆盖 ods/dwd/dim/dws/ads 命名空间

同步策略：按 (source_type, database_name, table_name) 全量刷新
（先删后插，事务内执行），synced_time 记录采集时间。

用法（运行环境容器内，需 mysql / spark-sql 客户端）：
  python3 collect_metadata.py                    # 采集全部来源
  python3 collect_metadata.py --sources mysql,doris
  python3 collect_metadata.py --dry-run          # 仅打印采集结果，不落库

环境变量（缺省为 dev 默认值，与 .env.example 一致）：
  POSTGRES_HOST/POSTGRES_PORT/POSTGRES_DB/POSTGRES_USER/POSTGRES_PASSWORD
  MYSQL_HOST/MYSQL_PORT/MYSQL_SHOP_DB/MYSQL_SHOP_USER/MYSQL_SHOP_PASSWORD
  DORIS_FE_HOST/DORIS_QUERY_PORT/DORIS_USER/DORIS_PASSWORD
  ICEBERG_WAREHOUSE/MINIO_ENDPOINT/MINIO_ROOT_USER/MINIO_ROOT_PASSWORD
  SPARK_MASTER（默认 local[2]）
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

import psycopg2

ICEBERG_NAMESPACES = ["ods", "dwd", "dim", "dws", "ads"]

_id_seq = 0


def next_id():
    """生成不冲突的 BIGINT ID：毫秒时间戳左移20位 + 进程内序列（< 2^63）。"""
    global _id_seq
    _id_seq += 1
    return (int(time.time() * 1000) << 20) | (_id_seq & 0xFFFFF)


def env(key, default):
    value = os.environ.get(key)
    return value if value not in (None, "") else default


def pg_config():
    return {
        "host": env("POSTGRES_HOST", "postgres"),
        "port": int(env("POSTGRES_PORT", "5432")),
        "dbname": env("POSTGRES_DB", "idap"),
        "user": env("POSTGRES_USER", "idap"),
        "password": env("POSTGRES_PASSWORD", "idap_dev_pwd"),
    }


def run_mysql_query(host, port, user, password, sql):
    """mysql CLI 执行查询，返回 tab 分隔文本。"""
    cmd = ["mysql", f"--host={host}", f"--port={port}", f"--user={user}"]
    if password:
        cmd.append(f"--password={password}")
    cmd += ["--batch", "--skip-column-names", "-e", sql]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"mysql CLI 执行失败: {proc.stderr.strip()[:500]}")
    return proc.stdout


def collect_mysql_like(source_type, host, port, user, password, database):
    """采集 MySQL/Doris 的 information_schema.COLUMNS（协议兼容）。"""
    sql = (
        "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, "
        "ORDINAL_POSITION, COLUMN_KEY, COLUMN_COMMENT "
        f"FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='{database}' "
        "ORDER BY TABLE_NAME, ORDINAL_POSITION"
    )
    output = run_mysql_query(host, port, user, password, sql)
    records = []
    for line in output.strip().splitlines():
        # COMMENT 放最后一列并限制切分次数，避免注释内特殊字符破坏解析
        parts = line.split("\t", 6)
        if len(parts) != 7:
            continue
        table_name, column_name, column_type, is_nullable, ordinal, column_key, comment = parts
        records.append({
            "source_type": source_type,
            "database_name": database,
            "table_name": table_name.strip(),
            "column_name": column_name.strip(),
            "column_type": column_type.strip(),
            "column_comment": comment.strip(),
            "is_primary_key": 1 if column_key.strip() in ("PRI", "UNI") else 0,
            "is_nullable": 1 if is_nullable.strip().upper() == "YES" else 0,
            "ordinal_position": int(ordinal) if ordinal.strip().isdigit() else None,
        })
    return records


def spark_sql_base_cmd():
    """spark-sql + Iceberg JdbcCatalog/MinIO 配置（与 SparkSessionFactory 一致）。"""
    cfg = pg_config()
    uri = f"jdbc:postgresql://{cfg['host']}:{cfg['port']}/iceberg_catalog"
    confs = {
        "spark.sql.extensions": "org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions",
        "spark.sql.catalog.iceberg": "org.apache.iceberg.spark.SparkCatalog",
        "spark.sql.catalog.iceberg.catalog-impl": "org.apache.iceberg.jdbc.JdbcCatalog",
        "spark.sql.catalog.iceberg.uri": uri,
        "spark.sql.catalog.iceberg.jdbc.user": cfg["user"],
        "spark.sql.catalog.iceberg.jdbc.password": cfg["password"],
        "spark.sql.catalog.iceberg.warehouse": env("ICEBERG_WAREHOUSE", "s3://warehouse/"),
        "spark.sql.catalog.iceberg.io-impl": "org.apache.iceberg.aws.s3.S3FileIO",
        "spark.sql.catalog.iceberg.s3.endpoint": env("MINIO_ENDPOINT", "http://minio:9000"),
        "spark.sql.catalog.iceberg.s3.path-style-access": "true",
        "spark.sql.catalog.iceberg.s3.access-key-id": env("MINIO_ROOT_USER", "minioadmin"),
        "spark.sql.catalog.iceberg.s3.secret-access-key": env("MINIO_ROOT_PASSWORD", "minioadmin_dev_pwd"),
        "spark.sql.session.timeZone": "UTC",
        "spark.sql.shuffle.partitions": "2",
        "spark.ui.enabled": "false",
    }
    cmd = ["spark-sql", "--master", env("SPARK_MASTER", "local[2]")]
    for key, value in confs.items():
        cmd += ["--conf", f"{key}={value}"]
    return cmd


def run_spark_script(script, use_stdin=False):
    """执行 spark-sql 脚本（-e 或 stdin），返回 stdout。"""
    cmd = spark_sql_base_cmd()
    if use_stdin:
        proc = subprocess.run(cmd, input=script, capture_output=True, text=True, timeout=1200)
    else:
        proc = subprocess.run(cmd + ["-e", script], capture_output=True, text=True, timeout=1200)
    if proc.returncode != 0:
        raise RuntimeError(f"spark-sql 执行失败: {proc.stderr.strip()[-500:]}")
    return proc.stdout


def collect_iceberg():
    """两阶段采集：SHOW TABLES 列表 → DESCRIBE 字段（单次会话批量执行，减少 JVM 启动）。"""
    # 阶段1：各命名空间表清单（SELECT 标记行用于归属解析）
    script = ""
    for ns in ICEBERG_NAMESPACES:
        script += f"SELECT '===NS=== {ns}';\nSHOW TABLES IN iceberg.{ns};\n"
    output = run_spark_script(script)
    tables = []
    current_ns = None
    for line in output.splitlines():
        line = line.rstrip()
        if line.startswith("===NS=== "):
            current_ns = line[len("===NS=== "):].strip()
            continue
        parts = line.split("\t")
        if current_ns and len(parts) >= 2 and parts[0].strip() == current_ns:
            tables.append((current_ns, parts[1].strip()))
    if not tables:
        raise RuntimeError("spark-sql 未发现任何 Iceberg 表（catalog 配置或建表是否完成？）")

    # 阶段2：逐表 DESCRIBE（stdin 批量执行）
    script = ""
    for ns, tbl in tables:
        script += f"SELECT '===TABLE=== {ns}.{tbl}';\nDESCRIBE TABLE iceberg.{ns}.{tbl};\n"
    output = run_spark_script(script, use_stdin=True)
    records = []
    current = None
    ordinal = 0
    in_partition = False
    for line in output.splitlines():
        line = line.rstrip()
        if line.startswith("===TABLE=== "):
            current = line[len("===TABLE=== "):].strip()
            ordinal = 0
            in_partition = False
            continue
        if current is None or not line:
            continue
        if line.startswith("# Partition") or line.startswith("# Detailed"):
            in_partition = True  # 分区信息段不计入字段
            continue
        if line.startswith("#") or in_partition:
            continue
        parts = line.split("\t")
        col_name = parts[0].strip()
        if not col_name:
            continue
        ordinal += 1
        ns, _, tbl = current.partition(".")
        records.append({
            "source_type": "ICEBERG",
            "database_name": ns,
            "table_name": tbl,
            "column_name": col_name,
            "column_type": parts[1].strip() if len(parts) > 1 else "",
            "column_comment": parts[2].strip() if len(parts) > 2 else "",
            # DESCRIBE 不提供主键/可空信息：主键登记见 de_iceberg_table，可空默认 1
            "is_primary_key": 0,
            "is_nullable": 1,
            "ordinal_position": ordinal,
        })
    return records


def sync_records(conn, records):
    """按 (source_type, database_name, table_name) 全量刷新 de_metadata。"""
    groups = {}
    for record in records:
        key = (record["source_type"], record["database_name"], record["table_name"])
        groups.setdefault(key, []).append(record)
    with conn.cursor() as cur:
        for (source_type, database_name, table_name), rows in groups.items():
            cur.execute(
                "DELETE FROM de_metadata WHERE source_type = %s AND database_name = %s AND table_name = %s",
                (source_type, database_name, table_name),
            )
            for row in rows:
                cur.execute(
                    """INSERT INTO de_metadata
                       (id, source_type, database_name, table_name, column_name, column_type,
                        column_comment, is_primary_key, is_nullable, ordinal_position, synced_time)
                       VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())""",
                    (next_id(), row["source_type"], row["database_name"], row["table_name"],
                     row["column_name"], row["column_type"], row["column_comment"],
                     row["is_primary_key"], row["is_nullable"], row["ordinal_position"]),
                )
            conn.commit()
            print(f"[metadata] 同步 {source_type} {database_name}.{table_name}：{len(rows)} 个字段")
    return len(groups)


def main():
    parser = argparse.ArgumentParser(description="IDAP 元数据采集（MySQL/Doris/Iceberg → de_metadata）")
    parser.add_argument("--sources", default="mysql,doris,iceberg",
                        help="逗号分隔来源：mysql,doris,iceberg（默认全部）")
    parser.add_argument("--dry-run", action="store_true", help="仅打印采集结果，不落库")
    args = parser.parse_args()
    sources = {s.strip().lower() for s in args.sources.split(",") if s.strip()}

    records = []
    errors = []
    if "mysql" in sources:
        try:
            records += collect_mysql_like(
                "MYSQL", env("MYSQL_HOST", "mysql"), env("MYSQL_PORT", "3306"),
                env("MYSQL_SHOP_USER", "shop"), env("MYSQL_SHOP_PASSWORD", "shop_dev_pwd"),
                env("MYSQL_SHOP_DB", "shop"))
        except Exception as exc:
            errors.append(f"MYSQL: {exc}")
    if "doris" in sources:
        try:
            records += collect_mysql_like(
                "DORIS", env("DORIS_FE_HOST", "doris-fe"), env("DORIS_QUERY_PORT", "9030"),
                env("DORIS_USER", "root"), env("DORIS_PASSWORD", ""), "ads")
        except Exception as exc:
            errors.append(f"DORIS: {exc}")
    if "iceberg" in sources:
        try:
            records += collect_iceberg()
        except Exception as exc:
            errors.append(f"ICEBERG: {exc}")

    for error in errors:
        print(f"[metadata] 来源采集失败（降级跳过）：{error}", file=sys.stderr)

    if args.dry_run:
        for row in records:
            print(f"[dry-run] {row['source_type']} {row['database_name']}.{row['table_name']} "
                  f"{row['column_name']} {row['column_type']} nullable={row['is_nullable']}")
        print(f"[metadata] dry-run 共 {len(records)} 条字段记录")
        return 1 if errors and not records else 0

    if not records:
        print("[metadata] 未采集到任何元数据，退出", file=sys.stderr)
        return 1

    conn = psycopg2.connect(**pg_config())
    try:
        table_count = sync_records(conn, records)
    finally:
        conn.close()
    print(f"[metadata] 完成：{table_count} 张表 / {len(records)} 个字段")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())