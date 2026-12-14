-- ============================================================
-- 01_system.sql：系统管理 7 张表（契约 §7/§9.1，归属 backend-core）
-- 公共字段：id/create_time/update_time/create_by/update_by/deleted
-- 日志表 sys_operation_log 例外：不带 deleted/update 字段，保留 90 天
-- id 由 Java 雪花算法生成（BIGINT，非自增）
-- ============================================================

-- ------------------------------------------------------------
-- 1. 用户表
-- ------------------------------------------------------------
CREATE TABLE sys_user (
    id          BIGINT PRIMARY KEY,
    username    VARCHAR(64)  NOT NULL,
    password    VARCHAR(128) NOT NULL,
    nickname    VARCHAR(64),
    email       VARCHAR(128),
    phone       VARCHAR(32),
    status      SMALLINT     NOT NULL DEFAULT 1,
    remark      VARCHAR(255),
    create_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by   VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by   VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted     SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_sys_user_username ON sys_user (username) WHERE deleted = 0;
CREATE INDEX idx_sys_user_status ON sys_user (status);
CREATE INDEX idx_sys_user_create_time ON sys_user (create_time);

COMMENT ON TABLE sys_user IS '系统用户表';
COMMENT ON COLUMN sys_user.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_user.username IS '用户名（未删除记录内唯一）';
COMMENT ON COLUMN sys_user.password IS 'BCrypt 密码哈希，禁止明文';
COMMENT ON COLUMN sys_user.nickname IS '昵称';
COMMENT ON COLUMN sys_user.email IS '邮箱';
COMMENT ON COLUMN sys_user.phone IS '手机号';
COMMENT ON COLUMN sys_user.status IS '状态：1 启用，0 禁用';
COMMENT ON COLUMN sys_user.remark IS '备注';
COMMENT ON COLUMN sys_user.create_time IS '创建时间';
COMMENT ON COLUMN sys_user.update_time IS '更新时间';
COMMENT ON COLUMN sys_user.create_by IS '创建人';
COMMENT ON COLUMN sys_user.update_by IS '更新人';
COMMENT ON COLUMN sys_user.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 2. 角色表
-- ------------------------------------------------------------
CREATE TABLE sys_role (
    id          BIGINT PRIMARY KEY,
    role_code   VARCHAR(64)  NOT NULL,
    role_name   VARCHAR(64)  NOT NULL,
    description VARCHAR(255),
    status      SMALLINT     NOT NULL DEFAULT 1,
    sort        INT          NOT NULL DEFAULT 0,
    create_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by   VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by   VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted     SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_sys_role_code ON sys_role (role_code) WHERE deleted = 0;

COMMENT ON TABLE sys_role IS '系统角色表';
COMMENT ON COLUMN sys_role.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_role.role_code IS '角色编码（admin/data_engineer/ml_engineer/ai_engineer/viewer）';
COMMENT ON COLUMN sys_role.role_name IS '角色名称';
COMMENT ON COLUMN sys_role.description IS '描述';
COMMENT ON COLUMN sys_role.status IS '状态：1 启用，0 禁用';
COMMENT ON COLUMN sys_role.sort IS '排序号';
COMMENT ON COLUMN sys_role.create_time IS '创建时间';
COMMENT ON COLUMN sys_role.update_time IS '更新时间';
COMMENT ON COLUMN sys_role.create_by IS '创建人';
COMMENT ON COLUMN sys_role.update_by IS '更新人';
COMMENT ON COLUMN sys_role.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 3. 权限表
-- ------------------------------------------------------------
CREATE TABLE sys_permission (
    id              BIGINT PRIMARY KEY,
    permission_code VARCHAR(128) NOT NULL,
    permission_name VARCHAR(128) NOT NULL,
    module          VARCHAR(32)  NOT NULL,
    description     VARCHAR(255),
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by       VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_sys_permission_code ON sys_permission (permission_code) WHERE deleted = 0;
CREATE INDEX idx_sys_permission_module ON sys_permission (module);

COMMENT ON TABLE sys_permission IS '系统权限表（权限编码形如 system:user:list、de:datasource:edit）';
COMMENT ON COLUMN sys_permission.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_permission.permission_code IS '权限编码（模块:资源:操作）';
COMMENT ON COLUMN sys_permission.permission_name IS '权限名称';
COMMENT ON COLUMN sys_permission.module IS '所属模块：system/de/ml/ai/scheduler/monitor';
COMMENT ON COLUMN sys_permission.description IS '描述';
COMMENT ON COLUMN sys_permission.create_time IS '创建时间';
COMMENT ON COLUMN sys_permission.update_time IS '更新时间';
COMMENT ON COLUMN sys_permission.create_by IS '创建人';
COMMENT ON COLUMN sys_permission.update_by IS '更新人';
COMMENT ON COLUMN sys_permission.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 4. 用户-角色关联表
-- ------------------------------------------------------------
CREATE TABLE sys_user_role (
    id          BIGINT PRIMARY KEY,
    user_id     BIGINT      NOT NULL,
    role_id     BIGINT      NOT NULL,
    create_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by   VARCHAR(64) NOT NULL DEFAULT 'system',
    update_by   VARCHAR(64) NOT NULL DEFAULT 'system',
    deleted     SMALLINT    NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_sys_user_role ON sys_user_role (user_id, role_id) WHERE deleted = 0;
CREATE INDEX idx_sys_user_role_role ON sys_user_role (role_id);

COMMENT ON TABLE sys_user_role IS '用户-角色关联表';
COMMENT ON COLUMN sys_user_role.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_user_role.user_id IS '用户 ID（sys_user.id）';
COMMENT ON COLUMN sys_user_role.role_id IS '角色 ID（sys_role.id）';
COMMENT ON COLUMN sys_user_role.create_time IS '创建时间';
COMMENT ON COLUMN sys_user_role.update_time IS '更新时间';
COMMENT ON COLUMN sys_user_role.create_by IS '创建人';
COMMENT ON COLUMN sys_user_role.update_by IS '更新人';
COMMENT ON COLUMN sys_user_role.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 5. 角色-权限关联表
-- ------------------------------------------------------------
CREATE TABLE sys_role_permission (
    id            BIGINT PRIMARY KEY,
    role_id       BIGINT      NOT NULL,
    permission_id BIGINT      NOT NULL,
    create_time   TIMESTAMPTZ NOT NULL DEFAULT now(),
    update_time   TIMESTAMPTZ NOT NULL DEFAULT now(),
    create_by     VARCHAR(64) NOT NULL DEFAULT 'system',
    update_by     VARCHAR(64) NOT NULL DEFAULT 'system',
    deleted       SMALLINT    NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uk_sys_role_permission ON sys_role_permission (role_id, permission_id) WHERE deleted = 0;
CREATE INDEX idx_sys_role_permission_perm ON sys_role_permission (permission_id);

COMMENT ON TABLE sys_role_permission IS '角色-权限关联表';
COMMENT ON COLUMN sys_role_permission.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_role_permission.role_id IS '角色 ID（sys_role.id）';
COMMENT ON COLUMN sys_role_permission.permission_id IS '权限 ID（sys_permission.id）';
COMMENT ON COLUMN sys_role_permission.create_time IS '创建时间';
COMMENT ON COLUMN sys_role_permission.update_time IS '更新时间';
COMMENT ON COLUMN sys_role_permission.create_by IS '创建人';
COMMENT ON COLUMN sys_role_permission.update_by IS '更新人';
COMMENT ON COLUMN sys_role_permission.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 6. 菜单表（树形，规范 8.3 菜单结构）
-- ------------------------------------------------------------
CREATE TABLE sys_menu (
    id              BIGINT PRIMARY KEY,
    parent_id       BIGINT       NOT NULL DEFAULT 0,
    menu_name       VARCHAR(64)  NOT NULL,
    menu_type       SMALLINT     NOT NULL DEFAULT 2,
    path            VARCHAR(128),
    component       VARCHAR(128),
    icon            VARCHAR(64),
    sort            INT          NOT NULL DEFAULT 0,
    permission_code VARCHAR(128),
    visible         SMALLINT     NOT NULL DEFAULT 1,
    status          SMALLINT     NOT NULL DEFAULT 1,
    create_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    update_time     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    create_by       VARCHAR(64)  NOT NULL DEFAULT 'system',
    update_by       VARCHAR(64)  NOT NULL DEFAULT 'system',
    deleted         SMALLINT     NOT NULL DEFAULT 0
);
CREATE INDEX idx_sys_menu_parent ON sys_menu (parent_id);

COMMENT ON TABLE sys_menu IS '系统菜单表（树形结构）';
COMMENT ON COLUMN sys_menu.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_menu.parent_id IS '父菜单 ID，根节点为 0';
COMMENT ON COLUMN sys_menu.menu_name IS '菜单名称';
COMMENT ON COLUMN sys_menu.menu_type IS '类型：1 目录，2 菜单，3 按钮';
COMMENT ON COLUMN sys_menu.path IS '前端路由路径';
COMMENT ON COLUMN sys_menu.component IS '前端组件路径';
COMMENT ON COLUMN sys_menu.icon IS '图标';
COMMENT ON COLUMN sys_menu.sort IS '排序号（升序）';
COMMENT ON COLUMN sys_menu.permission_code IS '关联权限编码';
COMMENT ON COLUMN sys_menu.visible IS '是否可见：1 可见，0 隐藏';
COMMENT ON COLUMN sys_menu.status IS '状态：1 启用，0 禁用';
COMMENT ON COLUMN sys_menu.create_time IS '创建时间';
COMMENT ON COLUMN sys_menu.update_time IS '更新时间';
COMMENT ON COLUMN sys_menu.create_by IS '创建人';
COMMENT ON COLUMN sys_menu.update_by IS '更新人';
COMMENT ON COLUMN sys_menu.deleted IS '逻辑删除：0 未删除，1 已删除';

-- ------------------------------------------------------------
-- 7. 操作日志表（日志类：无 deleted/update 公共字段）
-- 保留周期：默认 90 天，归档脚本见 scripts/migration
-- ------------------------------------------------------------
CREATE TABLE sys_operation_log (
    id             BIGINT PRIMARY KEY,
    user_id        BIGINT,
    username       VARCHAR(64),
    module         VARCHAR(64),
    operation      VARCHAR(128),
    method         VARCHAR(255),
    request_uri    VARCHAR(255),
    request_method VARCHAR(16),
    request_param  TEXT,
    ip             VARCHAR(64),
    status         SMALLINT,
    error_msg      VARCHAR(1000),
    cost_ms        BIGINT,
    create_time    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_sys_operation_log_time ON sys_operation_log (create_time);
CREATE INDEX idx_sys_operation_log_username ON sys_operation_log (username);
CREATE INDEX idx_sys_operation_log_module ON sys_operation_log (module);

COMMENT ON TABLE sys_operation_log IS '操作日志表（@OperationLog 切面写入；保留 90 天，定期归档清理）';
COMMENT ON COLUMN sys_operation_log.id IS '主键（雪花 ID）';
COMMENT ON COLUMN sys_operation_log.user_id IS '操作人用户 ID';
COMMENT ON COLUMN sys_operation_log.username IS '操作人用户名';
COMMENT ON COLUMN sys_operation_log.module IS '业务模块';
COMMENT ON COLUMN sys_operation_log.operation IS '操作描述';
COMMENT ON COLUMN sys_operation_log.method IS '目标方法（类名#方法名）';
COMMENT ON COLUMN sys_operation_log.request_uri IS '请求 URI';
COMMENT ON COLUMN sys_operation_log.request_method IS '请求方法（GET/POST/PUT/DELETE）';
COMMENT ON COLUMN sys_operation_log.request_param IS '请求参数 JSON（密码脱敏，截断 2000 字符）';
COMMENT ON COLUMN sys_operation_log.ip IS '客户端 IP';
COMMENT ON COLUMN sys_operation_log.status IS '结果状态：1 成功，0 失败';
COMMENT ON COLUMN sys_operation_log.error_msg IS '失败原因（截断 1000 字符）';
COMMENT ON COLUMN sys_operation_log.cost_ms IS '耗时（毫秒）';
COMMENT ON COLUMN sys_operation_log.create_time IS '操作时间';
