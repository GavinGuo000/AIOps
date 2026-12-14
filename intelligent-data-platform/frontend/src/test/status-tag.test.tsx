/**
 * 统一状态标签测试
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import StatusTag from '@/components/StatusTag';

describe('StatusTag', () => {
  it('已知状态映射为中文文案', () => {
    render(<StatusTag status="RUNNING" />);
    expect(screen.getByText('运行中')).toBeInTheDocument();
  });

  it('未连接状态明确展示', () => {
    render(<StatusTag status="DISCONNECTED" />);
    expect(screen.getByText('未连接')).toBeInTheDocument();
  });

  it('未知状态原样展示不吞信息', () => {
    render(<StatusTag status="SOME_NEW_STATE" />);
    expect(screen.getByText('SOME_NEW_STATE')).toBeInTheDocument();
  });

  it('支持自定义映射（如数字状态）', () => {
    render(<StatusTag status={1} map={{ '1': ['启用', 'green'], '0': ['禁用', 'red'] }} />);
    expect(screen.getByText('启用')).toBeInTheDocument();
  });

  it('空值展示占位符', () => {
    render(<StatusTag status={null} />);
    expect(screen.getByText('-')).toBeInTheDocument();
  });
});
