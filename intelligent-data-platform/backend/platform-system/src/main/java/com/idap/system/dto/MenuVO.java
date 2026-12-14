package com.idap.system.dto;

import lombok.Data;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

/**
 * 菜单树节点。
 */
@Data
public class MenuVO implements Serializable {

    /** 菜单 ID */
    private Long id;

    /** 父菜单 ID（根为 0） */
    private Long parentId;

    /** 菜单名称 */
    private String menuName;

    /** 类型：1 目录，2 菜单，3 按钮 */
    private Integer menuType;

    /** 前端路由路径 */
    private String path;

    /** 前端组件路径 */
    private String component;

    /** 图标 */
    private String icon;

    /** 排序号 */
    private Integer sort;

    /** 关联权限编码 */
    private String permissionCode;

    /** 是否可见 */
    private Integer visible;

    /** 状态 */
    private Integer status;

    /** 子菜单 */
    private List<MenuVO> children = new ArrayList<>();
}
