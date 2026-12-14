-- ============================================================
-- 05_seed.sql：种子数据（契约 §7，归属 backend-core）
-- admin/admin123（BCrypt）、5 角色、全量权限、菜单树（规范 8.3）、
-- 示例数据源（mysql:3306/shop）、初始 Kafka Topic、默认 Iceberg Catalog
-- 说明：密码哈希为 admin123 的 BCrypt 值；示例数据源密码为开发默认值，
--       生产环境必须通过安全配置替换。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 管理员用户（admin / admin123）
-- ------------------------------------------------------------
INSERT INTO sys_user (id, username, password, nickname, email, status, remark, create_by, update_by)
VALUES (1, 'admin', '$2a$10$7JB720yubVSZvUI0rEqK/.VqGOZTH.ulu33dHOiBE8ByOhJIrdAu2',
        '平台管理员', 'admin@idap.local', 1, '初始管理员账号，生产环境请立即修改密码', 'system', 'system');

-- ------------------------------------------------------------
-- 2. 角色
-- ------------------------------------------------------------
INSERT INTO sys_role (id, role_code, role_name, description, status, sort, create_by, update_by) VALUES
(1, 'admin',         '管理员',       '全部权限',                 1, 1, 'system', 'system'),
(2, 'data_engineer', '数据工程师',   '数据工程平台全部操作',     1, 2, 'system', 'system'),
(3, 'ml_engineer',   '机器学习工程师', '机器学习平台全部操作',   1, 3, 'system', 'system'),
(4, 'ai_engineer',   'AI 工程师',    '人工智能平台全部操作',     1, 4, 'system', 'system'),
(5, 'viewer',        '只读观察者',   '全部列表/查询类只读权限',  1, 5, 'system', 'system');

