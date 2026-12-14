/**
 * vitest 全局 setup：jest-dom 断言 + jsdom 环境补丁
 */
import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// antd 响应式组件依赖 matchMedia，jsdom 未实现，这里提供 stub
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// ResizeObserver stub（antd Table/echarts 等依赖）
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!window.ResizeObserver) {
  window.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

// jsdom 未实现 scrollTo
window.scrollTo = vi.fn();
