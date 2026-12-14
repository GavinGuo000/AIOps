/**
 * 登录跳转工具：独立封装便于统一处理与单元测试
 */

/** 清空认证态后跳转登录页，携带当前路径便于登录后回跳 */
export function redirectToLogin(): void {
  const { pathname, search } = window.location;
  // 已在登录页时不重复跳转，避免循环
  if (pathname === '/login') return;
  const redirect = encodeURIComponent(pathname + search);
  window.location.assign(`/login?redirect=${redirect}`);
}
