package com.idap.common.handler;

import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import com.idap.common.constant.CommonConstants;
import lombok.extern.slf4j.Slf4j;
import org.apache.ibatis.reflection.MetaObject;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;

/**
 * 公共字段自动填充（契约 §7/§8）：
 * insert 填充 create_time/update_time/create_by/update_by；
 * update 填充 update_time/update_by。
 * 操作人取自 OperatorProvider（auth 模块基于 SecurityContext 实现），无上下文时为 system。
 */
@Slf4j
@Component
public class AutoFillMetaObjectHandler implements MetaObjectHandler {

    private final ObjectProvider<OperatorProvider> operatorProviders;

    public AutoFillMetaObjectHandler(ObjectProvider<OperatorProvider> operatorProviders) {
        this.operatorProviders = operatorProviders;
    }

    @Override
    public void insertFill(MetaObject metaObject) {
        OffsetDateTime now = OffsetDateTime.now();
        this.strictInsertFill(metaObject, "createTime", OffsetDateTime.class, now);
        this.strictInsertFill(metaObject, "updateTime", OffsetDateTime.class, now);
        String operator = currentOperator();
        this.strictInsertFill(metaObject, "createBy", String.class, operator);
        this.strictInsertFill(metaObject, "updateBy", String.class, operator);
    }

    @Override
    public void updateFill(MetaObject metaObject) {
        this.strictUpdateFill(metaObject, "updateTime", OffsetDateTime.class, OffsetDateTime.now());
        this.strictUpdateFill(metaObject, "updateBy", String.class, currentOperator());
    }

    /** 当前操作人，无登录上下文回退 system */
    private String currentOperator() {
        OperatorProvider provider = operatorProviders.getIfAvailable();
        if (provider != null) {
            String operator = provider.currentOperator();
            if (operator != null && !operator.isBlank()) {
                return operator;
            }
        }
        return CommonConstants.DEFAULT_OPERATOR;
    }
}