-- ------------------------------------------------------------
-- 3. 权限（覆盖 system/de/ml/ai/scheduler/monitor 全部菜单操作）
-- ------------------------------------------------------------
INSERT INTO sys_permission (id, permission_code, permission_name, module, create_by, update_by) VALUES
-- 系统管理
(101, 'system:user:list',       '用户列表',     'system', 'system', 'system'),
(102, 'system:user:create',     '创建用户',     'system', 'system', 'system'),
(103, 'system:user:edit',       '编辑用户',     'system', 'system', 'system'),
(104, 'system:user:delete',     '删除用户',     'system', 'system', 'system'),
(105, 'system:user:reset',      '重置密码',     'system', 'system', 'system'),
(106, 'system:role:list',       '角色列表',     'system', 'system', 'system'),
(107, 'system:role:create',     '创建角色',     'system', 'system', 'system'),
(108, 'system:role:edit',       '编辑角色',     'system', 'system', 'system'),
(109, 'system:role:delete',     '删除角色',     'system', 'system', 'system'),
(110, 'system:role:assign',     '分配权限',     'system', 'system', 'system'),
(111, 'system:permission:list', '权限列表',     'system', 'system', 'system'),
(112, 'system:menu:list',       '菜单树',       'system', 'system', 'system'),
(113, 'system:log:list',        '操作日志查询', 'system', 'system', 'system'),
-- 数据工程：数据源
(201, 'de:datasource:list',   '数据源列表',   'de', 'system', 'system'),
(202, 'de:datasource:create', '创建数据源',   'de', 'system', 'system'),
(203, 'de:datasource:edit',   '编辑数据源',   'de', 'system', 'system'),
(204, 'de:datasource:delete', '删除数据源',   'de', 'system', 'system'),
(205, 'de:datasource:test',   '连接测试',     'de', 'system', 'system'),
-- 数据工程：采集
(206, 'de:ingestion:list',   '采集任务列表', 'de', 'system', 'system'),
(207, 'de:ingestion:create', '创建采集任务', 'de', 'system', 'system'),
(208, 'de:ingestion:edit',   '编辑采集任务', 'de', 'system', 'system'),
(209, 'de:ingestion:delete', '删除采集任务', 'de', 'system', 'system'),
(210, 'de:ingestion:start',  '启动采集任务', 'de', 'system', 'system'),
(211, 'de:ingestion:stop',   '停止采集任务', 'de', 'system', 'system'),
-- 数据工程：Kafka
(212, 'de:kafka:list',   'Kafka 查看',   'de', 'system', 'system'),
(213, 'de:kafka:create', '创建 Topic',   'de', 'system', 'system'),
(214, 'de:kafka:delete', '删除 Topic',   'de', 'system', 'system'),
-- 数据工程：Flink
(215, 'de:flink:list',   'Flink 作业列表', 'de', 'system', 'system'),
(216, 'de:flink:create', '创建 Flink 作业', 'de', 'system', 'system'),
(217, 'de:flink:edit',   '编辑 Flink 作业', 'de', 'system', 'system'),
(218, 'de:flink:delete', '删除 Flink 作业', 'de', 'system', 'system'),
(219, 'de:flink:submit', '提交 Flink 作业', 'de', 'system', 'system'),
(220, 'de:flink:stop',   '停止 Flink 作业', 'de', 'system', 'system'),
-- 数据工程：Iceberg
(221, 'de:iceberg:list',        'Iceberg 查看',   'de', 'system', 'system'),
(222, 'de:iceberg:create',      '创建 Catalog/表', 'de', 'system', 'system'),
(223, 'de:iceberg:edit',        '编辑 Catalog/表', 'de', 'system', 'system'),
(224, 'de:iceberg:delete',      '删除 Catalog/表', 'de', 'system', 'system'),
(225, 'de:iceberg:query',       '湖仓查询/预览',   'de', 'system', 'system'),
(226, 'de:iceberg:maintenance', '表维护',          'de', 'system', 'system'),
-- 数据工程：Spark
(227, 'de:spark:list',   'Spark 作业列表', 'de', 'system', 'system'),
(228, 'de:spark:create', '创建 Spark 作业', 'de', 'system', 'system'),
(229, 'de:spark:edit',   '编辑 Spark 作业', 'de', 'system', 'system'),
(230, 'de:spark:delete', '删除 Spark 作业', 'de', 'system', 'system'),
(231, 'de:spark:submit', '提交 Spark 作业', 'de', 'system', 'system'),
(232, 'de:spark:stop',   '停止 Spark 作业', 'de', 'system', 'system'),
-- 数据工程：Doris
(233, 'de:doris:list',        'Doris 元数据查看', 'de', 'system', 'system'),
(234, 'de:doris:query',       'Doris SQL 查询',   'de', 'system', 'system'),
(235, 'de:doris:stream-load', 'Stream Load 写入', 'de', 'system', 'system'),
-- 数据工程：治理
(236, 'de:quality:list',    '质量规则列表', 'de', 'system', 'system'),
(237, 'de:quality:create',  '创建质量规则', 'de', 'system', 'system'),
(238, 'de:quality:edit',    '编辑质量规则', 'de', 'system', 'system'),
(239, 'de:quality:delete',  '删除质量规则', 'de', 'system', 'system'),
(240, 'de:quality:execute', '执行质量检查', 'de', 'system', 'system'),
(241, 'de:metadata:list',   '元数据查询',   'de', 'system', 'system'),
(242, 'de:lineage:list',    '血缘查询',     'de', 'system', 'system'),
-- 机器学习
(301, 'ml:dataset:list',      '数据集列表',   'ml', 'system', 'system'),
(302, 'ml:dataset:create',    '创建数据集',   'ml', 'system', 'system'),
(303, 'ml:dataset:edit',      '编辑数据集',   'ml', 'system', 'system'),
(304, 'ml:dataset:delete',    '删除数据集',   'ml', 'system', 'system'),
(305, 'ml:feature:list',      '特征列表',     'ml', 'system', 'system'),
(306, 'ml:feature:create',    '创建特征任务', 'ml', 'system', 'system'),
(307, 'ml:feature:edit',      '编辑特征任务', 'ml', 'system', 'system'),
(308, 'ml:feature:delete',    '删除特征任务', 'ml', 'system', 'system'),
(309, 'ml:algorithm:list',    '算法列表',     'ml', 'system', 'system'),
(310, 'ml:training:list',     '训练任务列表', 'ml', 'system', 'system'),
(311, 'ml:training:create',   '创建训练任务', 'ml', 'system', 'system'),
(312, 'ml:training:stop',     '停止训练任务', 'ml', 'system', 'system'),
(313, 'ml:evaluation:list',   '评估列表',     'ml', 'system', 'system'),
(314, 'ml:evaluation:create', '创建评估',     'ml', 'system', 'system'),
(315, 'ml:experiment:list',   '实验列表',     'ml', 'system', 'system'),
(316, 'ml:experiment:create', '创建实验',     'ml', 'system', 'system'),
(317, 'ml:experiment:delete', '删除实验',     'ml', 'system', 'system'),
(318, 'ml:model:list',        '模型列表',     'ml', 'system', 'system'),
(319, 'ml:model:register',    '模型注册',     'ml', 'system', 'system'),
(320, 'ml:model:delete',      '删除模型',     'ml', 'system', 'system'),
(321, 'ml:deployment:list',   '部署列表',     'ml', 'system', 'system'),
(322, 'ml:deployment:create', '创建部署',     'ml', 'system', 'system'),
(323, 'ml:deployment:delete', '删除部署',     'ml', 'system', 'system'),
(324, 'ml:inference:list',    '推理日志查看', 'ml', 'system', 'system'),
(325, 'ml:inference:predict', '模型推理',     'ml', 'system', 'system'),
-- 人工智能
(401, 'ai:model:list',      'LLM 配置列表', 'ai', 'system', 'system'),
(402, 'ai:model:create',    '创建 LLM 配置', 'ai', 'system', 'system'),
(403, 'ai:model:edit',      '编辑 LLM 配置', 'ai', 'system', 'system'),
(404, 'ai:model:delete',    '删除 LLM 配置', 'ai', 'system', 'system'),
(405, 'ai:model:test',      'LLM 连通测试', 'ai', 'system', 'system'),
(406, 'ai:embedding:list',  'Embedding 列表', 'ai', 'system', 'system'),
(407, 'ai:embedding:create', '创建 Embedding', 'ai', 'system', 'system'),
(408, 'ai:embedding:edit',  '编辑 Embedding 配置', 'ai', 'system', 'system'),
(409, 'ai:embedding:delete', '删除 Embedding 配置', 'ai', 'system', 'system'),
(410, 'ai:knowledge:list',   '知识库列表',   'ai', 'system', 'system'),
(411, 'ai:knowledge:create', '创建知识库',   'ai', 'system', 'system'),
(412, 'ai:knowledge:edit',   '编辑知识库',   'ai', 'system', 'system'),
(413, 'ai:knowledge:delete', '删除知识库',   'ai', 'system', 'system'),
(414, 'ai:document:list',    '文档列表',     'ai', 'system', 'system'),
(415, 'ai:document:upload',  '上传文档',     'ai', 'system', 'system'),
(416, 'ai:document:delete',  '删除文档',     'ai', 'system', 'system'),
(417, 'ai:rag:query',        'RAG 检索问答', 'ai', 'system', 'system'),
(418, 'ai:rag:config',       'RAG 参数配置', 'ai', 'system', 'system'),
(419, 'ai:agent:list',       'Agent 列表',   'ai', 'system', 'system'),
(420, 'ai:agent:create',     '创建 Agent',   'ai', 'system', 'system'),
(421, 'ai:agent:edit',       '编辑 Agent',   'ai', 'system', 'system'),
(422, 'ai:agent:delete',     '删除 Agent',   'ai', 'system', 'system'),
(423, 'ai:agent:execute',    '执行 Agent',   'ai', 'system', 'system'),
(424, 'ai:workflow:list',    '工作流列表',   'ai', 'system', 'system'),
(425, 'ai:workflow:edit',    '编辑工作流',   'ai', 'system', 'system'),
(426, 'ai:askdata:query',    '智能问数',     'ai', 'system', 'system'),
(427, 'ai:chat:list',        '会话列表',     'ai', 'system', 'system'),
(428, 'ai:chat:query',       '智能问答',     'ai', 'system', 'system'),
(429, 'ai:chat:delete',      '删除会话',     'ai', 'system', 'system'),
(430, 'ai:prompt:list',      'Prompt 列表',  'ai', 'system', 'system'),
(431, 'ai:prompt:create',    '创建 Prompt',  'ai', 'system', 'system'),
(432, 'ai:prompt:edit',      '编辑 Prompt',  'ai', 'system', 'system'),
(433, 'ai:prompt:delete',    '删除 Prompt',  'ai', 'system', 'system'),
(434, 'ai:log:list',         'AI 日志查询',  'ai', 'system', 'system'),
-- 任务调度
(501, 'scheduler:task:list',    '调度任务列表', 'scheduler', 'system', 'system'),
(502, 'scheduler:task:create',  '创建调度任务', 'scheduler', 'system', 'system'),
(503, 'scheduler:task:edit',    '编辑调度任务', 'scheduler', 'system', 'system'),
(504, 'scheduler:task:delete',  '删除调度任务', 'scheduler', 'system', 'system'),
(505, 'scheduler:task:trigger', '触发调度任务', 'scheduler', 'system', 'system'),
(506, 'scheduler:status:view',  '调度状态查看', 'scheduler', 'system', 'system'),
-- 监控
(601, 'monitor:overview:view', 'Dashboard 总览', 'monitor', 'system', 'system'),
(602, 'monitor:service:view',  '服务监控查看',   'monitor', 'system', 'system');

