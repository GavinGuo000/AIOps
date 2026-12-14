/**
 * 轻量 Markdown 渲染组件（LLM 输出展示专用，零第三方依赖）
 * 支持：标题、围栏代码块、有序/无序列表、引用、分隔线、段落，
 * 行内语法：`代码`、**加粗**、*斜体*、[链接](url)。
 * 说明：依赖矩阵（契约 §2）未包含 react-markdown，故内置最小实现；
 * 渲染结果经 React 元素输出，不注入原始 HTML，天然免疫 XSS。
 */
import { Fragment, useMemo } from 'react';
import type { ReactNode } from 'react';
import { Typography } from 'antd';

/** 行内语法解析：`code` / **bold** / *italic* / [text](url) */
function parseInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith('`')) {
      nodes.push(
        <Typography.Text key={key++} code>
          {token.slice(1, -1)}
        </Typography.Text>,
      );
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else {
      const lm = /\[([^\]]+)\]\(([^)]+)\)/.exec(token);
      if (lm) {
        nodes.push(
          <a key={key++} href={lm[2]} target="_blank" rel="noreferrer">
            {lm[1]}
          </a>,
        );
      }
    }
    last = m.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** 块级语法：按行扫描，识别代码围栏/标题/列表/引用/分隔线/段落 */
function parseBlocks(source: string): ReactNode[] {
  const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let key = 0;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 围栏代码块 ```lang ... ```
    const fence = /^\s*```(.*)$/.exec(line);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // 跳过闭合围栏（缺失时越界即结束，容错处理）
      blocks.push(
        <pre
          key={key++}
          style={{
            background: 'rgba(150,150,150,0.12)',
            padding: '10px 12px',
            borderRadius: 6,
            overflow: 'auto',
            fontSize: 13,
            lineHeight: 1.6,
            margin: '8px 0',
          }}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // 标题 # ~ ######
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const sizes = [20, 18, 16, 15, 14, 13];
      blocks.push(
        <div key={key++} style={{ fontSize: sizes[level - 1], fontWeight: 600, margin: '12px 0 6px' }}>
          {parseInline(heading[2])}
        </div>,
      );
      i += 1;
      continue;
    }

    // 分隔线 --- / ***
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<hr key={key++} style={{ border: 'none', borderTop: '1px solid rgba(128,128,128,0.35)', margin: '12px 0' }} />);
      i += 1;
      continue;
    }

    // 引用块 > ...
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key++}
          style={{
            margin: '8px 0',
            padding: '4px 12px',
            borderLeft: '3px solid #1677ff',
            background: 'rgba(22,119,255,0.06)',
            color: 'rgba(0,0,0,0.72)',
          }}
        >
          {parseInline(quote.join(' '))}
        </blockquote>,
      );
      continue;
    }

    // 无序列表 - / * / +
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={key++} style={{ margin: '6px 0', paddingLeft: 22 }}>
          {items.map((it, idx) => (
            <li key={idx} style={{ margin: '2px 0' }}>
              {parseInline(it)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // 有序列表 1. 2. ...
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={key++} style={{ margin: '6px 0', paddingLeft: 22 }}>
          {items.map((it, idx) => (
            <li key={idx} style={{ margin: '2px 0' }}>
              {parseInline(it)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // 空行跳过
    if (line.trim() === '') {
      i += 1;
      continue;
    }

    // 普通段落：聚合连续文本行，遇块级语法/空行断开
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^\s*```/.test(lines[i]) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*(-{3,}|\*{3,})\s*$/.test(lines[i])
    ) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key++} style={{ margin: '6px 0', lineHeight: 1.7 }}>
        {para.map((pl, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {parseInline(pl)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return blocks;
}

export interface MarkdownProps {
  /** Markdown 源文本（LLM 输出） */
  content: string;
}

/** LLM 输出 Markdown 渲染入口 */
export default function Markdown({ content }: MarkdownProps) {
  const blocks = useMemo(() => parseBlocks(content), [content]);
  if (blocks.length === 0) return <Typography.Text type="secondary">（空）</Typography.Text>;
  return <div style={{ wordBreak: 'break-word' }}>{blocks}</div>;
}
