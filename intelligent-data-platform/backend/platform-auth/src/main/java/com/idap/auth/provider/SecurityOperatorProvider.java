package com.idap.auth.provider;

import com.idap.auth.util.SecurityUtil;
import com.idap.common.handler.OperatorProvider;
import org.springframework.stereotype.Component;

/**
 * 基于 SecurityContext 的操作人提供者：
 * 供 common 的公共字段自动填充（create_by/update_by）使用。
 */
@Component
public class SecurityOperatorProvider implements OperatorProvider {

    @Override
    public String currentOperator() {
        return SecurityUtil.getCurrentUsername();
    }
}
