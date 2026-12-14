/**
 * 数据治理 API（契约 §9 governance）
 * 质量规则 CRUD + execute / 执行结果 / 元数据 / 血缘
 */
import { get, post, put, del } from './client';
import type { PageParams, PageResult } from '@/types/api';
import type { LineageGraph, LineageRecord, QualityResult, QualityRule } from '@/types/datasource';
import type {
  MetadataQuery,
  MetadataRecord,
  QualityResultQuery,
  QualityRuleForm,
  QualityRuleQuery,
} from '@/types/governance';

/* ---------------- 质量规则 ---------------- */

export function listRules(params: PageParams<QualityRuleQuery>): Promise<PageResult<QualityRule>> {
  return get<PageResult<QualityRule>>('/governance/rules', params as Record<string, unknown>);
}

export function getRule(id: number): Promise<QualityRule> {
  return get<QualityRule>(`/governance/rules/${id}`);
}

export function createRule(data: QualityRuleForm): Promise<QualityRule> {
  return post<QualityRule>('/governance/rules', data);
}

export function updateRule(id: number, data: QualityRuleForm): Promise<QualityRule> {
  return put<QualityRule>(`/governance/rules/${id}`, data);
}

export function deleteRule(id: number): Promise<void> {
  return del<void>(`/governance/rules/${id}`);
}

/** 执行质量检查（返回本次执行结果） */
export function executeRule(id: number): Promise<QualityResult> {
  return post<QualityResult>(`/governance/rules/${id}/execute`);
}

/* ---------------- 执行结果 / 元数据 / 血缘 ---------------- */

export function listResults(params: PageParams<QualityResultQuery>): Promise<PageResult<QualityResult>> {
  return get<PageResult<QualityResult>>('/governance/results', params as Record<string, unknown>);
}

export function listMetadata(params: PageParams<MetadataQuery>): Promise<PageResult<MetadataRecord>> {
  return get<PageResult<MetadataRecord>>('/governance/metadata', params as Record<string, unknown>);
}

/** 血缘查询（table 可选；后端可能返回记录数组或图结构，页面统一规范化） */
export function getLineage(table?: string): Promise<LineageRecord[] | LineageGraph> {
  return get<LineageRecord[] | LineageGraph>('/governance/lineage', { table });
}