package com.idap.system.service;

import com.idap.system.dto.MenuVO;

import java.util.List;

/**
 * 菜单服务（契约 §9：/system/menus/tree）。
 */
public interface SysMenuService {

    /** 完整菜单树（规范 8.3 菜单结构） */
    List<MenuVO> tree();
}
