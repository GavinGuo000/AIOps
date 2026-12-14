# ============================================================
# IDAP 前端镜像（契约 §12：node:20-alpine 构建 → nginx:1.25-alpine 运行）
# 构建：docker build -t idap-frontend ./frontend
# 运行：由 infrastructure/compose/compose.frontend.yml 编排（宿主机 3000 → 容器 80）
# ============================================================

# ---------- 构建阶段 ----------
FROM node:20-alpine AS build
WORKDIR /app
# 先拷贝依赖清单，利用镜像层缓存
COPY package.json ./
RUN npm install --no-audit --no-fund
# 拷贝源码并构建产物
COPY . .
RUN npm run build

# ---------- 运行阶段 ----------
FROM nginx:1.25-alpine
# SPA 静态资源 + nginx 配置（SPA fallback / /api 反代 backend:8080 / /health）
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
# 健康检查：命中 nginx 的 /health 端点
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/health || exit 1
CMD ["nginx", "-g", "daemon off;"]
