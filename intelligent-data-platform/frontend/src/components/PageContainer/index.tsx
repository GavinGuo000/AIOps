/**
 * 统一页面容器：标题 + 操作区 + 内容卡片，保证各页面布局一致（规范 8.1）
 */
import type { ReactNode } from 'react';
import { Card, Typography } from 'antd';

export interface PageContainerProps {
  /** 页面标题 */
  title: ReactNode;
  /** 标题右侧操作区（如新增按钮） */
  extra?: ReactNode;
  /** 副标题/说明 */
  description?: ReactNode;
  children: ReactNode;
}

export default function PageContainer({ title, extra, description, children }: PageContainerProps) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {title}
          </Typography.Title>
          {description && (
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {description}
            </Typography.Text>
          )}
        </div>
        {extra && <div>{extra}</div>}
      </div>
      <Card styles={{ body: { padding: 20 } }}>{children}</Card>
    </div>
  );
}
