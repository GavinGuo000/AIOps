package com.idap.datasource.service.impl;

import com.idap.common.exception.BizException;
import com.idap.datasource.client.JdbcConnectionFactory;
import com.idap.datasource.dto.ColumnInfo;
import com.idap.datasource.dto.DatasourceRequest;
import com.idap.datasource.dto.DatasourceTestResult;
import com.idap.datasource.dto.DatasourceVO;
import com.idap.datasource.entity.DeDatasource;
import com.idap.datasource.mapper.DeDatasourceMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 数据源服务单元测试（Mockito，JDBC 全部 mock，不依赖外部数据库）。
 */
@ExtendWith(MockitoExtension.class)
class DatasourceServiceImplTest {

    @Mock
    private DeDatasourceMapper datasourceMapper;

    @Mock
    private JdbcConnectionFactory connectionFactory;

    @InjectMocks
    private DatasourceServiceImpl datasourceService;

    private DeDatasource datasource() {
        DeDatasource ds = new DeDatasource();
        ds.setId(1L);
        ds.setName("shop-mysql");
        ds.setType("MYSQL");
        ds.setHost("mysql");
        ds.setPort(3306);
        ds.setDatabaseName("shop");
        ds.setUsername("shop");
        ds.setPassword("secret-pwd");
        return ds;
    }

    private DatasourceRequest request() {
        DatasourceRequest request = new DatasourceRequest();
        request.setName("shop-mysql");
        request.setType("MYSQL");
        request.setHost("mysql");
        request.setPort(3306);
        request.setDatabaseName("shop");
        request.setUsername("shop");
        request.setPassword("secret-pwd");
        return request;
    }

    @Test
    void createShouldInsert() {
        when(datasourceMapper.selectCount(any())).thenReturn(0L);
        datasourceService.create(request());
        ArgumentCaptor<DeDatasource> captor = ArgumentCaptor.forClass(DeDatasource.class);
        verify(datasourceMapper).insert(captor.capture());
        assertEquals("shop-mysql", captor.getValue().getName());
        assertEquals("MYSQL", captor.getValue().getType());
    }

    @Test
    void createDuplicateNameShouldFail40000() {
        when(datasourceMapper.selectCount(any())).thenReturn(1L);
        BizException e = assertThrows(BizException.class, () -> datasourceService.create(request()));
        assertEquals(40000, e.getCode());
    }

    @Test
    void getByIdShouldMaskPassword() {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        DatasourceVO vo = datasourceService.getById(1L);
        // 响应脱敏：VO 无密码字段，仅暴露 hasPassword 标记
        assertTrue(vo.getHasPassword());
        assertEquals("shop", vo.getUsername());
    }

    @Test
    void updateWithBlankPasswordShouldKeepOldPassword() {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        when(datasourceMapper.selectCount(any())).thenReturn(0L);
        DatasourceRequest request = request();
        request.setPassword("");
        datasourceService.update(1L, request);
        ArgumentCaptor<DeDatasource> captor = ArgumentCaptor.forClass(DeDatasource.class);
        verify(datasourceMapper).updateById(captor.capture());
        // password=null 时 MyBatis-Plus 默认不更新该列，原密码保留
        assertNull(captor.getValue().getPassword());
    }

    @Test
    void testSuccessShouldRecordLastResult() throws Exception {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        Connection conn = mock(Connection.class);
        when(connectionFactory.create(any())).thenReturn(conn);
        when(conn.isValid(5)).thenReturn(true);

        DatasourceTestResult result = datasourceService.test(1L);

        assertTrue(result.isConnected());
        ArgumentCaptor<DeDatasource> captor = ArgumentCaptor.forClass(DeDatasource.class);
        verify(datasourceMapper).updateById(captor.capture());
        assertEquals(1, captor.getValue().getLastTestResult());
    }

    @Test
    void testFailureShouldReturnDisconnected() throws Exception {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        when(connectionFactory.create(any())).thenThrow(new SQLException("Connection refused"));

        DatasourceTestResult result = datasourceService.test(1L);

        assertFalse(result.isConnected());
        assertTrue(result.getMessage().contains("Connection refused"));
        ArgumentCaptor<DeDatasource> captor = ArgumentCaptor.forClass(DeDatasource.class);
        verify(datasourceMapper).updateById(captor.capture());
        assertEquals(0, captor.getValue().getLastTestResult());
    }

    @Test
    void databasesShouldReadCatalogs() throws Exception {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        Connection conn = mock(Connection.class);
        DatabaseMetaData meta = mock(DatabaseMetaData.class);
        ResultSet rs = mock(ResultSet.class);
        when(connectionFactory.create(any())).thenReturn(conn);
        when(conn.getMetaData()).thenReturn(meta);
        when(meta.getCatalogs()).thenReturn(rs);
        when(rs.next()).thenReturn(true, true, false);
        when(rs.getString("TABLE_CAT")).thenReturn("shop", "information_schema");

        List<String> databases = datasourceService.databases(1L);
        assertEquals(List.of("shop", "information_schema"), databases);
    }

    @Test
    void databasesUnreachableShouldReturn50300() throws Exception {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        when(connectionFactory.create(any())).thenThrow(new SQLException("timeout"));
        BizException e = assertThrows(BizException.class, () -> datasourceService.databases(1L));
        assertEquals(50300, e.getCode());
    }

    @Test
    void columnsShouldMarkPrimaryKey() throws Exception {
        when(datasourceMapper.selectById(1L)).thenReturn(datasource());
        Connection conn = mock(Connection.class);
        DatabaseMetaData meta = mock(DatabaseMetaData.class);
        ResultSet pkRs = mock(ResultSet.class);
        ResultSet colRs = mock(ResultSet.class);
        when(connectionFactory.create(any())).thenReturn(conn);
        when(conn.getMetaData()).thenReturn(meta);
        when(meta.getPrimaryKeys(eq("shop"), any(), eq("orders"))).thenReturn(pkRs);
        when(pkRs.next()).thenReturn(true, false);
        when(pkRs.getString("COLUMN_NAME")).thenReturn("order_id");
        when(meta.getColumns(eq("shop"), any(), eq("orders"), anyString())).thenReturn(colRs);
        when(colRs.next()).thenReturn(true, false);
        when(colRs.getString("COLUMN_NAME")).thenReturn("order_id");
        when(colRs.getString("TYPE_NAME")).thenReturn("BIGINT");
        when(colRs.getString("IS_NULLABLE")).thenReturn("NO");

        List<ColumnInfo> columns = datasourceService.columns(1L, "shop", "orders");
        assertEquals(1, columns.size());
        assertTrue(columns.get(0).getPrimaryKey());
        assertFalse(columns.get(0).getNullable());
    }

    @Test
    void missingDatasourceShouldReturn40400() {
        when(datasourceMapper.selectById(404L)).thenReturn(null);
        BizException e = assertThrows(BizException.class, () -> datasourceService.getById(404L));
        assertEquals(40400, e.getCode());
    }
}
