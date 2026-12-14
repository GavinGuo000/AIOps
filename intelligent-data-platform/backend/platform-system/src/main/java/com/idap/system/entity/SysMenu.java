package com.idap.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.idap.common.entity.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 系统菜单（sys_menu），树形结构（规范 8.3 菜单结构）。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("sys_menu")
public class SysMenu extends BaseEntity {

    /** 父菜单 ID（根节点为 0） */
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

    /** 是否可见：1 可见，0 隐藏 */
    private Integer visible;

    /** 状态：1 启用，0 禁用 */
    private Integer status;
}
