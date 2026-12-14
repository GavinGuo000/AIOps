/**
 * axios 统一客户端（契约 §5 响应解包 / §6 认证）
 * - 请求拦截：注入 Bearer token
 * - 响应拦截：解包 R<T>，code!=200 抛 BizError 并 message.error；401 清 token 跳登录
 */
import axios, { AxiosError } from 'axios';
import type { AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';
import { message } from 'antd';
import { useAuthStore } from '@/stores/auth';
import { redirectToLogin } from '@/utils/navigation';
import type { R } from '@/types/api';

/** 业务错误：携带契约错误码与 traceId，便于页面差异化处理 */
export class BizError extends Error {
  code: number;
  traceId?: string;

  constructor(code: number, msg: string, traceId?: string) {
    super(msg);
    this.name = 'BizError';
    this.code = code;
    this.traceId = traceId;
  }
}

const client = axios.create({
  // 契约 §5：统一前缀 /api/v1；开发由 vite 代理、生产由 nginx 反代到 backend:8080
  baseURL: '/api/v1',
  timeout: 30000,
});

// 请求拦截：注入认证头
client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/** 401 统一处理：清空本地认证态并跳转登录页 */
function handleUnauthorized(): void {
  useAuthStore.getState().clearAuth();
  redirectToLogin();
}

// 响应拦截：解包 R<T>
client.interceptors.response.use(
  (response) => {
    const body = response.data as R<unknown> | unknown;
    // 非 R 包装（如文件流）直接透传
    if (!body || typeof body !== 'object' || typeof (body as R<unknown>).code !== 'number') {
      return body;
    }
    const r = body as R<unknown>;
    if (r.code === 200) {
      return r.data;
    }
    if (r.code === 40100) {
      handleUnauthorized();
      return Promise.reject(new BizError(r.code, r.message || '登录已过期，请重新登录', r.traceId));
    }
    const msg = r.message || `请求失败（错误码 ${r.code}）`;
    message.error(msg);
    return Promise.reject(new BizError(r.code, msg, r.traceId));
  },
  (error: AxiosError<R<unknown>>) => {
    const status = error.response?.status;
    const body = error.response?.data;
    // HTTP 401 或业务码 40100：清 token 跳登录
    if (status === 401 || body?.code === 40100) {
      handleUnauthorized();
      return Promise.reject(
        new BizError(40100, body?.message || '登录已过期，请重新登录', body?.traceId),
      );
    }
    let msg: string;
    if (body?.message) {
      msg = body.message;
    } else if (status === 403 || body?.code === 40300) {
      msg = '没有权限执行该操作';
    } else if (status === 404 || body?.code === 40400) {
      msg = '请求的资源不存在';
    } else if (status === 503 || body?.code === 50300) {
      msg = '服务未连接或暂不可用';
    } else if (error.code === 'ECONNABORTED') {
      msg = '请求超时，请稍后重试';
    } else if (!error.response) {
      msg = '网络异常，无法连接服务器';
    } else {
      msg = `服务异常（HTTP ${status}）`;
    }
    message.error(msg);
    return Promise.reject(new BizError(body?.code ?? status ?? 50000, msg, body?.traceId));
  },
);

/** GET 请求（拦截器已解包，直接返回 data） */
export function get<T>(url: string, params?: Record<string, unknown>, config?: AxiosRequestConfig): Promise<T> {
  return client.get(url, { params, ...config }) as Promise<T>;
}

/** POST 请求 */
export function post<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return client.post(url, data, config) as Promise<T>;
}

/** PUT 请求 */
export function put<T>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T> {
  return client.put(url, data, config) as Promise<T>;
}

/** DELETE 请求 */
export function del<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return client.delete(url, config) as Promise<T>;
}

export default client;
