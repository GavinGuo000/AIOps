package com.idap.web;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * IDAP 后端唯一启动类（契约 §8）。
 *
 * <p>模块化单体：聚合 platform-common/auth/system 与全部业务模块，
 * 扫描 com.idap 下全部组件，Mapper 扫描 com.idap.**.mapper。</p>
 */
@SpringBootApplication(scanBasePackages = "com.idap")
@MapperScan("com.idap.**.mapper")
public class IdapApplication {

    public static void main(String[] args) {
        SpringApplication.run(IdapApplication.class, args);
    }
}
