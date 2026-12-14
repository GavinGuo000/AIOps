package com.idap.common.handler;

/**
 * 当前操作人提供者。
 *
 * <p>common 不依赖 Spring Security，由 auth 模块提供基于 SecurityContext 的实现；
 * 无实现时公共字段填充回退为 {@code system}。</p>
 */
public interface OperatorProvider {

    /** 返回当前操作人用户名；无登录上下文时返回 null */
    String currentOperator();
}
