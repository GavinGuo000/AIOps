#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""IDAP 数据质量检查脚本（契约 §12.3）。

读取 rules.yaml，按规则类型生成检查 SQL：
  - engine=doris   ：经 mysql CLI 查询 Doris FE 9030（--batch --skip-column-names）
  - engine=iceberg ：经 spark-sql 查询 Iceberg JdbcCatalog（catalog 配置与
                     batch/spark SparkSessionFactory 一致）
结果写入 PG idap 库 de_quality_result（规则自动登记到 de_quality_rule，
表结构见 sql/postgres/02_data_engineering.sql）。

阻断策略：severity=ERROR 的规则失败（或执行异常）→ 进程 exit 2，
调度/后端据此阻断下游；WARN 仅记录告警，exit 0。

用法（运行环境容器内，需 mysql / spark-sql 客户端）：
  python3 run_quality.py                     # 执行全部启用规则
  python3 run_quality.py --dry-run           # 仅打印生成的 SQL，不执行不落库
  python3 run_quality.py --engine doris      # 只执行指定引擎的规则
  python3 run_quality.py --rules /path/rules.yaml

环境变量（缺省为 dev 默认值，与 .env.example 一致）：
  POSTGRES_HOST/POSTGRES_PORT/POSTGRES_DB/POSTGRES_USER/POSTGRES_PASSWORD
  DORIS_FE_HOST/DORIS_QUERY_PORT/DORIS_USER/DORIS_PASSWORD
  ICEBERG_WAREHOUSE/MINIO_ENDPOINT/MINIO_ROOT_USER/MINIO_ROOT_PASSWORD
  SPARK_MASTER（默认 local[2]）
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import psycopg2
import yaml

RULE_TYPES = {"NOT_NULL", "UNIQUE", "GREATER_THAN", "LESS_THAN", "RANGE", "REGEX", "TIMELINESS"}
SEVERITIES = {"ERROR", "WARN"}
ENGINES = {"doris", "iceberg"}

# 进程内自增序列，与毫秒时间戳组合生成 BIGINT 主键（后端雪花 ID 之外的脚本侧生成策略）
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


def doris_config():
    return {
        "host": env("DORIS_FE_HOST", "doris-fe"),
        "port": env("DORIS_QUERY_PORT", "9030"),
        "user": env("DORIS_USER", "root"),
        "password": env("DORIS_PASSWORD", ""),
    }


def sql_literal(value):
    """SQL 字面量：数值直出，字符串单引号转义。"""
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def full_table_name(rule):
    """Iceberg 规则自动加 catalog 前缀；Doris 规则表名已含库名。"""
    if rule["engine"] == "iceberg":
        return "iceberg." + rule["table"]
    return rule["table"]


def violation_expr(rule):
    """生成"违规行"布尔表达式（口径见 rules.yaml 头部注释）。"""
    col = rule["column"]
    rule_type = rule["type"]
    value = rule.get("value")
    engine = rule["engine"]
    if rule_type == "NOT_NULL":
        return f"{col} IS NULL"
    if rule_type == "GREATER_THAN":
        return f"{col} IS NOT NULL AND {col} <= {sql_literal(value)}"
    if rule_type == "LESS_THAN":
        return f"{col} IS NOT NULL AND {col} >= {sql_literal(value)}"
    if rule_type == "RANGE":
        lo, hi = value
        return f"{col} IS NOT NULL AND ({col} < {sql_literal(lo)} OR {col} > {sql_literal(hi)})"
    if rule_type == "REGEX":
        pattern = sql_literal(value)
        if engine == "doris":
            return f"{col} IS NOT NULL AND {col} NOT REGEXP {pattern}"
        return f"{col} IS NOT NULL AND NOT {col} RLIKE {pattern}"
    if rule_type == "TIMELINESS":
        minutes = int(value)
        if engine == "doris":
            return f"{col} > DATE_ADD(NOW(), INTERVAL {minutes} MINUTE)"
        return f"{col} > current_timestamp() + INTERVAL {minutes} MINUTES"
    raise ValueError(f"未知规则类型: {rule_type}")


