package com.ragagent.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** 邮件异步投递有界线程池：队列满时 AbortPolicy，由提交方捕获拒绝异常，绝不阻塞 Tomcat 请求线程 */
@Configuration
public class AsyncConfig {

    @Bean(name = "mailTaskExecutor", destroyMethod = "shutdown")
    public ThreadPoolExecutor mailTaskExecutor() {
        return new ThreadPoolExecutor(
                1, 2, 30, TimeUnit.SECONDS,
                new LinkedBlockingQueue<>(100),
                r -> {
                    Thread t = new Thread(r, "mail-async-sender");
                    t.setDaemon(true);
                    return t;
                },
                new ThreadPoolExecutor.AbortPolicy());
    }
}
