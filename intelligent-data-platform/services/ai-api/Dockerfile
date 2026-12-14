# ai-api 镜像（构建上下文 = 仓库根 intelligent-data-platform/）
# 构建：docker build -f services/ai-api/Dockerfile -t idap/ai-api:1.0.0 .
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# 非 root 运行
RUN groupadd -r idap && useradd -r -g idap -d /app idap

# ai-platform 库以源码加载（目录名含连字符，不能 pip 安装）：
# app/__init__.py 按 AI_PLATFORM_ROOT 把库根加入 sys.path
COPY ai-platform /app/ai-platform
COPY services/ai-api/requirements.txt /app/requirements.txt
RUN pip install -r /app/requirements.txt

COPY services/ai-api/app /app/services/ai-api/app

ENV AI_PLATFORM_ROOT=/app/ai-platform \
    PYTHONPATH=/app/services/ai-api \
    UPLOAD_DIR=/tmp/idap-uploads

RUN mkdir -p /tmp/idap-uploads && chown -R idap:idap /app /tmp/idap-uploads
USER idap

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request,sys; r=urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3); sys.exit(0 if r.status==200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]