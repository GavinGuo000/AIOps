-- ============================================================
-- IDAP Doris 服务层常用查询（Doris 2.1.3，MySQL 协议端口 9030）
-- 执行：mysql -h doris-fe -P 9030 -u idap_reader -p'reader_dev_pwd' ads < queries.sql
-- 只读账号 idap_reader 仅 SELECT 权限（后端 serving / AI 智能问数使用）
-- ============================================================

USE ads;

-- ------------------------------------------------------------
-- 1. 近 30 天销售额 Top10 商品（离线日汇总口径）
-- ------------------------------------------------------------
SELECT product_id,
       SUM(order_count)  AS order_count_30d,
       SUM(total_amount) AS total_amount_30d,
       ROUND(SUM(total_amount) / SUM(order_count), 2) AS avg_amount_30d
FROM ads_order_daily
WHERE stat_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
GROUP BY product_id
ORDER BY total_amount_30d DESC
LIMIT 10;

-- ------------------------------------------------------------
-- 2. 近 30 天每日销售趋势（全商品）
-- ------------------------------------------------------------
SELECT stat_date,
       SUM(order_count)  AS order_count,
       SUM(total_amount) AS total_amount,
       SUM(user_count)   AS user_count_sum
FROM ads_order_daily
WHERE stat_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
GROUP BY stat_date
ORDER BY stat_date;

-- ------------------------------------------------------------
-- 3. 实时分钟累计 vs 离线日汇总对比（当日，商品 2001）
--    ads_product_sales 由 Flink DwdToDwsJob 按日累计 upsert
-- ------------------------------------------------------------
SELECT product_id, stat_date, order_count, total_amount, avg_amount, update_time
FROM ads_product_sales
WHERE product_id = 2001
  AND stat_date = CURDATE();

-- ------------------------------------------------------------
-- 4. 订单明细查询（最近 100 条，含状态释义）
-- ------------------------------------------------------------
SELECT order_id, user_id, product_id, amount,
       CASE status
           WHEN 0 THEN '待支付' WHEN 1 THEN '已支付' WHEN 2 THEN '已发货'
           WHEN 3 THEN '已完成' WHEN 4 THEN '已取消' WHEN 5 THEN '已退款'
           ELSE '未知' END AS status_name,
       create_time, update_time
FROM ads_order_detail
ORDER BY create_time DESC
LIMIT 100;

-- ------------------------------------------------------------
-- 5. 预测结果 vs 实际销售额（模型评估：预测 join 实际）
--    ads_sales_forecast 由 ml model-serving 推理后 Stream Load 写入
-- ------------------------------------------------------------
SELECT f.product_id,
       f.forecast_date,
       f.predicted_amount,
       d.total_amount AS actual_amount,
       ROUND(f.predicted_amount - d.total_amount, 2) AS diff_amount,
       f.model_name,
       f.model_version
FROM ads_sales_forecast f
LEFT JOIN ads_order_daily d
       ON d.product_id = f.product_id AND d.stat_date = f.forecast_date
WHERE f.forecast_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
ORDER BY f.forecast_date DESC, f.product_id;

-- ------------------------------------------------------------
-- 6. 近 7 天预测准确率（MAPE，仅统计有实际值的日期）
-- ------------------------------------------------------------
SELECT f.model_name,
       ROUND(AVG(ABS(f.predicted_amount - d.total_amount) / d.total_amount) * 100, 2) AS mape_pct
FROM ads_sales_forecast f
JOIN ads_order_daily d
  ON d.product_id = f.product_id AND d.stat_date = f.forecast_date
WHERE f.forecast_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
  AND d.total_amount > 0
GROUP BY f.model_name;

-- ------------------------------------------------------------
-- 7. 商品维度销售排行（近 7 天，关联明细表验证用户数）
-- ------------------------------------------------------------
SELECT d.product_id,
       SUM(d.total_amount) AS total_amount_7d,
       COUNT(DISTINCT o.user_id) AS buyer_count_7d
FROM ads_order_daily d
LEFT JOIN ads_order_detail o
       ON o.product_id = d.product_id
      AND o.create_time >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
WHERE d.stat_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
GROUP BY d.product_id
ORDER BY total_amount_7d DESC;