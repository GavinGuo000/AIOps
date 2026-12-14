package com.idap.system.aspect;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.idap.auth.dto.LoginUser;
import com.idap.auth.util.SecurityUtil;
import com.idap.system.entity.SysOperationLog;
import com.idap.system.service.SysOperationLogService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.reflect.MethodSignature;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.multipart.MultipartFile;

import java.time.OffsetDateTime;
import java.util.Arrays;

/**
 * 操作日志 AOP 切面（契约 §7.4 操作日志）。
 *
 * <p>记录操作人/模块/操作/请求参数（密码脱敏）/IP/耗时/结果；
 * 日志写入失败不影响业务主流程（仅记录错误日志）。</p>
 */
@Slf4j
@Aspect
@Component
@RequiredArgsConstructor
public class OperationLogAspect {

    /** 请求参数最大存储长度 */
    private static final int MAX_PARAM_LENGTH = 2000;

    /** 错误信息最大存储长度 */
    private static final int MAX_ERROR_LENGTH = 1000;

    private final SysOperationLogService operationLogService;

    private final ObjectMapper objectMapper;

    @Around("@annotation(operationLog)")
    public Object around(ProceedingJoinPoint joinPoint, OperationLog operationLog) throws Throwable {
        long start = System.currentTimeMillis();
        Object result = null;
        Throwable error = null;
        try {
            result = joinPoint.proceed();
            return result;
        } catch (Throwable t) {
            error = t;
            throw t;
        } finally {
            try {
                saveLog(joinPoint, operationLog, error, System.currentTimeMillis() - start);
            } catch (Exception e) {
                // 日志失败不阻断业务，但必须记录
                log.error("操作日志写入失败", e);
            }
        }
    }

    /** 装配并写入日志 */
    private void saveLog(ProceedingJoinPoint joinPoint, OperationLog annotation,
                         Throwable error, long costMs) {
        SysOperationLog entity = new SysOperationLog();
        entity.setModule(annotation.module());
        entity.setOperation(annotation.operation());

        MethodSignature signature = (MethodSignature) joinPoint.getSignature();
        entity.setMethod(signature.getDeclaringTypeName() + "#" + signature.getName());

        LoginUser loginUser = SecurityUtil.getLoginUser();
        if (loginUser != null) {
            entity.setUserId(loginUser.getId());
            entity.setUsername(loginUser.getUsername());
        }

        HttpServletRequest request = currentRequest();
        if (request != null) {
            entity.setRequestUri(request.getRequestURI());
            entity.setRequestMethod(request.getMethod());
            entity.setIp(resolveIp(request));
        }
        entity.setRequestParam(serializeArgs(joinPoint.getArgs()));
        entity.setStatus(error == null ? 1 : 0);
        if (error != null) {
            String message = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
            entity.setErrorMsg(truncate(message, MAX_ERROR_LENGTH));
        }
        entity.setCostMs(costMs);
        entity.setCreateTime(OffsetDateTime.now());
        operationLogService.save(entity);
    }

    /** 序列化请求参数：剔除 Servlet/文件对象，密码字段脱敏 */
    private String serializeArgs(Object[] args) {
        if (args == null || args.length == 0) {
            return null;
        }
        try {
            Object[] filtered = Arrays.stream(args)
                    .filter(arg -> !(arg instanceof HttpServletRequest)
                            && !(arg instanceof HttpServletResponse)
                            && !(arg instanceof MultipartFile))
                    .toArray();
            if (filtered.length == 0) {
                return null;
            }
            String json = objectMapper.writeValueAsString(filtered);
            // 密码类字段脱敏
            json = json.replaceAll("(\"(?:password|newPassword|oldPassword)\"\\s*:\\s*\")[^\"]*(\")", "$1******$2");
            return truncate(json, MAX_PARAM_LENGTH);
        } catch (Exception e) {
            log.warn("操作日志参数序列化失败: {}", e.getMessage());
            return null;
        }
    }

    /** 客户端 IP（优先代理头） */
    private String resolveIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        String realIp = request.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp;
        }
        return request.getRemoteAddr();
    }

    private HttpServletRequest currentRequest() {
        ServletRequestAttributes attributes =
                (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        return attributes == null ? null : attributes.getRequest();
    }

    private String truncate(String value, int maxLength) {
        if (value == null) {
            return null;
        }
        return value.length() <= maxLength ? value : value.substring(0, maxLength);
    }
}