def build_sql(rule):
    """生成检查 SQL：返回 (sql, 是否UNIQUE口径)。"""
    table = full_table_name(rule)
    if rule["type"] == "UNIQUE":
        return f"SELECT COUNT(*), COUNT(DISTINCT {rule['column']}) FROM {table}", True
    expr = violation_expr(rule)
    return f"SELECT COUNT(*), SUM(CASE WHEN {expr} THEN 1 ELSE 0 END) FROM {table}", False


def run_doris_sql(sql):
    """mysql CLI 查询 Doris（MySQL 协议 9030）。"""
    cfg = doris_config()
    cmd = ["mysql", f"--host={cfg['host']}", f"--port={cfg['port']}", f"--user={cfg['user']}"]
    if cfg["password"]:
        cmd.append(f"--password={cfg['password']}")
    cmd += ["--batch", "--skip-column-names", "-e", sql]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        raise RuntimeError(f"mysql CLI 执行失败: {proc.stderr.strip()[:500]}")
    return proc.stdout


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


def run_spark_sql(sql):
    """spark-sql 查询 Iceberg；stdout 可能混入日志，取最后一个 数字\\t数字 行。"""
    cmd = spark_sql_base_cmd() + ["-e", sql]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=600)
    if proc.returncode != 0:
        raise RuntimeError(f"spark-sql 执行失败: {proc.stderr.strip()[-500:]}")
    for line in reversed(proc.stdout.splitlines()):
        if re.fullmatch(r"\d+\t\d+", line.strip()):
            return line
    raise RuntimeError(f"spark-sql 结果无法解析: {proc.stdout[-500:]}")


def parse_two_counts(output):
    """解析两列计数结果；空表时 SUM 为 NULL，按 0 处理。"""
    for line in output.strip().splitlines():
        parts = line.split("\t")
        if len(parts) != 2:
            continue
        left, right = parts[0].strip(), parts[1].strip()
        if left.isdigit() and (right.isdigit() or right in ("NULL", "\\N")):
            return int(left), 0 if right in ("NULL", "\\N") else int(right)
    raise RuntimeError(f"计数结果无法解析: {output[-500:]}")


def execute_rule(rule):
    """执行单条规则，返回 (total, failed, sql)。"""
    sql, is_unique = build_sql(rule)
    output = run_doris_sql(sql) if rule["engine"] == "doris" else run_spark_sql(sql)
    total, second = parse_two_counts(output)
    failed = total - second if is_unique else second
    return total, failed, sql


def validate_rule(rule):
    """规则结构校验，非法直接报错退出。"""
    for field in ("name", "table", "type", "engine"):
        if not rule.get(field):
            raise ValueError(f"规则缺少字段 {field}: {rule}")
    if rule["type"] not in RULE_TYPES:
        raise ValueError(f"规则 {rule['name']} 类型非法: {rule['type']}")
    if rule["engine"] not in ENGINES:
        raise ValueError(f"规则 {rule['name']} engine 非法: {rule['engine']}")
    if rule.get("severity", "WARN") not in SEVERITIES:
        raise ValueError(f"规则 {rule['name']} severity 非法: {rule.get('severity')}")
    if rule["type"] != "NOT_NULL" and not rule.get("column"):
        raise ValueError(f"规则 {rule['name']} 缺少 column")
    if rule["type"] in ("GREATER_THAN", "LESS_THAN", "REGEX", "TIMELINESS") and rule.get("value") is None:
        raise ValueError(f"规则 {rule['name']} 缺少 value")
    if rule["type"] == "RANGE":
        value = rule.get("value")
        if not isinstance(value, list) or len(value) != 2:
            raise ValueError(f"规则 {rule['name']} RANGE value 必须为 [下限, 上限]")


