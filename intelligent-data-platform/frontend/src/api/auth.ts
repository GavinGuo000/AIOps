/**
 * 认证 API（契约 §6 / §9 auth）
 */
import { get, post } from './client';
import type { LoginParams, LoginResult, UserInfo } from '@/types/system';

/** 登录：POST /api/v1/auth/login */
export function login(data: LoginParams): Promise<LoginResult> {
  return post<LoginResult>('/auth/login', data);
}

/** 退出：POST /api/v1/auth/logout */
export function logout(): Promise<void> {
  return post<void>('/auth/logout');
}

/** 当前用户：GET /api/v1/auth/me */
export function getMe(): Promise<UserInfo> {
  return get<UserInfo>('/auth/me');
}
