/**
 * 展示格式化工具
 */
import dayjs from 'dayjs';

/** 日期时间格式化：空值显示占位符 */
export function formatDateTime(value?: string | number | null, template = 'YYYY-MM-DD HH:mm:ss'): string {
  if (value === undefined || value === null || value === '') return '-';
  const d = dayjs(value);
  return d.isValid() ? d.format(template) : String(value);
}

/** 大数字缩写展示：12345 → 1.23万 */
export function formatCount(value?: number | null): string {
  if (value === undefined || value === null || Number.isNaN(value)) return '-';
  if (value >= 100000000) return `${(value / 100000000).toFixed(2)}亿`;
  if (value >= 10000) return `${(value / 10000).toFixed(2)}万`;
  return String(value);
}
