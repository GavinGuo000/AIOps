package com.idap.web.dashboard;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 外部服务集成地址（契约 §3/§4，全部来自环境变量）。
 */
@Data
@Component
@ConfigurationProperties(prefix = "idap.integration")
public class IntegrationProperties {

    /** ml-api 基础地址 */
    private String mlApiBaseUrl = "http://ml-api:8002";

    /** ai-api 基础地址 */
    private String aiApiBaseUrl = "http://ai-api:8001";

    /** Kafka bootstrap servers（容器间监听） */
    private String kafkaBootstrapServers = "kafka:9092";

    /** Flink JobManager REST 地址 */
    private String flinkRestUrl = "http://flink-jobmanager:8081";

    /** Doris FE HTTP 地址（健康探测用） */
    private String dorisFeHttpUrl = "http://doris-fe:8030";
}
