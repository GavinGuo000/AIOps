/**
 * 系统管理 API（契约 §9 system）
 * users：CRUD + PUT /{id}/password
 * roles：CRUD + PUT /{id}/permissions
 * permissions：CRUD；menus：tree + CRUD；logs：分页查询
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type {
  SysUser,
  UserQuery,
  UserForm,
  SysRole,
  RoleQuery,
  RoleForm,
  SysPermission,
  PermissionQuery,
  PermissionForm,
  SysMenu,
  MenuForm,
  SysOperationLog,
  LogQuery,
} from '@/types/system';

/* ---------------- 用户管理 ---------------- */

export function listUsers(params: PageParams<UserQuery>): Promise<PageResult<SysUser>> {
  return get<PageResult<SysUser>>('/system/users', params as Record<string, unknown>);
}

export function getUser(id: number): Promise<SysUser> {
  return get<SysUser>(`/system/users/${id}`);
}

export function createUser(data: UserForm): Promise<SysUser> {
  return post<SysUser>('/system/users', data);
}

export function updateUser(id: number, data: UserForm): Promise<SysUser> {
  return put<SysUser>(`/system/users/${id}`, data);
}

export function deleteUser(id: number): Promise<void> {
  return del<void>(`/system/users/${id}`);
}

/** 重置密码 */
export function resetUserPassword(id: number, password: string): Promise<void> {
  return put<void>(`/system/users/${id}/password`, { password });
}

/* ---------------- 角色管理 ---------------- */

export function listRoles(params: PageParams<RoleQuery>): Promise<PageResult<SysRole>> {
  return get<PageResult<SysRole>>('/system/roles', params as Record<string, unknown>);
}

export function getRole(id: number): Promise<SysRole> {
  return get<SysRole>(`/system/roles/${id}`);
}

export function createRole(data: RoleForm): Promise<SysRole> {
  return post<SysRole>('/system/roles', data);
}

export function updateRole(id: number, data: RoleForm): Promise<SysRole> {
  return put<SysRole>(`/system/roles/${id}`, data);
}

export function deleteRole(id: number): Promise<void> {
  return del<void>(`/system/roles/${id}`);
}

/** 分配权限 */
export function assignRolePermissions(id: number, permissionIds: number[]): Promise<void> {
  return put<void>(`/system/roles/${id}/permissions`, { permissionIds });
}

/* ---------------- 权限管理 ---------------- */

export function listPermissions(params: PageParams<PermissionQuery>): Promise<PageResult<SysPermission>> {
  return get<PageResult<SysPermission>>('/system/permissions', params as Record<string, unknown>);
}

export function createPermission(data: PermissionForm): Promise<SysPermission> {
  return post<SysPermission>('/system/permissions', data);
}

export function updatePermission(id: number, data: PermissionForm): Promise<SysPermission> {
  return put<SysPermission>(`/system/permissions/${id}`, data);
}

export function deletePermission(id: number): Promise<void> {
  return del<void>(`/system/permissions/${id}`);
}

/* ---------------- 菜单管理 ---------------- */

/** 菜单树（可按名称过滤） */
export function getMenuTree(params?: { name?: string }): Promise<SysMenu[]> {
  return get<SysMenu[]>('/system/menus', params as Record<string, unknown>);
}

export function createMenu(data: MenuForm): Promise<SysMenu> {
  return post<SysMenu>('/system/menus', data);
}

export function updateMenu(id: number, data: MenuForm): Promise<SysMenu> {
  return put<SysMenu>(`/system/menus/${id}`, data);
}

export function deleteMenu(id: number): Promise<void> {
  return del<void>(`/system/menus/${id}`);
}

/* ---------------- 操作日志 ---------------- */

export function listLogs(params: PageParams<LogQuery>): Promise<PageResult<SysOperationLog>> {
  return get<PageResult<SysOperationLog>>('/system/logs', params as Record<string, unknown>);
}

export function getLog(id: number): Promise<SysOperationLog> {
  return get<SysOperationLog>(`/system/logs/${id}`);
}
