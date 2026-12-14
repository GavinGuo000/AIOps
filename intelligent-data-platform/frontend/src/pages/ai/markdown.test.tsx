/**
 * 轻量 Markdown 渲染组件测试：标题 / 围栏代码块 / 有序无序列表 / 加粗斜体 / 链接 / 空内容
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Markdown from './markdown';

describe('Markdown 渲染组件', () => {
  it('渲染标题、段落与行内加粗/斜体', () => {
    const { container } = render(
      <Markdown content={'# 一级标题\n\n这是 **加粗** 和 *斜体* 文本。'} />,
    );
    expect(screen.getByText('一级标题')).toBeInTheDocument();
    expect(container.querySelector('strong')?.textContent).toBe('加粗');
    expect(container.querySelector('em')?.textContent).toBe('斜体');
    expect(container.querySelector('p')).not.toBeNull();
  });

  it('渲染围栏代码块（保留换行，不注入 HTML）', () => {
    const { container } = render(<Markdown content={'```sql\nSELECT 1;\nSELECT 2;\n```'} />);
    const code = container.querySelector('pre code');
    expect(code?.textContent).toBe('SELECT 1;\nSELECT 2;');
  });

  it('渲染无序与有序列表', () => {
    const { container } = render(<Markdown content={'- 条目A\n- 条目B\n\n1. 第一\n2. 第二'} />);
    expect(container.querySelectorAll('ul li')).toHaveLength(2);
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(screen.getByText('条目A')).toBeInTheDocument();
  });

  it('渲染链接（新窗口打开 + noreferrer）', () => {
    const { container } = render(<Markdown content={'[文档](https://example.com)'} />);
    const a = container.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.getAttribute('rel')).toBe('noreferrer');
  });

  it('行内代码渲染为 code 元素', () => {
    const { container } = render(<Markdown content={'执行 `kubectl get pods` 查看'} />);
    expect(container.querySelector('code')?.textContent).toBe('kubectl get pods');
  });

  it('空内容显示占位文案', () => {
    render(<Markdown content="" />);
    expect(screen.getByText('（空）')).toBeInTheDocument();
  });
});
