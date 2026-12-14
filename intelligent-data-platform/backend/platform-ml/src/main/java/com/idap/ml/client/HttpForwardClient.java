package com.idap.ml.client;

import com.idap.ml.dto.ForwardResponse;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/**
 * 通用 HTTP 转发客户端（JDK HttpClient，透传 method/query/body/白名单请求头）。
 *
 * <p>multipart 上传（如 ml-api datasets upload）以原始字节 + 原 Content-Type
 * （含 boundary）透传，无需解析表单。连接 3s，读取超时由调用方按上游耗时传入。</p>
 */
@Slf4j
@Component
public class HttpForwardClient {

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    /**
     * 转发请求。
     *
     * @param method  HTTP 方法
     * @param url     完整目标 URL（含 query）
     * @param headers 已过滤的白名单请求头
     * @param body    请求体（GET 可为空数组）
     * @param timeout 读取超时
     * @return 上游原始响应
     * @throws IOException 连接失败/超时/中断
     */
    public ForwardResponse forward(String method, String url, Map<String, String> headers,
                                   byte[] body, Duration timeout) throws IOException {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(timeout);
        headers.forEach(builder::header);
        HttpRequest.BodyPublisher publisher = body == null || body.length == 0
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofByteArray(body);
        switch (method.toUpperCase()) {
            case "GET" -> builder.GET();
            case "POST" -> builder.POST(publisher);
            case "PUT" -> builder.PUT(publisher);
            case "DELETE" -> builder.DELETE();
            case "PATCH" -> builder.method("PATCH", publisher);
            default -> builder.method(method.toUpperCase(), publisher);
        }
        try {
            HttpResponse<byte[]> response = httpClient.send(builder.build(),
                    HttpResponse.BodyHandlers.ofByteArray());
            return new ForwardResponse(response.statusCode(),
                    response.headers().firstValue("content-type").orElse(null),
                    response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("转发被中断: " + url, e);
        }
    }
}
