#!/usr/bin/env bash
# ============================================================
# E2E 步骤 6：Doris 查询结果（规范 14.5-6）
# 校验 ads_order_detail 含该订单、ads_order_daily 有当日汇总行
# ============================================================
source "$(dirname "${BASH_SOURCE[0]}")/../common.sh"

log "步骤6：Doris ADS 查询校验"

# FE 就绪（Stream Load/查询端口）
wait_url "http://localhost:8030/api/health" 180

DETAIL=$(doris_query "SELECT count(*) FROM ads.ads_order_detail WHERE order_id=${E2E_ORDER_ID}")
[ "${DETAIL:-0}" -ge 1 ] || die "ads_order_detail 无订单 ${E2E_ORDER_ID}（Flink/DorisSync 链路未写入，count=${DETAIL}）"

TODAY=$(date +%F)
DAILY=$(doris_query "SELECT count(*) FROM ads.ads_order_daily WHERE stat_date='${TODAY}'")
[ "${DAILY:-0}" -ge 1 ] || die "ads_order_daily 无当日汇总（先执行步骤5，count=${DAILY}）"

SALES=$(doris_query "SELECT count(*) FROM ads.ads_product_sales")
log "步骤6 通过：ads_order_detail=${DETAIL} 行 / ads_order_daily(今日)=${DAILY} 行 / ads_product_sales=${SALES} 行"