-- ------------------------------------------------------------
-- 4. 菜单树（严格对应规范 8.3 菜单结构）
-- ------------------------------------------------------------
INSERT INTO sys_menu (id, parent_id, menu_name, menu_type, path, component, icon, sort, permission_code, create_by, update_by) VALUES
-- 工作台（根）
(1,  0,  '工作台',         1, '/dashboard',        'dashboard/index',          'dashboard',  1, 'monitor:overview:view', 'system', 'system'),
-- 数据工程平台
(2,  1,  '数据工程平台',   1, '/de',               NULL,                       'database',   2, NULL,                  'system', 'system'),
(3,  2,  '数据源管理',     2, '/de/datasource',    'de/datasource/index',      'link',       1, 'de:datasource:list',  'system', 'system'),
(4,  2,  '数据采集',       2, '/de/ingestion',     'de/ingestion/index',       'cloud-sync', 2, 'de:ingestion:list',   'system', 'system'),
(5,  2,  'Kafka 管理',     2, '/de/kafka',         'de/kafka/index',           'message',    3, 'de:kafka:list',       'system', 'system'),
(6,  2,  'Flink 实时计算', 2, '/de/streaming',     'de/streaming/index',       'thunderbolt', 4, 'de:flink:list',      'system', 'system'),
(7,  2,  'Iceberg 湖仓管理', 2, '/de/lakehouse',   'de/lakehouse/index',       'hdd',        5, 'de:iceberg:list',     'system', 'system'),
(8,  2,  'Spark 离线计算', 2, '/de/batch',         'de/batch/index',           'cluster',    6, 'de:spark:list',       'system', 'system'),
(9,  2,  'Doris 数据服务', 2, '/de/serving',       'de/serving/index',         'bar-chart',  7, 'de:doris:list',       'system', 'system'),
(10, 2,  '数据治理',       2, '/de/governance',    'de/governance/index',      'safety',     8, 'de:quality:list',     'system', 'system'),
-- 机器学习平台
(11, 1,  '机器学习平台',   1, '/ml',               NULL,                       'experiment', 3, NULL,                  'system', 'system'),
(12, 11, '数据集管理',     2, '/ml/datasets',      'ml/datasets/index',        'folder',     1, 'ml:dataset:list',     'system', 'system'),
(13, 11, '特征工程',       2, '/ml/features',      'ml/features/index',        'tool',       2, 'ml:feature:list',     'system', 'system'),
(14, 11, '算法中心',       2, '/ml/algorithms',    'ml/algorithms/index',      'function',   3, 'ml:algorithm:list',   'system', 'system'),
(15, 11, '模型训练',       2, '/ml/training',      'ml/training/index',        'rocket',     4, 'ml:training:list',    'system', 'system'),
(16, 11, '模型评估',       2, '/ml/evaluation',    'ml/evaluation/index',      'audit',      5, 'ml:evaluation:list',  'system', 'system'),
(17, 11, '实验管理',       2, '/ml/experiments',   'ml/experiments/index',     'flask',      6, 'ml:experiment:list',  'system', 'system'),
(18, 11, '模型注册',       2, '/ml/models',        'ml/models/index',          'appstore',   7, 'ml:model:list',       'system', 'system'),
(19, 11, '模型部署',       2, '/ml/deployments',   'ml/deployments/index',     'cloud-server', 8, 'ml:deployment:list', 'system', 'system'),
(20, 11, '推理监控',       2, '/ml/inference',     'ml/inference/index',       'monitor',    9, 'ml:inference:list',   'system', 'system'),
-- 人工智能平台
(21, 1,  '人工智能平台',   1, '/ai',               NULL,                       'robot',      4, NULL,                  'system', 'system'),
(22, 21, '模型管理',       2, '/ai/models',        'ai/models/index',          'cpu',        1, 'ai:model:list',       'system', 'system'),
(23, 21, 'Embedding',      2, '/ai/embedding',     'ai/embedding/index',       'deployment-unit', 2, 'ai:embedding:list', 'system', 'system'),
(24, 21, '知识库管理',     2, '/ai/knowledge-bases', 'ai/knowledge/index',     'book',       3, 'ai:knowledge:list',   'system', 'system'),
(25, 21, '文档管理',       2, '/ai/documents',     'ai/documents/index',       'file-text',  4, 'ai:document:list',    'system', 'system'),
(26, 21, 'RAG 管理',       2, '/ai/rag',           'ai/rag/index',             'search',     5, 'ai:rag:query',        'system', 'system'),
(27, 21, 'Agent 管理',     2, '/ai/agents',        'ai/agents/index',          'android',    6, 'ai:agent:list',       'system', 'system'),
(28, 21, '工作流设计',     2, '/ai/workflows',     'ai/workflows/index',       'partition',  7, 'ai:workflow:list',    'system', 'system'),
(29, 21, '智能问数',       2, '/ai/ask-data',      'ai/askdata/index',         'console-sql', 8, 'ai:askdata:query',   'system', 'system'),
(30, 21, '智能问答',       2, '/ai/chat',          'ai/chat/index',            'comment',    9, 'ai:chat:list',        'system', 'system'),
-- 任务调度 / 系统监控
(31, 1,  '任务调度',       2, '/scheduler',        'scheduler/index',          'schedule',   5, 'scheduler:task:list', 'system', 'system'),
(32, 1,  '系统监控',       2, '/monitoring',       'monitoring/index',         'fund',       6, 'monitor:service:view', 'system', 'system'),
-- 系统管理
(33, 1,  '系统管理',       1, '/system',           NULL,                       'setting',    7, NULL,                  'system', 'system'),
(34, 33, '用户管理',       2, '/system/users',     'system/users/index',       'user',       1, 'system:user:list',    'system', 'system'),
(35, 33, '角色管理',       2, '/system/roles',     'system/roles/index',       'team',       2, 'system:role:list',    'system', 'system'),
(36, 33, '权限管理',       2, '/system/permissions', 'system/permissions/index', 'key',      3, 'system:permission:list', 'system', 'system'),
(37, 33, '菜单管理',       2, '/system/menus',     'system/menus/index',       'menu',       4, 'system:menu:list',    'system', 'system'),
(38, 33, '操作日志',       2, '/system/logs',      'system/logs/index',        'file-search', 5, 'system:log:list',    'system', 'system');

