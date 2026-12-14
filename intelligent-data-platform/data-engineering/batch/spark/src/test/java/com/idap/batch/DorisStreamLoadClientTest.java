package com.idap.batch;

import com.idap.batch.util.DorisLoadConfig;
import com.idap.batch.util.DorisStreamLoadClient;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Stream Load 客户端纯逻辑测试（URL/label/成功判定，不发起网络请求） */
class DorisStreamLoadClientTest {

    private static DorisLoadConfig config(String fe) {
        return new DorisLoadConfig(fe, "ads", "ads_order_daily", "root", "", 10000, "order_daily");
    }

    @Test
    void buildUrlShouldJoinApiPath() {
        DorisStreamLoadClient client = new DorisStreamLoadClient(config("http://doris-fe:8030"));
        assertEquals("http://doris-fe:8030/api/ads/ads_order_daily/_stream_load", client.buildUrl());
    }

    @Test
    void buildUrlShouldTrimTrailingSlash() {
        DorisStreamLoadClient client = new DorisStreamLoadClient(config("http://doris-fe:8030/"));
        assertEquals("http://doris-fe:8030/api/ads/ads_order_daily/_stream_load", client.buildUrl());
    }

    @Test
    void labelShouldContainPrefixAndTableAndBeUnique() {
        String label1 = DorisStreamLoadClient.newLabel("order_daily", "ads_order_daily");
        String label2 = DorisStreamLoadClient.newLabel("order_daily", "ads_order_daily");
        assertTrue(label1.startsWith("order_daily_ads_order_daily_"));
        assertNotEquals(label1, label2);
    }

    @Test
    void isSuccessShouldAcceptSuccessAndPublishTimeout() {
        assertTrue(DorisStreamLoadClient.isSuccess("Success"));
        assertTrue(DorisStreamLoadClient.isSuccess("Publish Timeout"));
        assertTrue(DorisStreamLoadClient.isSuccess("success"));
        assertFalse(DorisStreamLoadClient.isSuccess("Fail"));
        assertFalse(DorisStreamLoadClient.isSuccess("Label Already Exists"));
        assertFalse(DorisStreamLoadClient.isSuccess(""));
    }
}