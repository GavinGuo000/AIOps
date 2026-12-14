package com.idap.system.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.idap.system.dto.MenuVO;
import com.idap.system.entity.SysMenu;
import com.idap.system.mapper.SysMenuMapper;
import com.idap.system.service.SysMenuService;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * 菜单服务实现：一次查询全量菜单，内存构建树。
 */
@Service
@RequiredArgsConstructor
public class SysMenuServiceImpl implements SysMenuService {

    /** 根节点父 ID */
    private static final long ROOT_PARENT_ID = 0L;

    private final SysMenuMapper menuMapper;

    @Override
    public List<MenuVO> tree() {
        List<SysMenu> menus = menuMapper.selectList(new LambdaQueryWrapper<SysMenu>()
                .eq(SysMenu::getStatus, 1)
                .orderByAsc(SysMenu::getSort));
        List<MenuVO> nodes = menus.stream().map(menu -> {
            MenuVO vo = new MenuVO();
            BeanUtils.copyProperties(menu, vo);
            return vo;
        }).toList();

        Map<Long, List<MenuVO>> childrenByParent = nodes.stream()
                .collect(Collectors.groupingBy(MenuVO::getParentId));
        for (MenuVO node : nodes) {
            node.setChildren(childrenByParent.getOrDefault(node.getId(), new ArrayList<>()));
        }
        return nodes.stream()
                .filter(node -> node.getParentId() == ROOT_PARENT_ID)
                .collect(Collectors.toList());
    }
}