-- ------------------------------------------------------------
-- 5. 用户-角色：admin → admin 角色
-- ------------------------------------------------------------
INSERT INTO sys_user_role (id, user_id, role_id, create_by, update_by)
VALUES (1, 1, 1, 'system', 'system');

-- ------------------------------------------------------------
-- 6. 角色-权限
-- id 规则：role_id * 10000 + permission_id（保证唯一）
-- ------------------------------------------------------------
-- admin：全部权限
INSERT INTO sys_role_permission (id, role_id, permission_id, create_by, update_by)
SELECT 10000 + p.id, 1, p.id, 'system', 'system'
FROM sys_permission p WHERE p.deleted = 0;

-- data_engineer：数据工程 + 调度 + 监控
INSERT INTO sys_role_permission (id, role_id, permission_id, create_by, update_by)
SELECT 20000 + p.id, 2, p.id, 'system', 'system'
FROM sys_permission p
WHERE p.deleted = 0 AND p.module IN ('de', 'scheduler', 'monitor');

-- ml_engineer：机器学习 + 监控 + 数据源/元数据只读
INSERT INTO sys_role_permission (id, role_id, permission_id, create_by, update_by)
SELECT 30000 + p.id, 3, p.id, 'system', 'system'
FROM sys_permission p
WHERE p.deleted = 0 AND (p.module IN ('ml', 'monitor')
   OR p.permission_code IN ('de:datasource:list', 'de:metadata:list', 'de:lineage:list'));

