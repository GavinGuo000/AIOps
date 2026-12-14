/**
 * 数据治理页测试（vitest + testing-library，mock API）
 * 覆盖：规则列表渲染 / 执行规则调用与结果反馈并切换页签 / 新增表单必填校验
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/api/governance', () => ({
  listRules: vi.fn(),
  getRule: vi.fn(),
  createRule: vi.fn(),
  updateRule: vi.fn(),
  deleteRule: vi.fn(),
  executeRule: vi.fn(),
  listResults: vi.fn(),
  listMetadata: vi.fn(),
  getLineage: vi.fn(),
}));
vi.mock('@/api/datasource', () => ({
  listDatasources: vi.fn().mockResolvedValue({ records: [], total: 0, page: 1, size: 500 }),
}));
vi.mock('@/api/lakehouse', () => ({
  listCatalogs: vi.fn().mockResolvedValue({ records: [], total: 0, page: 1, size: 500 }),
}));

import * as governanceApi from '@/api/governance';
import GovernancePage from '@/pages/governance/index';
import { useAuthStore } from '@/stores/auth';
import type { QualityResult, QualityRule } from '@/types/datasource';

const rule: QualityRule = {
  id: 101,
  name: 'amount 区间校验',
  ruleType: 'RANGE',
  severity: 'ERROR',
  targetType: 'DORIS',
  databaseName: 'ads',
  tableName: 'ads_order_detail',
  columnName: 'amount',
  ruleExpression: '0,1000',
  enabled: 1,
};

const failedResult: QualityResult = {
  id: 201,
  ruleId: 101,
  passed: false,
  ruleName: 'amount 区间校验',
  targetTable: 'ads.ads_order_detail',
  status: 'FAIL',
  totalCount: 1000,
  passCount: 970,
  failCount: 30,
  passRate: 97,
  checkTime: '2026-12-14T10:00:00Z',
  detailJson: JSON.stringify([{ order_id: 1, amount: -5 }, { order_id: 2, amount: 2000 }]),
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
  vi.mocked(governanceApi.listRules).mockResolvedValue({ records: [rule], total: 1, page: 1, size: 10 });
  vi.mocked(governanceApi.listResults).mockResolvedValue({ records: [failedResult], total: 1, page: 1, size: 10 });
  vi.mocked(governanceApi.executeRule).mockResolvedValue(failedResult);
  vi.mocked(governanceApi.listMetadata).mockResolvedValue({ records: [], total: 0, page: 1, size: 10 });
});

describe('数据治理页', () => {
  it('质量规则列表按真实接口渲染，并展示执行/编辑/删除操作', async () => {
    render(<GovernancePage />);

    expect(await screen.findByText('amount 区间校验')).toBeInTheDocument();
    expect(screen.getByText('RANGE')).toBeInTheDocument();
    expect(screen.getByText('ads.ads_order_detail')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /执\s*行/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /编\s*辑/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /删\s*除/ })).toBeInTheDocument();
    expect(governanceApi.listRules).toHaveBeenCalledTimes(1);
  });

  it('执行质量规则：调用 execute 接口、反馈结果并切换到执行结果页签', async () => {
    render(<GovernancePage />);
    await screen.findByText('amount 区间校验');

    fireEvent.click(screen.getByRole('button', { name: /执\s*行/ }));
    await waitFor(() => expect(governanceApi.executeRule).toHaveBeenCalledWith(101));

    // 结果反馈（FAIL → 错误提示含失败行数与通过率）
    expect(await screen.findByText(/检查失败：失败 30 行/)).toBeInTheDocument();
    // 自动切换到执行结果页签并加载结果列表（通过率 97% 为结果表独有内容）
    await waitFor(() => expect(governanceApi.listResults).toHaveBeenCalled());
    expect(await screen.findByText('97%')).toBeInTheDocument();
  });

  it('新增规则空表单提交触发行内校验，不发起创建请求', async () => {
    render(<GovernancePage />);
    fireEvent.click(await screen.findByRole('button', { name: /新增质量规则/ }));
    fireEvent.click(await screen.findByRole('button', { name: /保\s*存/ }));

    expect(await screen.findByText('请输入规则名称')).toBeInTheDocument();
    expect(governanceApi.createRule).not.toHaveBeenCalled();
  });
});