def ensure_rule_registered(conn, rule):
    """规则登记到 de_quality_rule（按 name 幂等），返回 rule_id。"""
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM de_quality_rule WHERE name = %s AND deleted = 0", (rule["name"],))
        row = cur.fetchone()
        if row:
            return row[0]
        rule_id = next_id()
        database_name, _, table_name = rule["table"].partition(".")
        value = rule.get("value")
        cur.execute(
            """INSERT INTO de_quality_rule
               (id, name, rule_type, severity, target_type, database_name, table_name,
                column_name, rule_expression, enabled, description)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1, %s)""",
            (rule_id, rule["name"], rule["type"], rule.get("severity", "WARN"),
             rule["engine"].upper(), database_name, table_name, rule.get("column"),
             json.dumps(value, ensure_ascii=False) if value is not None else None,
             rule.get("description", "YAML 规则自动登记")),
        )
        return rule_id


def save_result(conn, rule, rule_id, total, failed, status, detail):
    """检查结果写入 de_quality_result。"""
    pass_count = total - failed
    pass_rate = round(pass_count * 100.0 / total, 2) if total > 0 else 100.00
    with conn.cursor() as cur:
        cur.execute(
            """INSERT INTO de_quality_result
               (id, rule_id, rule_name, target_table, total_count, pass_count,
                fail_count, pass_rate, status, detail_json)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
            (next_id(), rule_id, rule["name"], rule["table"], total, pass_count,
             failed, pass_rate, status, json.dumps(detail, ensure_ascii=False)),
        )


def main():
    parser = argparse.ArgumentParser(description="IDAP 数据质量检查（rules.yaml → de_quality_result）")
    parser.add_argument("--rules", default=str(Path(__file__).resolve().parent / "rules.yaml"),
                        help="规则文件路径（默认同目录 rules.yaml）")
    parser.add_argument("--engine", choices=sorted(ENGINES), default=None,
                        help="只执行指定引擎的规则")
    parser.add_argument("--dry-run", action="store_true",
                        help="仅打印生成的 SQL，不执行、不落库")
    args = parser.parse_args()

    content = Path(args.rules).read_text(encoding="utf-8")
    rules = (yaml.safe_load(content) or {}).get("rules") or []
    for rule in rules:
        validate_rule(rule)
    selected = [r for r in rules if r.get("enabled", True)
                and (args.engine is None or r["engine"] == args.engine)]
    print(f"[quality] 规则文件={args.rules} 启用={len(selected)}/{len(rules)} dry_run={args.dry_run}")

    if args.dry_run:
        for rule in selected:
            sql, _ = build_sql(rule)
            print(f"-- [{rule['engine']}] {rule['name']} ({rule['type']}, {rule.get('severity', 'WARN')})")
            print(sql + ";")
        return 0

    blocked = False
    conn = psycopg2.connect(**pg_config())
    try:
        for rule in selected:
            severity = rule.get("severity", "WARN")
            try:
                total, failed, sql = execute_rule(rule)
                status = "PASS" if failed == 0 else ("FAIL" if severity == "ERROR" else "WARN")
                detail = {"engine": rule["engine"], "type": rule["type"],
                          "value": rule.get("value"), "sql": sql}
                print(f"[quality] [{status}] {rule['name']} total={total} failed={failed}")
                if failed > 0 and severity == "ERROR":
                    blocked = True
                rule_id = ensure_rule_registered(conn, rule)
                save_result(conn, rule, rule_id, total, failed, status, detail)
            except Exception as exc:  # 执行异常同样记录；ERROR 视为阻断
                status = "FAIL" if severity == "ERROR" else "WARN"
                detail = {"engine": rule["engine"], "type": rule["type"], "error": str(exc)[:1000]}
                print(f"[quality] [{status}] {rule['name']} 执行异常: {exc}", file=sys.stderr)
                if severity == "ERROR":
                    blocked = True
                rule_id = ensure_rule_registered(conn, rule)
                save_result(conn, rule, rule_id, 0, 0, status, detail)
            conn.commit()
    finally:
        conn.close()

    if blocked:
        print("[quality] 存在 ERROR 级失败，阻断下游（exit 2）", file=sys.stderr)
        return 2
    print("[quality] 全部通过或仅 WARN 告警（exit 0）")
    return 0


if __name__ == "__main__":
    sys.exit(main())