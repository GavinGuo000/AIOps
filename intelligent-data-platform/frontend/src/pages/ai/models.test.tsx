/**
 * 模型管理页面测试（vitest + testing-library）
 * 1) mock @/api/ai 后渲染列表行数据；
 * 2) 注入 admin 权限后打开新增弹窗，空表单提交触发必填校验且不调用创建接口。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AiModelsPage from './models';
import { useAuthStore } from '@/stores/auth';
import type { UserInfo } from '@/types/system';
import type { AiModelConfigRow } from '@/types/ai';
import * as aiApi from '@/api/ai';

vi.mock('@/api/ai', () => ({
  listAiModels: vi.fn(),
  getAiModel: vi.fn(),
  createAiModel: vi.fn(),
  updateAiModel: vi.fn(),
  deleteAiModel: vi.fn(),
  testAiModel: vi.fn(),
  chatAiModel: vi.fn(),
}));

const row: AiModelConfigRow = {
  id: 1,
  name: 'ollama-default',
  provider: 'ollama',
  model_name: 'qwen2.5:7b',
  base_url: 'http://ollama:11434',
  api_key_env: '',
  temperature: 0.7,
  max_tokens: 2048,
  timeout_seconds: 120,
  enabled: 1,
  is_default: 1,
  remark: '',
};

const adminUser: UserInfo = {
  id: 1,
  username: 'admin',
  nickname: '管理员',
  roles: ['admin'],
  permissions: [],
};

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().setAuth('tk', adminUser);
  vi.mocked(aiApi.listAiModels).mockResolvedValue({ records: [row], total: 1, page: 1, size: 10 });
});

describe('模型管理页', () => {
  it('挂载后渲染列表行（名称/模型/供应商）', async () => {
    render(<AiModelsPage />);
    expect(await screen.findByText('ollama-default')).toBeInTheDocument();
    expect(screen.getByText('qwen2.5:7b')).toBeInTheDocument();
    expect(screen.getByText('ollama')).toBeInTheDocument();
    expect(aiApi.listAiModels).toHaveBeenCalledWith(expect.objectContaining({ page: 1, size: 10 }));
  });

  it('新增弹窗空表单提交触发必填校验，且不调用创建接口', async () => {
    const user = userEvent.setup();
    render(<AiModelsPage />);
    await screen.findByText('ollama-default');

    await user.click(screen.getByRole('button', { name: /新增模型配置/ }));
    const saveBtn = await screen.findByRole('button', { name: '保存' });
    await user.click(saveBtn);

    expect(await screen.findByText('请输入配置名称')).toBeInTheDocument();
    expect(await screen.findByText('请输入模型名称')).toBeInTheDocument();
    expect(aiApi.createAiModel).not.toHaveBeenCalled();
  });
});
