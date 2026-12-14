package com.idap.auth.handler;

import com.idap.common.api.R;
import com.idap.common.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * 安全异常处理（优先级高于 common 的 GlobalExceptionHandler）。
 *
 * <p>@PreAuthorize 拒绝访问时抛出 AccessDeniedException（含 AuthorizationDeniedException），
 * 在控制器调用链内由本处理器转换为 40300；认证异常转换为 40100。</p>
 */
@Slf4j
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityExceptionHandler {

    /** 无权限（方法级 @PreAuthorize 拒绝） */
    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<R<Void>> handleAccessDenied(AccessDeniedException e) {
        log.warn("访问被拒绝: {}", e.getMessage());
        return ResponseEntity.status(ErrorCode.FORBIDDEN.httpStatus()).body(R.fail(ErrorCode.FORBIDDEN));
    }

    /** 未认证 */
    @ExceptionHandler(AuthenticationException.class)
    public ResponseEntity<R<Void>> handleAuthentication(AuthenticationException e) {
        log.warn("认证失败: {}", e.getMessage());
        return ResponseEntity.status(ErrorCode.UNAUTHORIZED.httpStatus()).body(R.fail(ErrorCode.UNAUTHORIZED));
    }
}
