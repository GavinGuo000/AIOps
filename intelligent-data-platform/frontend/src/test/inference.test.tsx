/**
 * 推理监控页测试（vitest + testing-library，mock API）
 * 覆盖：缓存统计真实渲染 / 未选模型时预测按钮禁用 / 表单模式完整预测调用与结果渲染
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/api/ml', () => ({
  listModels: vi.fn(),
  listModelVersions: vi.fn(),
  inferenceCache: vi.fn(),
  predict: vi.fn(),
  batchPredict: vi.fn(),
  listInferenceLogs: vi.fn(),
}));

import * as mlApi from '@/api/ml';
import MlInferencePage from '@/pages/ml/inference';
import { useAuthStore } from '@/stores/auth';
import type { MlModelRow, MlModelVersionRow, MlPredictResult } from '@/types/ml';

const model: MlModelRow = {
  id: 1,
  name: 'linear-demo',
  framework: 'sklearn',
  taskType: 'regression',
  latestVersion: 'v1',
  status: 'ACTIVE',
};

const version: MlModelVersionRow = {
  id: 11,
  modelId: 1,
  version: 'v1',
  stage: 'PRODUCTION',
};

const predictResult: MlPredictResult = {
  modelId: 1,
  modelName: 'linear-demo',
  modelVersion: 'v1',
  taskType: 'regression',
  predictions: [10.5],
  count: 1,
  latencyMs: 8,
  dorisWritten: false,
};

beforeEach(() => {
  localStorage.clear();
  useAuthStore.getState().clearAuth();
  // admin 角色 → Auth 按钮全部可见
  useAuthStore.getState().setAuth('tk', {
    id: 1,
    username: 'admin',
    nickname: '管理员',
    roles: ['admin'],
    permissions: [],
  });
  vi.clearAllMocks();
  vi.mocked(mlApi.listModels).mockResolvedValue({ records: [model], total: 1, page: 1, size: 500 });
  vi.mocked(mlApi.listModelVersions).mockResolvedValue([version]);
  vi.mocked(mlApi.inferenceCache).mockResolvedValue({ hits: 12, misses: 3, currsize: 2, maxsize: 8 });
  vi.mocked(mlApi.predict).mockResolvedValue(predictResult);
  vi.mocked(mlApi.listInferenceLogs).mockResolvedValue({ records: [], total: 0, page: 1, size: 10 });
});

describe('推理监控页', () => {
  it('加载并渲染 LRU 缓存统计', async () => {
    render(<MlInferencePage />);

    expect(await screen.findByText('缓存命中')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('2 / 8')).toBeInTheDocument();
    expect(mlApi.inferenceCache).toHaveBeenCalledTimes(1);
  });

  it('未选择模型时执行预测按钮禁用', async () => {
    render(<MlInferencePage />);
    await screen.findByText('缓存命中');

    expect(screen.getByRole('button', { name: /执行预测/ })).toBeDisabled();
    expect(mlApi.predict).not.toHaveBeenCalled();
  });

  it('表单模式：选择模型并填写特征后调用 predict 并渲染预测值', async () => {
    render(<MlInferencePage />);
    await waitFor(() => expect(mlApi.listModels).toHaveBeenCalled());

    // 打开模型下拉并选择
    const modelSelect = document.querySelectorAll('.ant-select')[0];
    fireEvent.mouseDown(modelSelect.querySelector('.ant-select-selector')!);
    fireEvent.click(await screen.findByText('linear-demo（sklearn · #1）'));

    // 填写一条特征 x = 3（数值字面量应解析为 number）
    fireEvent.change(screen.getByPlaceholderText('特征名，如 amount'), { target: { value: 'x' } });
    fireEvent.change(screen.getByPlaceholderText('值（数值/布尔按 JSON 字面量解析），如 99.9'), { target: { value: '3' } });

    fireEvent.click(screen.getByRole('button', { name: /执行预测/ }));

    await waitFor(() =>
      expect(mlApi.predict).toHaveBeenCalledWith({
        modelId: 1,
        modelName: 'linear-demo',
        modelVersion: undefined,
        features: [{ x: 3 }],
        writeToDoris: false,
      }),
    );
    expect(await screen.findByText('10.5')).toBeInTheDocument();
  });
});
