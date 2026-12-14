"""MinIO（S3 兼容）对象存储封装：模型文件/特征文件上传下载。

- 端点与密钥全部来自环境变量（契约 §4）；
- 外部不可用时抛出 ServiceUnavailableError，由调用方决定降级（保留本地路径并明确标注），
  禁止伪造上传成功。
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

from . import env
from .exceptions import ServiceUnavailableError

logger = logging.getLogger(__name__)


def get_s3_client(connect_timeout: float = 3.0, retries: int = 0):
    """创建 boto3 S3 客户端（path-style 访问 MinIO）。"""
    try:
        import boto3
        from botocore.config import Config
    except ImportError as exc:  # pragma: no cover - 依赖缺失场景
        raise ServiceUnavailableError(f"boto3 未安装，无法访问对象存储: {exc}") from exc

    return boto3.client(
        "s3",
        endpoint_url=env.minio_endpoint(),
        aws_access_key_id=env.minio_access_key(),
        aws_secret_access_key=env.minio_secret_key(),
        region_name=env.minio_region(),
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            connect_timeout=connect_timeout,
            read_timeout=10.0,
            retries={"max_attempts": retries},
        ),
    )


def is_available() -> bool:
    """探测 MinIO 是否可达（list_buckets，短超时）。"""
    try:
        get_s3_client().list_buckets()
        return True
    except Exception as exc:
        logger.warning("MinIO 不可用: %s", exc)
        return False


def ensure_bucket(bucket: str | None = None) -> str:
    """确保桶存在（不存在则创建），返回桶名。"""
    bucket = bucket or env.model_bucket()
    client = get_s3_client()
    try:
        client.head_bucket(Bucket=bucket)
    except Exception:
        try:
            client.create_bucket(Bucket=bucket)
            logger.info("已创建对象存储桶: %s", bucket)
        except Exception as exc:
            raise ServiceUnavailableError(f"对象存储桶不可用且创建失败: {bucket}: {exc}") from exc
    return bucket


def upload_file(local_path: str, key: str, bucket: str | None = None) -> str:
    """上传单个文件，返回 s3:// URI。失败抛 ServiceUnavailableError。"""
    bucket = ensure_bucket(bucket)
    if not os.path.isfile(local_path):
        raise FileNotFoundError(f"待上传文件不存在: {local_path}")
    try:
        get_s3_client().upload_file(local_path, bucket, key)
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ServiceUnavailableError(f"上传对象存储失败: {local_path}: {exc}") from exc
    uri = f"s3://{bucket}/{key}"
    logger.info("已上传模型文件: %s -> %s", local_path, uri)
    return uri


def upload_directory(local_dir: str, key_prefix: str, bucket: str | None = None) -> str:
    """递归上传目录（模型 bundle），返回目录级 s3:// URI。"""
    bucket = ensure_bucket(bucket)
    local_dir = str(local_dir)
    if not os.path.isdir(local_dir):
        raise FileNotFoundError(f"待上传目录不存在: {local_dir}")
    client = get_s3_client()
    count = 0
    try:
        for root, _dirs, files in os.walk(local_dir):
            for fname in files:
                fpath = os.path.join(root, fname)
                rel = os.path.relpath(fpath, local_dir).replace(os.sep, "/")
                client.upload_file(fpath, bucket, f"{key_prefix.rstrip('/')}/{rel}")
                count += 1
    except Exception as exc:
        raise ServiceUnavailableError(f"上传目录到对象存储失败: {local_dir}: {exc}") from exc
    uri = f"s3://{bucket}/{key_prefix.rstrip('/')}/"
    logger.info("已上传目录(%d 个文件): %s -> %s", count, local_dir, uri)
    return uri


def parse_s3_uri(uri: str) -> tuple[str, str]:
    """解析 s3://bucket/key → (bucket, key)。"""
    if not uri.startswith("s3://"):
        raise ValueError(f"非法 S3 URI: {uri}")
    rest = uri[len("s3://"):]
    bucket, _, key = rest.partition("/")
    return bucket, key


def download_file(uri: str, local_path: str) -> str:
    """下载 s3:// 对象到本地路径（自动创建父目录），返回本地路径。"""
    bucket, key = parse_s3_uri(uri)
    Path(local_path).parent.mkdir(parents=True, exist_ok=True)
    try:
        get_s3_client().download_file(bucket, key, local_path)
    except Exception as exc:
        raise ServiceUnavailableError(f"从对象存储下载失败: {uri}: {exc}") from exc
    return local_path


def download_directory(uri: str, local_dir: str) -> str:
    """下载 s3:// 前缀下全部对象到本地目录，返回本地目录。"""
    bucket, prefix = parse_s3_uri(uri)
    client = get_s3_client()
    Path(local_dir).mkdir(parents=True, exist_ok=True)
    try:
        paginator = client.get_paginator("list_objects_v2")
        found = False
        for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
            for obj in page.get("Contents", []):
                found = True
                rel = obj["Key"][len(prefix):].lstrip("/")
                if not rel:
                    continue
                dest = os.path.join(local_dir, rel)
                Path(dest).parent.mkdir(parents=True, exist_ok=True)
                client.download_file(bucket, obj["Key"], dest)
        if not found:
            raise ServiceUnavailableError(f"对象存储前缀下无文件: {uri}")
    except ServiceUnavailableError:
        raise
    except Exception as exc:
        raise ServiceUnavailableError(f"从对象存储下载目录失败: {uri}: {exc}") from exc
    return local_dir
