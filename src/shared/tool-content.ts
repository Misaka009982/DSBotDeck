// SPDX-License-Identifier: Apache-2.0
// 只解释完整、有限的真实文本；专用布局不增加协议数据，也不丢弃未知字段。
import { record } from './validation.ts'
import { DETAIL_PREVIEW_CHARS } from './tool-detail.ts'
import type { ToolOutcome } from './tool-model.ts'
import { toolKind } from './tool-display.ts'
export type ToolValue = string | number | boolean | null | ToolValue[] | { [key: string]: ToolValue }
export type ToolFields = { [key: string]: ToolValue }
export type TaskItem = { content: string; status: 'pending' | 'in_progress' | 'completed' }
export type PresentedFile = { path: string; description?: string }
export type SearchResult = { shape: 'paths'; paths: string[]; total: number; truncated: boolean }
  | { shape: 'matches'; files: { path: string; matches: { lineNumber: number; line: string }[] }[]; total: number; truncated: boolean }
export type WebResult = { sources: { url: string; title?: string; snippet?: string; publishedAt?: string }[]; truncated: boolean; answer?: string }
export type ToolContent = { kind: 'fields'; value: ToolFields | ToolValue[] }
  | { kind: 'tasks'; items: TaskItem[]; extra: ToolFields }
  | { kind: 'files'; items: PresentedFile[]; extra: ToolFields }
  | { kind: 'code'; text: string; language: string; extra: ToolFields }
  | { kind: 'search'; value: SearchResult }
  | { kind: 'web'; value: WebResult }
export function structuredToolValue(text: string, complete: boolean): ToolFields | ToolValue[] | null {
  if (!complete || text.length > DETAIL_PREVIEW_CHARS) return null
  let value: unknown
  try { value = JSON.parse(text) } catch { return null }
  if (!record(value) && !Array.isArray(value)) return null
  const stack = [{ value, depth: 0 }]; let count = 0
  while (stack.length) {
    const item = stack.pop()!
    if (++count > 4096 || item.depth > 10 || typeof item.value === 'number'
      && (!Number.isFinite(item.value) || Number.isInteger(item.value) && !Number.isSafeInteger(item.value))) return null
    if (item.value !== null && typeof item.value === 'object') {
      const children = Object.values(item.value)
      if (count + stack.length + children.length > 4096) return null
      for (const value of children) stack.push({ value, depth: item.depth + 1 })
    }
  }
  return value as ToolFields | ToolValue[]
}
const only = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key))
const line = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 4096 && !/[\p{Cc}]/u.test(value)
const without = (value: ToolFields, key: string): ToolFields => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key))
export function argumentContent(name: string | null, text: string, complete: boolean): ToolContent | null {
  const value = structuredToolValue(text, complete)
  if (value === null) return null
  const args = !Array.isArray(value) ? value : null
  const kind = toolKind(name)
  if (args && kind === 'tasks') {
    const key = name === 'update_plan' ? 'plan' : 'todos'
    const contentKey = key === 'plan' ? 'step' : 'content'
    const rows = args[key]
    if (Array.isArray(rows) && rows.length > 0 && rows.length <= 128 && rows.every(row => {
      const item = record(row)
      return item && only(item, [contentKey, 'status']) && typeof item[contentKey] === 'string'
        && ['pending', 'in_progress', 'completed'].includes(item.status as string)
    })) return { kind: 'tasks', items: rows.map(row => ({ content: (row as ToolFields)[contentKey] as string, status: (row as ToolFields).status as TaskItem['status'] })), extra: without(args, key) }
  }
  if (args && kind === 'files' && Array.isArray(args.files) && args.files.length > 0 && args.files.length <= 128
    && args.files.every(row => { const item = record(row); return item && only(item, ['path', 'description']) && line(item.path) && (item.description === undefined || typeof item.description === 'string') })) {
    return { kind: 'files', items: args.files as PresentedFile[], extra: without(args, 'files') }
  }
  if (args && kind === 'code') {
    const keys = ['code', 'script'].filter(key => Object.hasOwn(args, key))
    if (keys.length === 1 && typeof args[keys[0]] === 'string') return {
      kind: 'code', text: args[keys[0]] as string, language: typeof args.language === 'string' ? args.language : '', extra: without(args, keys[0]),
    }
  }
  return { kind: 'fields', value }
}
export function resultContent(name: string | null, text: string, complete: boolean, outcome: ToolOutcome): ToolContent | null {
  // 失败诊断原样显示，不把异常正文解读成成功列表。
  if (outcome === 'failure' || toolKind(name) === 'read') return null
  const value = structuredToolValue(text, complete)
  if (value === null) return null
  const data = !Array.isArray(value) ? value : null
  if (data && outcome === 'success' && toolKind(name) === 'search' && typeof data.truncated === 'boolean'
    && typeof data.total === 'number' && Number.isSafeInteger(data.total) && data.total >= 0) {
    if (data.shape === 'paths' && only(data, ['shape', 'paths', 'truncated', 'total']) && Array.isArray(data.paths)
      && data.paths.length <= 512 && data.paths.every(line) && data.total >= data.paths.length) return { kind: 'search', value: data as SearchResult }
    if (data.shape === 'matches' && only(data, ['shape', 'files', 'truncated', 'total']) && Array.isArray(data.files) && data.files.length <= 256) {
      let count = 0
      const valid = data.files.every(row => {
        const file = record(row)
        if (!file || !only(file, ['path', 'matches']) || !line(file.path) || !Array.isArray(file.matches)) return false
        count += file.matches.length
        return count <= 512 && file.matches.every(row => {
          const match = record(row)
          return match && only(match, ['lineNumber', 'line']) && Number.isSafeInteger(match.lineNumber) && (match.lineNumber as number) > 0 && typeof match.line === 'string'
        })
      })
      if (valid && data.total >= count) return { kind: 'search', value: data as SearchResult }
    }
  }
  if (data && outcome === 'success' && toolKind(name) === 'web' && only(data, ['sources', 'truncated', 'answer'])
    && typeof data.truncated === 'boolean' && (data.answer === undefined || typeof data.answer === 'string') && Array.isArray(data.sources) && data.sources.length <= 128
    && data.sources.every(row => {
      const item = record(row)
      return item && only(item, ['url', 'title', 'snippet', 'publishedAt']) && line(item.url)
        && ['title', 'snippet', 'publishedAt'].every(key => item[key] === undefined || typeof item[key] === 'string')
    })) return { kind: 'web', value: data as WebResult }
  return { kind: 'fields', value }
}
export const TOOL_FIELD_LABELS: Record<string, string> = {
  path: '路径', file_path: '文件', filePath: '文件', filename: '文件', offset: '起始位置', limit: '读取数量',
  pattern: '匹配模式', query: '搜索词', queries: '搜索词', url: '网址', urls: '网址', scope: '范围', exclude: '排除',
  context: '上下文行', caseSensitive: '区分大小写', glob: '文件模式', type: '类型', name: '名称', skill: '技能',
  command: '命令', cmd: '命令', script: '脚本', description: '说明', justification: '用途', timeout: '超时',
  workdir: '工作目录', cwd: '工作目录', directory: '目录', cd: '切换目录', language: '语言', action: '操作',
  status: '状态', subject: '任务', tasks: '任务列表', maxChars: '字符上限', cursor: '游标', id: '编号',
}