-- ai_engineer：人工智能 + 监控 + Doris/元数据只读（智能问数依赖）
INSERT INTO sys_role_permission (id, role_id, permission_id, create_by, update_by)
SELECT 40000 + p.id, 4, p.id, 'system', 'system'
FROM sys_permission p
WHERE p.deleted = 0 AND (p.module IN ('ai', 'monitor')
   OR p.permission_code IN ('de:doris:list', 'de:doris:query', 'de:metadata:list'));

-- viewer：全部列表/查看类 + 只读查询
INSERT INTO sys_role_permission (id, role_id, permission_id, create_by, update_by)
SELECT 50000 + p.id, 5, p.id, 'system', 'system'
FROM sys_permission p
WHERE p.deleted = 0 AND (
      p.permission_code LIKE '%:list'
   OR p.permission_code LIKE '%:view'
   OR p.permission_code IN ('ai:rag:query', 'ai:askdata:query', 'ai:chat:query',
                            'de:doris:query', 'de:iceberg:query'));

-- ------------------------------------------------------------
-- 7. 示例数据源：mysql:3306/shop（开发默认账号，生产必须替换）
-- ------------------------------------------------------------
INSERT INTO de_datasource (id, name, type, host, port, database_name, username, password,
                           jdbc_params, description, status, create_by, update_by)
