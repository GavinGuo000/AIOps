/**
 * Agent 工作流设计（契约 §9 /ai/agents/{code}，reactflow 11 画布）
 * 节点类型：LLM / RETRIEVAL / TOOL / CONDITION / HUMAN_CONFIRM；
 * 属性抽屉编辑 label + params（JSON 校验）；连线/删除用 reactflow 原生交互。
 * 重要偏差：ai-api 当前未实现 Agent CRUD（PUT /ai/agents/{code} 会报错），
 * 保存时先调后端，失败则提示并落 localStorage 草稿（key: idap-agent-workflow-drafts），
 * 同时支持 JSON 导出/导入，后端补齐后可直接提交。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
} from 'reactflow';
import type { Connection, Edge, Node } from 'reactflow';
import 'reactflow/dist/style.css';
import {
  Alert,
  Button,
  Col,
  Drawer,
  Dropdown,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  PartitionOutlined,
  PlusOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import PageContainer from '@/components/PageContainer';
import Auth from '@/components/Auth';
import * as agentApi from '@/api/agent';
import type { AiAgentRow } from '@/types/ai';

/** localStorage 草稿键（后端 PUT 未实现时的兜底存储） */
const DRAFT_KEY = 'idap-agent-workflow-drafts';

/** 节点类型定义（画布面板） */
const NODE_KINDS = [
  { kind: 'LLM', label: '大模型', color: '#1677ff' },
  { kind: 'RETRIEVAL', label: '知识检索', color: '#722ed1' },
  { kind: 'TOOL', label: '工具调用', color: '#13c2c2' },
  { kind: 'CONDITION', label: '条件分支', color: '#fa8c16' },
  { kind: 'HUMAN_CONFIRM', label: '人工确认', color: '#eb2f96' },
] as const;

type NodeKind = (typeof NODE_KINDS)[number]['kind'];

/** 画布节点业务数据 */
interface FlowNodeData {
  label: string;
  kind: NodeKind;
  params: Record<string, unknown>;
}

/** 草稿结构 */
interface WorkflowDraft {
  nodes: Node<FlowNodeData>[];
  edges: Edge[];
  saved_at: string;
}

/** 生成节点/边 id */
function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 读取全部草稿 */
function readDrafts(): Record<string, WorkflowDraft> {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WorkflowDraft>) : {};
  } catch {
    return {};
  }
}

/** 写入指定 Agent 草稿 */
function writeDraft(code: string, draft: WorkflowDraft): void {
  const all = readDrafts();
  all[code] = draft;
  localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
}

/** 删除指定 Agent 草稿 */
function removeDraft(code: string): void {
  const all = readDrafts();
  delete all[code];
  localStorage.setItem(DRAFT_KEY, JSON.stringify(all));
}

/** 由 Agent 配置初始化画布：LLM 主节点 + 白名单工具节点 */
function seedFromAgent(agent: AiAgentRow): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const llmNode: Node<FlowNodeData> = {
    id: genId('n'),
    position: { x: 120, y: 160 },
    data: {
      label: `${agent.name}（LLM）`,
      kind: 'LLM',
      params: { model_config_id: agent.model_config_id, system_prompt: agent.system_prompt?.slice(0, 200) },
    },
  };
  const nodes: Node<FlowNodeData>[] = [llmNode];
  const edges: Edge[] = [];
  (agent.tool_whitelist ?? []).forEach((tool, i) => {
    const toolNode: Node<FlowNodeData> = {
      id: genId('n'),
      position: { x: 420, y: 40 + i * 110 },
      data: { label: tool, kind: 'TOOL', params: { tool } },
    };
    nodes.push(toolNode);
    edges.push({ id: genId('e'), source: llmNode.id, target: toolNode.id, animated: false });
  });
  return { nodes, edges };
}

