# model-serving 镜像（构建上下文 = 仓库根 intelligent-data-platform/）
# 构建：docker build -f services/model-serving/Dockerfile -t idap/model-serving:1.0.0 .
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# 非 root 运行
RUN groupadd -r idap && useradd -r -g idap -d /app idap

# 先装 CPU 版 torch（避免 PyPI 默认 CUDA 轮子），再装其余依赖与 ml-platform 库
COPY ml-platform /app/ml-platform
COPY services/model-serving/requirements.txt /app/requirements.txt
RUN pip install torch==2.2.1 --index-url https://download.pytorch.org/whl/cpu \
    && pip install -r /app/requirements.txt \
    && pip install --no-deps /app/ml-platform

COPY services/model-serving/app /app/app

RUN mkdir -p /app/data/ml/model-cache /app/data/ml/models \
    && chown -R idap:idap /app
USER idap

EXPOSE 8003

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request,sys; r=urllib.request.urlopen('http://127.0.0.1:8003/health', timeout=3); sys.exit(0 if r.status==200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8003"]