VALUES (1, '示例电商 MySQL（shop）', 'MYSQL', 'mysql', 3306, 'shop', 'shop', 'shop_dev_pwd',
        'useSSL=false&serverTimezone=Asia/Shanghai&allowPublicKeyRetrieval=true',
        '电商示例业务库：orders/users/products（sql/mysql/01_shop.sql 初始化）', 1, 'system', 'system');

-- ------------------------------------------------------------
-- 8. 初始 Kafka Topic 登记（规范 4.3；实际创建由 ingestion 模块 AdminClient 执行）
-- ------------------------------------------------------------
INSERT INTO de_kafka_topic (id, topic_name, partitions, replication_factor, description, create_by, update_by) VALUES
(1, 'ods.orders',        3, 1, 'ODS 订单 CDC（Debezium JSON）', 'system', 'system'),
(2, 'ods.users',         3, 1, 'ODS 用户 CDC', 'system', 'system'),
(3, 'ods.products',      3, 1, 'ODS 商品 CDC', 'system', 'system'),
(4, 'dwd.order_detail',  3, 1, 'DWD 订单明细事件', 'system', 'system'),
(5, 'dwd.user_detail',   3, 1, 'DWD 用户明细事件', 'system', 'system'),
(6, 'dws.order_summary', 3, 1, 'DWS 订单分钟聚合', 'system', 'system'),
(7, 'dws.sales_summary', 3, 1, 'DWS 销售分钟聚合', 'system', 'system');

-- ------------------------------------------------------------
-- 9. 默认 Iceberg Catalog（JdbcCatalog + MinIO，契约 §8）
-- S3 密钥从环境变量 AWS_ACCESS_KEY_ID/AWS_SECRET_ACCESS_KEY 读取，不落库
-- ------------------------------------------------------------
INSERT INTO de_iceberg_catalog (id, name, catalog_type, uri, warehouse, s3_endpoint, properties,
                                description, status, create_by, update_by)
VALUES (1, 'default', 'JDBC',
        'jdbc:postgresql://postgres:5432/iceberg_catalog',
        's3://warehouse/', 'http://minio:9000',
        '{"s3.path-style-access":"true","jdbc.user":"idap"}',
        '默认湖仓 Catalog：warehouse/{ods,dwd,dim,dws,ads} 分层', 1, 'system', 'system');
