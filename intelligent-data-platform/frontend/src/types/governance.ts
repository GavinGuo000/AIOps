/**
 * 数据治理类型（契约 §9 governance，字段对齐 de_quality_rule/de_quality_result/de_metadata/de_lineage）
 */
import type { QualityRuleType } from './datasource';

/** 质量规则查询条件 */
export interface QualityRuleQuery {
  name?: string;
  ruleType?: QualityRuleType;
  severity?: string;
  tableName?: string;
}

/** 质量规则新增/编辑表单 */
export interface QualityRuleForm {
  name: string;
  ruleType: QualityRuleType;
  severity: 'ERROR' | 'WARN';
  /** 目标类型：DORIS/ICEBERG/KAFKA/MYSQL */
  targetType: string;
  /** Iceberg Catalog ID（targetType=ICEBERG 时） */
  catalogId?: number;
  /** 数据源 ID（targetType=MYSQL/DORIS 时） */
  datasourceId?: number;
  databaseName?: string;
  tableName: string;
  columnName?: string;
  /** 规则参数（阈值/区间/正则/时效分钟数） */
  ruleExpression?: string;
  enabled?: number;
  description?: string;
}

/** 质量执行结果查询条件 */
export interface QualityResultQuery {
  ruleId?: number;
  ruleName?: string;
  status?: string;
  tableName?: string;
}

/** 元数据记录（de_metadata，字段级） */
export interface MetadataRecord {
  id: number;
  /** MYSQL/KAFKA/ICEBERG/DORIS/POSTGRESQL */
  sourceType: string;
  datasourceId?: number;
  catalogId?: number;
  databaseName: string;
  tableName: string;
  columnName?: string;
  columnType?: string;
  columnComment?: string;
  isPrimaryKey?: number;
  isNullable?: number;
  ordinalPosition?: number;
  extraJson?: string;
  syncedTime?: string;
  createTime?: string;
}

/** 元数据查询条件 */
export interface MetadataQuery {
  sourceType?: string;
  databaseName?: string;
  tableName?: string;
  columnName?: string;
}