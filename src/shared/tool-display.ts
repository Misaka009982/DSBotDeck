// SPDX-License-Identifier: Apache-2.0
// 类别来自固定工具名，标题仅用服务端摘要或已完整读取的参数。
import { record } from './validation.ts'
import { DETAIL_PREVIEW_CHARS } from './tool-detail.ts'
export type ToolKind = 'read' | 'write' | 'edit' | 'command' | 'search' | 'web' | 'tasks' | 'files' | 'code' | 'skill' | 'directory' | 'tool'
export const TOOL_KINDS = { read: '读取', write: '写入', edit: '编辑', command: '运行命令', search: '搜索', web: '网页', tasks: '任务清单', files: '交付文件', code: '运行代码', skill: '技能', directory: '工作目录', tool: '工具' } as const
const PATH_KEYS = ['file_path', 'path', 'filePath', 'filename']
const COMMAND_KEYS = ['command', 'cmd', 'script']
const READ_KEYS = new Set([...PATH_KEYS, 'offset', 'limit'])
export function toolKind(name: string | null): ToolKind {
  if (['read', 'read_file'].includes(name ?? '')) return 'read'
  if (['write', 'write_file'].includes(name ?? '')) return 'write'
  if (['edit', 'edit_file', 'apply_patch', 'str_replace_editor'].includes(name ?? '')) return 'edit'
  if (['bash', 'powershell', 'pwsh', 'shell', 'exec_command', 'run_command'].includes(name ?? '')) return 'command'
  if (['grep', 'rg', 'ffgrep', 'glob', 'find', 'fffind', 'search'].includes(name ?? '')) return 'search'
  if (['web_search', 'web_fetch', 'WebFetch'].includes(name ?? '')) return 'web'
  if (['todo_write', 'TodoWrite', 'todo', 'update_plan'].includes(name ?? '')) return 'tasks'
  if (['present', 'present_files'].includes(name ?? '')) return 'files'
  if (name === 'run_code') return 'code'
  if (name === 'skill') return 'skill'
  if (name === 'working_directory') return 'directory'
  return 'tool'
}
function argumentsOf(text: string | null): Record<string, unknown> | null {
  if (text === null || text.length > DETAIL_PREVIEW_CHARS) return null
  try { return record(JSON.parse(text)) } catch { return null }
}
const valueOf = (args: Record<string, unknown> | null, keys: string[]): string | null => {
  for (const key of keys) if (typeof args?.[key] === 'string' && args[key].trim()) return args[key]
  return null
}
export function displayToolPath(value: string, workDir: unknown): string {
  if (typeof workDir !== 'string' || !workDir.trim()) return value
  const path = value.replaceAll('\\', '/'); const root = workDir.replaceAll('\\', '/').replace(/\/+$/, '')
  // 只缩短已明确给出的绝对工作目录；不归一化遍历，不猜测项目根。
  if (!root || !/^(?:\/|[a-z]:\/)/i.test(root) || [path, root].some(text => /[\p{Cc}]/u.test(text) || text.split('/').some(part => part === '.' || part === '..'))) return value
  const insensitive = /^[a-z]:\//i.test(root) || root.startsWith('//')
  const within = insensitive ? path.toLowerCase().startsWith(`${root.toLowerCase()}/`) : path.startsWith(`${root}/`)
  return within ? `${root.slice(root.lastIndexOf('/') + 1)}/${path.slice(root.length + 1)}` : value
}
export function toolPresentation(tool: { name: string | null; label: string | null; description: string | null; filePath: string | null }, text: string | null, workDir?: unknown): { kind: ToolKind; title: string; summary: string; path: string | null } {
  const kind = toolKind(tool.name); const args = argumentsOf(text)
  const path = ['read', 'write', 'edit', 'search', 'directory'].includes(kind) ? tool.filePath ?? valueOf(args, kind === 'directory' ? ['cd', 'path', 'cwd', 'directory'] : PATH_KEYS) : null
  const description = tool.description ?? valueOf(args, ['description', 'justification'])?.trim().replace(/\s+/g, ' ').slice(0, 320)
  const location = path ? displayToolPath(path, workDir) : null
  const query = ['search', 'web'].includes(kind) ? valueOf(args, ['pattern', 'query', 'url']) : null
  const named = kind === 'skill' ? valueOf(args, ['name', 'skill']) : null
  const target = query ? `${query}${location ? ` · ${location}` : ''}` : location ?? named ?? (description || tool.label || tool.name || '工具名未提供')
  return { kind, title: `${TOOL_KINDS[kind]} · ${target}`, summary: target, path }
}
export interface FileArgumentPresentation {
  kind: 'write' | 'edit' | 'patch'; path: string | null
  edits: { before: string | null; after: string }[]; extra: string | null
}
// 只解析完整参数形成调用预览；是否已应用仍只由工具结果及独立修改记录决定。
export function fileArgumentPresentation(name: string | null, text: string, complete: boolean): FileArgumentPresentation | null {
  const args = complete ? argumentsOf(text) : null
  if (!args || !['write', 'edit'].includes(toolKind(name))) return null
  const used = new Set<string>()
  const take = (source: Record<string, unknown>, keys: string[], into = used): string | null => {
    const present = keys.filter(key => Object.hasOwn(source, key))
    if (!present.length || present.some(key => typeof source[key] !== 'string' || source[key] !== source[present[0]])) return null
    for (const key of present) into.add(key)
    return source[present[0]] as string
  }
  const remaining = () => {
    const rest = Object.fromEntries(Object.entries(args).filter(([key]) => !used.has(key)))
    return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : null
  }
  if (name === 'apply_patch') {
    const patch = take(args, ['input', 'patch'])
    if (patch === null) return null
    const path = /^\*\*\* (?:Update|Add|Delete) File:[ \t]*(.+)$/m.exec(patch)?.[1]?.trim() ?? null
    return { kind: 'patch', path, edits: [{ before: null, after: patch }], extra: remaining() }
  }
  const path = take(args, PATH_KEYS)
  if (!path || path.length > 4096 || /[\p{Cc}]/u.test(path)) return null
  if (toolKind(name) === 'write' || name === 'str_replace_editor' && args.command === 'create') {
    const content = take(args, name === 'str_replace_editor' ? ['file_text'] : ['content', 'text'])
    return content === null ? null : { kind: 'write', path, edits: [{ before: null, after: content }], extra: remaining() }
  }
  if (name === 'str_replace_editor' && args.command !== undefined && args.command !== 'str_replace') return null
  const rows = Object.hasOwn(args, 'edits') ? args.edits : [args]
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 64) return null
  const edits: FileArgumentPresentation['edits'] = []
  for (const row of rows) {
    const entry = record(row)
    if (!entry) return null
    const fields = row === args ? used : new Set<string>()
    const before = take(entry, ['old_string', 'oldText', 'old_text', 'old_str'], fields)
    const after = take(entry, ['new_string', 'newText', 'new_text', 'new_str'], fields)
    if (before === null || after === null) return null
    // 逐段替换的未知字段保留为原文，避免抹掉每段的操作条件。
    if (row !== args && Object.keys(entry).some(key => !fields.has(key))) return null
    edits.push({ before, after })
  }
  if (Object.hasOwn(args, 'edits')) used.add('edits')
  return { kind: 'edit', path, edits, extra: remaining() }
}
export function argumentPresentation(name: string | null, text: string, complete: boolean): { title: string; text: string; compact: boolean; extra: string | null } {
  const args = complete ? argumentsOf(text) : null
  if (args && toolKind(name) === 'command') {
    const key = COMMAND_KEYS.find(key => typeof args[key] === 'string' && args[key].trim())
    if (key) {
      const remaining = Object.fromEntries(Object.entries(args).filter(([name]) => name !== key))
      return { title: '命令', text: args[key] as string, compact: false, extra: Object.keys(remaining).length ? JSON.stringify(remaining, null, 2) : null }
    }
  }
  const compact = args && toolKind(name) === 'read' && Object.keys(args).length > 0
    && Object.entries(args).every(([key, value]) => READ_KEYS.has(key) && (typeof value === 'string' && !/[\r\n]/.test(value) || typeof value === 'number' && Number.isFinite(value)))
  return { title: '参数', text: compact ? Object.entries(args!).map(([key, value]) => `${key}: ${value}`).join(' · ') : text, compact: Boolean(compact), extra: null }
}
