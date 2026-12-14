/**
 * 系统管理域类型（契约 §6 认证 / §9 system API / 规范 9.1 sys_* 表）
 */

/** 登录用户信息（/auth/login 与 /auth/me 返回的 user） */
export interface UserInfo {
  id: number;
  username: string;
  nickname: string;
  /** 角色编码列表，如 admin */
  roles: string[];
  /** 权限编码列表，如 system:user:list；* 表示全部权限 */
  permissions: string[];
  email?: string;
  phone?: string;
  avatar?: string;
}

/** POST /auth/login 响应 data */
export interface LoginResult {
  token: string;
  /** 有效期（秒或分钟，以后端为准，前端仅展示） */
  expiresIn: number;
  user: UserInfo;
}

/** 登录请求体 */
export interface LoginParams {
  username: string;
  password: string;
}

/** 启用/禁用状态：1 启用 0 禁用 */
export type EnableStatus = 0 | 1;

/** 系统用户（sys_user） */
export interface SysUser {
  id: number;
  username: string;
  nickname: string;
  email?: string;
  phone?: string;
  status: EnableStatus;
  /** 关联角色 ID 列表 */
  roleIds?: number[];
  /** 关联角色名称（列表展示用） */
  roleNames?: string[];
  remark?: string;
  createTime?: string;
  updateTime?: string;
  createBy?: string;
  updateBy?: string;
}

/** 用户查询条件 */
export interface UserQuery {
  username?: string;
  nickname?: string;
  status?: EnableStatus;
}

/** 用户新增/编辑表单 */
export interface UserForm {
  username: string;
  nickname: string;
  password?: string;
  email?: string;
  phone?: string;
  status: EnableStatus;
  roleIds?: number[];
  remark?: string;
}

/** 系统角色（sys_role） */
export interface SysRole {
  id: number;
  code: string;
  name: string;
  description?: string;
  status: EnableStatus;
  /** 关联权限 ID 列表（详情接口返回） */
  permissionIds?: number[];
  createTime?: string;
  updateTime?: string;
}

/** 角色查询条件 */
export interface RoleQuery {
  code?: string;
  name?: string;
  status?: EnableStatus;
}

/** 角色新增/编辑表单 */
export interface RoleForm {
  code: string;
  name: string;
  description?: string;
  status: EnableStatus;
}

/** 权限类型：菜单 / 按钮 / 接口 */
export type PermissionType = 'MENU' | 'BUTTON' | 'API';

/** 系统权限（sys_permission） */
export interface SysPermission {
  id: number;
  /** 权限编码，形如 system:user:list、de:datasource:edit */
  code: string;
  name: string;
  type?: PermissionType;
  description?: string;
  createTime?: string;
}

/** 权限查询条件 */
export interface PermissionQuery {
  code?: string;
  name?: string;
  type?: PermissionType;
}

/** 权限新增/编辑表单 */
export interface PermissionForm {
  code: string;
  name: string;
  type?: PermissionType;
  description?: string;
}

/** 菜单类型：目录 / 菜单 / 按钮 */
export type MenuType = 'DIR' | 'MENU' | 'BUTTON';

/** 系统菜单（sys_menu，tree 结构） */
export interface SysMenu {
  id: number;
  parentId: number;
  name: string;
  type: MenuType;
  path?: string;
  component?: string;
  icon?: string;
  /** 菜单关联权限编码 */
  permission?: string;
  sort?: number;
  visible?: EnableStatus;
  children?: SysMenu[];
  createTime?: string;
}

/** 菜单新增/编辑表单 */
export interface MenuForm {
  parentId: number;
  name: string;
  type: MenuType;
  path?: string;
  component?: string;
  icon?: string;
  permission?: string;
  sort?: number;
  visible?: EnableStatus;
}

/** 操作日志（sys_operation_log） */
export interface SysOperationLog {
  id: number;
  username?: string;
  /** 业务模块，如 用户管理 */
  module?: string;
  /** 操作描述，如 新增用户 */
  operation?: string;
  method?: string;
  url?: string;
  requestMethod?: string;
  params?: string;
  result?: string;
  ip?: string;
  /** SUCCESS / FAILED */
  status?: string;
  /** 耗时（毫秒） */
  costMs?: number;
  errorMsg?: string;
  traceId?: string;
  createTime?: string;
}

/** 操作日志查询条件 */
export interface LogQuery {
  username?: string;
  module?: string;
  status?: string;
  /** 起始时间（YYYY-MM-DD HH:mm:ss） */
  startTime?: string;
  /** 结束时间（YYYY-MM-DD HH:mm:ss） */
  endTime?: string;
}
