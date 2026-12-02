// SPDX-License-Identifier: Apache-2.0
// 远程详情只负责绑定原文与复制门禁；列表正文复用上游工具组件，不提供执行入口。
import { createElement as h, useState } from 'react'
import { SearchToolView, WebSearchToolView, TodoToolView, PresentToolView } from '@dsbot/tool-ui/builtin-tool-views.js'
import { MiniCopy, safeWebHref } from '@dsbot/tool-ui/tool-view-shared.js'
import { CodeSection } from '@dsbot/tool-ui/tool-card.js'
import { TOOL_FIELD_LABELS } from '../shared/tool-content.ts'
import { FileCodeView } from './file-code-view.js'
const useOpen = () => ({ expanded: true })
function ToolValue({ value, field, canNavigate }) {
  const [open, setOpen] = useState(false)
  if (value !== null && typeof value === 'object') {
    const count = Array.isArray(value) ? value.length : Object.keys(value).length
    return h('details', { className: 'deck-tool-nested', onToggle: event => { if (event.currentTarget === event.target) setOpen(event.currentTarget.open) } },
      h('summary', null, `${Array.isArray(value) ? '列表' : '对象'} · ${count} 项`),
      open ? h(ToolFields, { value, canNavigate }) : null)
  }
  if (typeof value === 'string') {
    const url = ['url', 'uri', 'href'].includes(field) && !/[\p{Cc}]/u.test(value) ? safeWebHref(value) : null
    if (url) return h('a', { className: 'dsb-web-url', href: url.href, target: '_blank', rel: 'noopener noreferrer',
      onClick: event => { if (!canNavigate()) event.preventDefault() }, onAuxClick: event => { if (!canNavigate()) event.preventDefault() } }, value)
    return h('span', { className: 'deck-tool-value', 'data-type': 'string' }, value === '' ? '""' : value)
  }
  return h('code', { className: 'deck-tool-value', 'data-type': value === null ? 'null' : typeof value }, String(value))
}
export function ToolFields({ value, canNavigate = () => false }) {
  const [limit, setLimit] = useState(16)
  const rows = Object.entries(value)
  return h('div', { className: 'deck-tool-fields' },
    rows.length === 0 ? h('code', { className: 'deck-tool-empty-value' }, Array.isArray(value) ? '[]' : '{}') : h('dl', null,
      rows.slice(0, limit).map(([key, item]) => {
        const label = !Array.isArray(value) && Object.hasOwn(TOOL_FIELD_LABELS, key) ? TOOL_FIELD_LABELS[key] : null
        return h('div', { key, className: 'deck-tool-property' },
          h('dt', { title: key }, label ? h('span', null, label) : null, h('code', null, Array.isArray(value) ? `#${Number(key) + 1}` : key)),
          h('dd', null, h(ToolValue, { value: item, field: key, canNavigate })))
      })),
    rows.length > limit ? h('button', { type: 'button', className: 'dsb-tool-fold', onClick: () => setLimit(value => value + 32) }, `继续显示（剩余 ${rows.length - limit} 项）`) : null)
}
export function ToolTextResult({ text, label, onCopy, disabled = false }) {
  return h('div', { className: 'dsb-tool-sec' },
    h('div', { className: 'dsb-tool-sec-head' }, h('span', { className: 'dsb-tool-sec-label' }, label), h(MiniCopy, { text, onCopy, disabled })),
    h('div', { className: 'deck-tool-prose', role: 'region', 'aria-label': label }, text || '（服务器返回空文本）'))
}
export function ToolContentView({ content, label, raw, onCopy, disabled = false, canNavigate = () => false }) {
  let body
  const block = items => ({ args: { value: () => items } })
  if (content.kind === 'fields') body = h(ToolFields, { value: content.value, canNavigate })
  if (content.kind === 'tasks') body = h(TodoToolView, { block: block(content.items), phase: 'preview', useDisclosure: useOpen })
  if (content.kind === 'files') body = h(PresentToolView, { block: block(content.items), phase: 'preview', useDisclosure: useOpen })
  if (content.kind === 'search') body = h(SearchToolView, { block: { meta: content.value }, phase: 'result', useDisclosure: useOpen })
  if (content.kind === 'web') body = h(WebSearchToolView, { block: { meta: content.value }, phase: 'result', useDisclosure: useOpen, canNavigate })
  if (content.kind === 'code') body = h(FileCodeView, { text: content.text, label: '代码', language: content.language, onCopy, disabled })
  return h('div', { className: 'deck-tool-content' },
    h('div', { className: 'dsb-tool-sec-head' }, h('span', { className: 'dsb-tool-sec-label' }, label), h(MiniCopy, { text: raw, onCopy, disabled })),
    body,
    content.extra && Object.keys(content.extra).length ? h(ToolFields, { value: content.extra, canNavigate }) : null,
    h('details', { className: 'deck-tool-output' }, h('summary', null, '查看原始文本'),
      h(CodeSection, { label, text: raw, unfolded: true, onCopy, disabled })))
}
