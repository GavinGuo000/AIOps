package com.idap.serving.client;

import com.idap.common.exception.BizException;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import org.apache.http.HttpVersion;
import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.client.methods.HttpPut;
import org.apache.http.entity.ByteArrayEntity;
import org.apache.http.message.BasicHeader;
import org.apache.http.message.BasicHttpResponse;
import org.apache.http.message.BasicStatusLine;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Stream Load 客户端单元测试：FE 307 → BE 重发、请求头（Expect/label/format）、结果解析、50300。
 */
@ExtendWith(MockitoExtension.class)
class StreamLoadClientTest {

    @Mock
    private CloseableHttpClient httpClient;

    private StreamLoadClient client() {
        return new StreamLoadClient("http://doris-fe:8030", "Basic dXNlcjpwd2Q=", httpClient);
    }

    private StreamLoadRequest request() {
        StreamLoadRequest request = new StreamLoadRequest();
        request.setDatabase("ads");
        request.setTable("ads_order_daily");
        request.setFormat("json");
        request.setData("[{\"stat_date\":\"2026-12-14\"}]");
        request.setLabel("label-1");
        return request;
    }

    @Test
    void shouldFollow307RedirectToBackend() throws Exception {
        // FE 返回 307 + Location（BE 8040）
        BasicHttpResponse redirect = new BasicHttpResponse(
                new BasicStatusLine(HttpVersion.HTTP_1_1, 307, "Temporary Redirect"));
        redirect.setHeader(new BasicHeader("Location", "http://doris-be:8040/ads/ads_order_daily/_stream_load"));
        redirect.setEntity(new ByteArrayEntity(new byte[0]));
        // BE 返回成功 JSON
        String success = "{\"Status\":\"Success\",\"Message\":\"OK\",\"TxnId\":5,"
                + "\"NumberTotalRows\":1,\"NumberLoadedRows\":1,\"NumberFilteredRows\":0,"
                + "\"NumberUnselectedRows\":0,\"LoadBytes\":32,\"LoadTimeMs\":12}";
        BasicHttpResponse ok = new BasicHttpResponse(
                new BasicStatusLine(HttpVersion.HTTP_1_1, 200, "OK"));
        ok.setEntity(new ByteArrayEntity(success.getBytes(StandardCharsets.UTF_8)));
        when(httpClient.execute(any(HttpPut.class))).thenReturn(redirect, ok);

        StreamLoadResultVO result = client().streamLoad(request());

        assertEquals("Success", result.getStatus());
        assertEquals(1L, result.getNumberLoadedRows());
        assertEquals("label-1", result.getLabel());
        ArgumentCaptor<HttpPut> captor = ArgumentCaptor.forClass(HttpPut.class);
        verify(httpClient, times(2)).execute(captor.capture());
        // 第一次打 FE，第二次打 307 Location
        assertEquals("http://doris-fe:8030/ads/ads_order_daily/_stream_load",
                captor.getAllValues().get(0).getURI().toString());
        assertEquals("http://doris-be:8040/ads/ads_order_daily/_stream_load",
                captor.getAllValues().get(1).getURI().toString());
        HttpPut fePut = captor.getAllValues().get(0);
        assertEquals("100-continue", fePut.getFirstHeader("Expect").getValue());
        assertEquals("label-1", fePut.getFirstHeader("label").getValue());
        assertEquals("json", fePut.getFirstHeader("format").getValue());
        assertEquals("true", fePut.getFirstHeader("strip_outer_array").getValue());
    }

    @Test
    void shouldGenerateLabelWhenAbsent() throws Exception {
        String success = "{\"Status\":\"Success\",\"Message\":\"OK\"}";
        BasicHttpResponse ok = new BasicHttpResponse(
                new BasicStatusLine(HttpVersion.HTTP_1_1, 200, "OK"));
        ok.setEntity(new ByteArrayEntity(success.getBytes(StandardCharsets.UTF_8)));
        when(httpClient.execute(any(HttpPut.class))).thenReturn(ok);

        StreamLoadRequest request = request();
        request.setLabel(null);
        StreamLoadResultVO result = client().streamLoad(request);

        assertTrue(result.getLabel().startsWith("idap-ads-ads_order_daily-"));
    }

    @Test
    void httpErrorShouldReturn40000() throws Exception {
        BasicHttpResponse fail = new BasicHttpResponse(
                new BasicStatusLine(HttpVersion.HTTP_1_1, 401, "Unauthorized"));
        fail.setEntity(new ByteArrayEntity("auth failed".getBytes(StandardCharsets.UTF_8)));
        when(httpClient.execute(any(HttpPut.class))).thenReturn(fail);

        BizException e = assertThrows(BizException.class, () -> client().streamLoad(request()));
        assertEquals(40000, e.getCode());
    }

    @Test
    void unreachableShouldReturn50300() throws Exception {
        when(httpClient.execute(any(HttpPut.class)))
                .thenThrow(new java.net.ConnectException("Connection refused"));
        BizException e = assertThrows(BizException.class, () -> client().streamLoad(request()));
        assertEquals(50300, e.getCode());
    }
}
