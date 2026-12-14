package com.idap.serving.service;

import com.idap.common.api.PageResult;
import com.idap.serving.dto.ColumnVO;
import com.idap.serving.dto.DorisQueryRequest;
import com.idap.serving.dto.QueryHistoryQuery;
import com.idap.serving.dto.QueryHistoryVO;
import com.idap.serving.dto.QueryResultVO;
import com.idap.serving.dto.StreamLoadRequest;
import com.idap.serving.dto.StreamLoadResultVO;
import com.idap.serving.dto.TableVO;

import java.util.List;

/**
 * Doris 数据服务（契约 §9 serving）。
 */
public interface ServingService {

    /** 数据库列表 */
    List<String> databases();

    /** 库下表列表 */
    List<TableVO> tables(String database);

    /** 表结构 */
    List<ColumnVO> tableSchema(String database, String table);

    /** 只读查询（校验+强制 LIMIT+超时+耗时记录+写 de_query_log） */
    QueryResultVO query(DorisQueryRequest request);

    /** 查询历史分页 */
    PageResult<QueryHistoryVO> queryHistory(QueryHistoryQuery query);

    /** Stream Load 写入 */
    StreamLoadResultVO streamLoad(StreamLoadRequest request);
}