export default function AgentWorkflowPage() {
  const [agents, setAgents] = useState<AiAgentRow[]>([]);
  const [agentCode, setAgentCode] = useState<string | undefined>();
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNodeData>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [drafts, setDrafts] = useState<Record<string, WorkflowDraft>>({});

  /* ---------- 属性抽屉 ---------- */
  const [editingNode, setEditingNode] = useState<Node<FlowNodeData> | null>(null);
  const [propForm] = Form.useForm<{ label: string; params_text: string }>();

  /* ---------- 导入 ---------- */
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    agentApi
      .listAgents()
      .then((res) => setAgents(res ?? []))
      .catch(() => setAgents([]));
    setDrafts(readDrafts());
  }, []);

  /** 选择 Agent：优先加载本地草稿，否则按 Agent 配置初始化 */
  const handleSelectAgent = async (code: string) => {
    setAgentCode(code);
    const draft = drafts[code];
    if (draft) {
      setNodes(draft.nodes);
      setEdges(draft.edges);
      message.info(`已载入「${code}」本地草稿（${draft.saved_at}）`);
      return;
    }
    try {
      const agent = await agentApi.getAgent(code);
      const seed = seedFromAgent(agent);
      setNodes(seed.nodes);
      setEdges(seed.edges);
    } catch {
      // 拦截器已提示；退化为空画布
      setNodes([]);
      setEdges([]);
    }
  };

  const onConnect = useCallback(
    (conn: Connection) => setEdges((eds) => addEdge({ ...conn, id: genId('e') }, eds)),
    [setEdges],
  );

  /** 添加节点（按类型从面板落点，错开坐标避免重叠） */
  const addNode = (kind: NodeKind) => {
    const meta = NODE_KINDS.find((k) => k.kind === kind)!;
    const node: Node<FlowNodeData> = {
      id: genId('n'),
      position: { x: 120 + (nodes.length % 4) * 180, y: 80 + (nodes.length % 6) * 90 },
      data: { label: meta.label, kind, params: {} },
    };
    setNodes((prev) => [...prev, node]);
  };

  /** 打开属性抽屉 */
  const openProps = (node: Node<FlowNodeData>) => {
    setEditingNode(node);
    propForm.setFieldsValue({
      label: node.data.label,
      params_text: JSON.stringify(node.data.params ?? {}, null, 2),
    });
  };

  /** 保存属性（params 必须为合法 JSON 对象） */
  const handlePropsSave = async () => {
    if (!editingNode) return;
    let values: { label: string; params_text: string };
    try {
      values = await propForm.validateFields();
    } catch {
      return; // 校验失败由 antd 展示字段错误
    }
    let params: unknown;
    try {
      params = JSON.parse(values.params_text || '{}');
    } catch {
      propForm.setFields([{ name: 'params_text', errors: ['参数不是合法 JSON'] }]);
      return;
    }
    if (typeof params !== 'object' || params === null || Array.isArray(params)) {
      propForm.setFields([{ name: 'params_text', errors: ['参数须为 JSON 对象'] }]);
      return;
    }
    setNodes((prev) =>
      prev.map((n) => (n.id === editingNode.id ? { ...n, data: { ...n.data, label: values.label, params: params as Record<string, unknown> } } : n)),
    );
    setEditingNode(null);
  };

  const deleteNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter((e) => e.source !== id && e.target !== id));
    setEditingNode(null);
  };

  /** 保存：先调后端 PUT（当前未实现会失败），无论成败都落本地草稿 */
  const handleSave = async () => {
    if (!agentCode) {
      message.warning('请先选择 Agent');
      return;
    }
    const draft: WorkflowDraft = { nodes, edges, saved_at: new Date().toLocaleString() };
    try {
      await agentApi.saveAgentWorkflow(agentCode, {
        workflow: { nodes, edges },
      });
      writeDraft(agentCode, draft);
      setDrafts(readDrafts());
      message.success('工作流已保存到后端');
    } catch {
      // 缺陷：ai-api 未实现 PUT /ai/agents/{code}，拦截器已提示错误
      writeDraft(agentCode, draft);
      setDrafts(readDrafts());
      Modal.warning({
        title: '后端保存失败，已存为本地草稿',
        content: 'ai-api 尚未提供 Agent 配置写接口（PUT /ai/agents/{code}）。工作流已保存到浏览器 localStorage，可用「导出 JSON」留存，待后端补齐后重新保存。',
      });
    }
  };

  /** 导出 JSON 文件 */
  const handleExport = () => {
    const blob = new Blob([JSON.stringify({ nodes, edges }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workflow-${agentCode ?? 'draft'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** 导入 JSON 文本（文件选择或粘贴均可） */
  const applyImport = (text: string) => {
    try {
      const data = JSON.parse(text) as { nodes?: Node<FlowNodeData>[]; edges?: Edge[] };
      if (!Array.isArray(data.nodes)) throw new Error('nodes 必须为数组');
      setNodes(data.nodes);
      setEdges(Array.isArray(data.edges) ? data.edges : []);
      setImportOpen(false);
      setImportText('');
      message.success(`已导入 ${data.nodes.length} 个节点`);
    } catch (e) {
      message.error(`导入失败：${e instanceof Error ? e.message : 'JSON 解析错误'}`);
    }
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => applyImport(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  const draftMenuItems = useMemo(
    () =>
      Object.entries(drafts).map(([code, d]) => ({
        key: code,
        label: (
          <Space>
            <span>{code}</span>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {d.nodes.length} 节点 · {d.saved_at}
            </Typography.Text>
          </Space>
        ),
      })),
    [drafts],
  );

  return (
    <PageContainer
      title="工作流设计"
      description="Agent 图编排（LLM / 检索 / 工具 / 条件 / 人工确认）。后端写接口未就绪时自动降级为本地草稿"
      extra={
        <Space wrap>
          <Select
            style={{ width: 220 }}
            placeholder="选择 Agent"
            value={agentCode}
            onChange={handleSelectAgent}
            options={agents.map((a) => ({ label: `${a.name}（${a.code}）`, value: a.code }))}
          />
          <Dropdown
            menu={{
              items: draftMenuItems,
              onClick: ({ key }) => void handleSelectAgent(String(key)),
            }}
            disabled={draftMenuItems.length === 0}
          >
            <Button>本地草稿（{draftMenuItems.length}）</Button>
          </Dropdown>
          <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
            导入 JSON
          </Button>
          <Button icon={<DownloadOutlined />} onClick={handleExport} disabled={nodes.length === 0}>
            导出 JSON
          </Button>
          <Auth code="ai:workflow:edit">
            <Button type="primary" icon={<SaveOutlined />} onClick={() => void handleSave()} disabled={!agentCode}>
              保存
            </Button>
          </Auth>
        </Space>
      }
    >
      <Row gutter={12}>
        {/* 节点面板 */}
        <Col xs={24} md={4}>
          <div style={{ marginBottom: 8, color: 'rgba(0,0,0,0.45)', fontSize: 12 }}>
            <PartitionOutlined /> 节点类型
          </div>
          <Space direction="vertical" style={{ width: '100%' }}>
            {NODE_KINDS.map((k) => (
              <Button key={k.kind} block icon={<PlusOutlined />} onClick={() => addNode(k.kind)}>
                <Tag color={k.color} style={{ marginRight: 4 }}>
                  {k.kind}
                </Tag>
                {k.label}
              </Button>
            ))}
          </Space>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 12 }}>
            画布：拖拽移动节点，端点连线，选中后 Delete 键删除；双击节点编辑属性。
          </Typography.Paragraph>
        </Col>

        {/* 画布 */}
        <Col xs={24} md={20}>
          <div
            style={{
              height: 560,
              border: '1px solid rgba(128,128,128,0.25)',
              borderRadius: 8,
              overflow: 'hidden',
            }}
          >
            {nodes.length === 0 ? (
              <Empty
                style={{ paddingTop: 160 }}
                description={agentCode ? '空画布：从左侧添加节点，或选择 Agent 载入配置' : '请先在右上角选择 Agent 初始化画布'}
              />
            ) : (
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeDoubleClick={(_, node) => openProps(node as Node<FlowNodeData>)}
                fitView
              >
                <Background />
                <Controls />
                <MiniMap
                  nodeColor={(n) => NODE_KINDS.find((k) => k.kind === (n.data as FlowNodeData)?.kind)?.color ?? '#999'}
                />
              </ReactFlow>
            )}
          </div>
        </Col>
      </Row>

      {/* 属性编辑抽屉 */}
      <Drawer
        title={`节点属性${editingNode ? ` - ${editingNode.data.kind}` : ''}`}
        width={480}
        open={!!editingNode}
        onClose={() => setEditingNode(null)}
        extra={
          editingNode && (
            <Popconfirm title="删除该节点及其连线？" onConfirm={() => deleteNode(editingNode.id)} okText="删除" cancelText="取消">
              <Button danger size="small" icon={<DeleteOutlined />}>
                删除节点
              </Button>
            </Popconfirm>
          )
        }
      >
        <Form form={propForm} layout="vertical">
          <Form.Item
            name="label"
            label="节点名称"
            rules={[
              { required: true, message: '请输入节点名称' },
              { max: 64, message: '名称不超过 64 个字符' },
            ]}
          >
            <Input placeholder="如 生成 SQL" allowClear />
          </Form.Item>
          <Form.Item
            name="params_text"
            label="参数（JSON 对象）"
            extra='示例：{"temperature": 0.2, "tool": "sql_execute"}'
            rules={[{ required: true, message: '请输入参数 JSON（可为空对象 {}）' }]}
          >
            <Input.TextArea rows={10} style={{ fontFamily: 'monospace', fontSize: 12 }} />
          </Form.Item>
          <Button type="primary" block onClick={() => void handlePropsSave()}>
            应用属性
          </Button>
        </Form>
      </Drawer>

      {/* 导入 JSON 弹窗 */}
      <Modal
        title="导入工作流 JSON"
        open={importOpen}
        onOk={() => applyImport(importText)}
        onCancel={() => setImportOpen(false)}
        okText="导入"
        cancelText="取消"
        width={640}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message='结构：{"nodes":[{"id","position":{"x","y"},"data":{"label","kind","params"}}],"edges":[{"id","source","target"}]}'
          action={
            <Button size="small" onClick={() => fileInputRef.current?.click()}>
              选择文件
            </Button>
          }
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportFile(f);
            e.target.value = '';
          }}
        />
        <Input.TextArea
          rows={12}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
          placeholder="或在此粘贴导出的 JSON"
          style={{ fontFamily: 'monospace', fontSize: 12 }}
        />
      </Modal>
    </PageContainer>
  );
}
