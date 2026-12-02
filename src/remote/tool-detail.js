// SPDX-License-Identifier: Apache-2.0
// 参数与输出只读、按页展示；关闭、缓存、隐藏或权限变化均释放正文和请求。
import { createElement as h, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { call } from '@dsbot/client/api.js'
import { writeClipboard } from '@dsbot/ui/primitives.js'
import { CodeSection } from '@dsbot/tool-ui/tool-card.js'
import { DetailReadQueue } from '../shared/extra-read-model.ts'
import { errorCode } from '../shared/validation.ts'
import { argumentPresentation, fileArgumentPresentation, toolKind } from '../shared/tool-display.ts'
import { argumentContent, resultContent } from '../shared/tool-content.ts'
import { ToolContentView, ToolFields, ToolTextResult } from './tool-content.js'
import { RecordedChange } from './change-view.js'
import { FileCodeView } from './file-code-view.js'
import { appendDetailPage, detailPage, keepDetailOnFailure, toolDetailFailure } from '../shared/tool-detail.ts'
const queue = new DetailReadQueue()
const fresh = () => document.visibilityState === 'visible' && !document.body.hasAttribute('data-deck-cached')
export function useDetailAvailability() {
  const [available, setAvailable] = useState(fresh)
  useEffect(() => {
    const update = () => setAvailable(fresh())
    const observer = new MutationObserver(update)
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-deck-cached'] })
    document.addEventListener('visibilitychange', update)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', update) }
  }, [])
  return available
}
export function useToolDetail({ tool, scope, field, fullMessages, enabled, node, allowed = () => true, onDenied = () => {} }) {
  const reference = tool.reference
  const key = JSON.stringify([reference, scope.sessionId ?? null, scope.botId ?? null, scope.taskId ?? null, scope.roomId ?? null, fullMessages, field])
  const empty = () => ({ key, busy: false, value: null, error: null })
  const [state, setState] = useState(empty)
  const request = useRef(null); const latest = useRef(null); const preview = useRef(null)
  latest.current = { key, enabled }
  const usable = () => latest.current?.key === key && latest.current.enabled && reference !== null && fresh() && allowed()
    && node.current?.isConnected && !node.current.closest('[data-leaving]')
  const cancel = () => { request.current?.abort(); request.current = null; preview.current = null }
  const load = async (offset = 0, digest) => {
    if (!usable() || request.current !== null) return
    const previous = offset === 0 ? null : preview.current
    if (offset > 0 && (!previous?.available || previous.previewLimited || previous.nextOffset !== offset || previous.digest !== digest)) return
    if (offset === 0) preview.current = null
    const controller = new AbortController(); request.current = controller
    setState(current => ({ ...current, key, busy: true, error: null, ...(offset === 0 ? { value: null } : {}) }))
    try {
      const payload = { sessionId: reference.sessionId, callId: reference.callId, field, fullMessages,
        ...(reference.callSeq === undefined ? {} : { callSeq: reference.callSeq }),
        ...(scope.roomId ? { roomId: scope.roomId } : {}),
        ...(scope.botId && scope.taskId ? { botId: scope.botId, taskId: scope.taskId } : {}),
        ...(offset > 0 ? { offset } : {}), ...(digest === undefined ? {} : { digest }) }
      const raw = await queue.read(() => call('extra-tool-detail', payload, controller.signal), controller.signal, usable)
      if (request.current !== controller || controller.signal.aborted || !usable()) return
      const value = appendDetailPage(previous, detailPage(raw, reference, field, offset, digest))
      preview.current = value
      setState({ key, value, busy: false, error: null })
    } catch (error) {
      if (request.current !== controller || controller.signal.aborted || latest.current?.key !== key || !latest.current.enabled) return
      const value = usable() && keepDetailOnFailure(error) ? preview.current : null
      preview.current = value
      setState({ ...empty(), value, error: toolDetailFailure(error) })
      if (['bot/refused', 'HTTP_401', 'HTTP_403', 'bot/incompatible'].includes(errorCode(error))) onDenied(toolDetailFailure(error))
    } finally { if (request.current === controller) request.current = null }
  }
  useLayoutEffect(() => {
    cancel(); setState(empty())
    if (enabled && reference) void load()
    return cancel
  }, [key, enabled, field === 'output' ? tool.outcome : null])
  const current = state.key === key && enabled ? state : empty()
  const value = current.value
  // 文件参数常跨多页；只在用户已展开时补齐，失败不自动重试，显示预算不变。
  useEffect(() => {
    if (field === 'arguments' && ['write', 'edit'].includes(toolKind(tool.name)) && enabled && !current.busy && !current.error
      && value?.available && !value.previewLimited && value.nextOffset !== null) void load(value.nextOffset, value.digest)
  }, [key, enabled, current.busy, current.error, value])
  return { ...current, usable, canCopy: page => usable() && preview.current === page && page?.available && request.current === null,
    reload: () => { cancel(); setState(empty()); void load() },
    next: () => { if (value?.available && !value.previewLimited && value.nextOffset !== null) void load(value.nextOffset, value.digest) } }
}
export function ToolDetailField({ reader, field, name = null, filePath = null }) {
  const [copyError, setCopyError] = useState(null)
  const copyRevision = useRef(0)
  const page = reader.value
  const more = page?.available && !page.previewLimited && page.nextOffset !== null
  const complete = page?.available && !page.previewLimited && page.nextOffset === null
  const file = useMemo(() => page?.available && field === 'arguments' ? fileArgumentPresentation(name, page.text, complete) : null, [page, field, name, complete])
  const presentation = useMemo(() => page?.available && field === 'arguments' ? argumentPresentation(name, page.text, complete) : null, [page, field, name, complete])
  const content = useMemo(() => !page?.available || file || presentation?.title === '命令' ? null
    : field === 'arguments' ? argumentContent(name, page.text, complete) : resultContent(name, page.text, complete, page.outcome), [page, file, presentation, field, name, complete])
  const extra = useMemo(() => {
    const text = file?.extra ?? presentation?.extra
    return text ? argumentContent(null, text, true) : null
  }, [file, presentation])
  const kind = toolKind(name)
  const shown = presentation?.text ?? (page?.available ? page.text : '')
  useEffect(() => { setCopyError(null); copyRevision.current += 1 }, [page])
  useEffect(() => () => { copyRevision.current += 1 }, [])
  const copy = async (text = shown) => {
    if (!reader.canCopy(page)) return false
    const revision = ++copyRevision.current
    const ok = await writeClipboard(text)
    if (revision !== copyRevision.current || !reader.canCopy(page)) return false
    setCopyError(ok ? null : '复制未成功，请手动选择正文复制。')
    return ok
  }
  const renderBody = () => {
    if (file) return h('div', { className: 'deck-tool-file-arguments' },
      h('p', { className: 'deck-tool-limit' }, file.kind === 'edit' ? '调用参数预览 · 不表示修改已应用；行号相对于替换片段。' : '调用参数预览 · 不表示文件已写入。'),
      file.edits.map((edit, index) => file.kind === 'edit'
        ? h(RecordedChange, { key: `${page.digest}:${index}`, path: file.path, before: edit.before, after: edit.after, canCopy: () => reader.canCopy(page), onCopy: copy, disabled: reader.busy })
        : h(FileCodeView, { key: `${page.digest}:${index}`, path: file.path, text: edit.after, label: file.kind === 'patch' ? '补丁' : '写入内容', language: file.kind === 'patch' ? 'diff' : undefined, onCopy: copy, disabled: reader.busy })),
      h('details', { className: 'deck-tool-output' }, h('summary', null, '原始参数'), h(CodeSection, { label: '参数', text: page.text, unfolded: true, disabled: reader.busy, onCopy: copy })))
    if (content) return h(ToolContentView, { key: page.digest, content, label: field === 'arguments' ? '调用参数' : '输出', raw: page.text, onCopy: copy, disabled: reader.busy, canNavigate: () => reader.canCopy(page) })
    if (presentation?.title === '命令') return h(FileCodeView, { key: page.digest, text: shown, label: '命令', language: ['powershell', 'pwsh'].includes(name) ? 'powershell' : ['bash', 'shell'].includes(name) ? 'bash' : '', onCopy: copy, disabled: reader.busy })
    if (field === 'output' && ['read', 'search'].includes(kind) && page.outcome === 'success') return h('div', null,
      h(FileCodeView, { key: page.digest, path: kind === 'read' ? filePath : null, text: page.text, label: kind === 'read' ? '读取结果' : '搜索输出', language: kind === 'search' ? '' : undefined, onCopy: copy, disabled: reader.busy, output: true }),
      h('p', { className: 'deck-tool-limit' }, '行号相对于已读输出。原文件位置及截断说明以正文为准。'))
    if (field === 'output' && ['web', 'skill'].includes(kind) && page.outcome === 'success') return h(ToolTextResult, { text: page.text, label: '返回内容', onCopy: copy, disabled: reader.busy })
    return h(CodeSection, { key: JSON.stringify([page.digest, page.text.length]), label: presentation?.title ?? (field === 'arguments' ? '参数' : '输出'),
      text: shown, unfolded: true, ansi: field === 'output' && ['command', 'code'].includes(kind), error: field === 'output' && page.outcome === 'failure',
      disabled: reader.busy, onCopy: text => copy(presentation?.compact ? page.text : text) })
  }
  const extraText = file?.extra ?? presentation?.extra
  return h('section', { className: 'deck-tool-field', 'aria-label': presentation?.title ?? (field === 'arguments' ? '参数' : '输出') },
    reader.busy ? h('span', { role: 'status', className: 'deck-tool-limit' }, '正在读取…') : null,
    reader.error ? h('p', { role: 'alert', className: 'deck-tool-error' }, reader.error, page?.available ? ' 已读内容仍保留。' : '',
      h('button', { type: 'button', className: 'bt-soft', disabled: reader.busy, onClick: more ? reader.next : reader.reload }, more ? '重试下一段' : '重新读取首段')) : null,
    page && !page.available ? h('p', { className: 'deck-tool-limit' }, page.reason) : null,
    page?.available ? h('div', null,
      renderBody(),
      !file && !content && shown === '' && !(field === 'output' && page.outcome === 'success' && ['read', 'search', 'web', 'skill'].includes(kind))
        ? h('p', { className: 'deck-tool-limit' }, '（服务器返回空文本）') : null,
      extraText ? extra?.kind === 'fields' ? h(ToolFields, { value: extra.value, canNavigate: () => reader.canCopy(page) })
        : h(CodeSection, { label: '其他参数', text: extraText, unfolded: true, disabled: reader.busy, onCopy: copy }) : null,
      presentation?.title === '命令' ? h('details', { className: 'deck-tool-output' }, h('summary', null, '原始参数'),
        h(CodeSection, { label: '参数', text: page.text, unfolded: true, onCopy: copy, disabled: reader.busy }),
        h('button', { type: 'button', className: 'bt-soft', disabled: reader.busy, onClick: () => { void copy(page.text) } }, '复制完整参数')) : null,
      page.previewLimited ? h('p', { role: 'status', className: 'deck-tool-limit' }, '已达到 128 Ki 字符显示上限，仅保留已读开头，内容不完整；更多内容请在服务器原会话查看。') : null,
      more || page.previewLimited ? h('div', { className: 'deck-tool-pages' },
        h('span', null, `${field === 'arguments' ? '参数' : '输出'} · 已读 ${page.text.length} / ${page.totalChars} 字符`),
        more ? h('button', { type: 'button', className: 'bt-soft', disabled: reader.busy, onClick: reader.next }, '下一段') : null) : null,
      copyError ? h('p', { className: 'deck-tool-error', role: 'alert' }, copyError) : null) : null)
}
