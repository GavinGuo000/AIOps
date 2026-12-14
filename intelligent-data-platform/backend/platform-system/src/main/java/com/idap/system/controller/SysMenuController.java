package com.idap.system.controller;

import com.idap.common.api.R;
import com.idap.common.constant.CommonConstants;
import com.idap.system.dto.MenuVO;
import com.idap.system.service.SysMenuService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 菜单管理（契约 §9：/system/menus/tree）。
 */
@Tag(name = "菜单管理")
@RestController
@RequestMapping(CommonConstants.API_PREFIX + "/system/menus")
@RequiredArgsConstructor
public class SysMenuController {

    private final SysMenuService menuService;

    /** 菜单树（规范 8.3 菜单结构） */
    @Operation(summary = "菜单树")
    @GetMapping("/tree")
    @PreAuthorize("hasAuthority('system:menu:list')")
    public R<List<MenuVO>> tree() {
        return R.ok(menuService.tree());
    }
}
