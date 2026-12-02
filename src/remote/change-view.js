// SPDX-License-Identifier: Apache-2.0
// 只将实际取得的前后文本交给上游差异算法；参数预览与成功修改证据由调用方标记。
import { createElement as h, useEffect, useMemo, useState } from 'react'
import { writeClipboard } from '@dsbot/ui/primitives.js'
import { DiffFileView } from '@dsbot/tool-ui/builtin-tool-views.js'
import { computeLineDiff, computeLineDiffAsync, isLargeDiff } from '@dsbot/tool-ui/myers-diff.js'
import { FileCodeView } from './file-code-view.js'
export function useLineDiff(before, after) {
  const complete = typeof before === 'string' && typeof after === 'string'
  const large = complete && isLargeDiff(before, after)
  const computed = useMemo(() => complete && !large ? computeLineDiff(before, after) : null, [before, after, complete, large])
  const [state, setState] = useState(null); const [retry, setRetry] = useState(0)
  useEffect(() => {
    setState(null)
    if (!large) return
    const controller = new AbortController()
    void computeLineDiffAsync(before, after, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setState({ before, after, computed: value })
    }, () => { if (!controller.signal.aborted) setState({ before, after, error: true }) })
    return () => controller.abort()
  }, [before, after, large, retry])
  const current = state?.before === before && state?.after === after ? state : null
  return { complete, computed: computed ?? current?.computed ?? null, error: current?.error === true, retry: () => setRetry(value => value + 1) }
}
export function RecordedChange({ path, before, after, canCopy, disabled = false, fragment = false, onCopy }) {
  const diff = useLineDiff(before, after)
  const copy = async text => {
    if (disabled || !canCopy()) return false
    const ok = await (onCopy ? onCopy(text) : writeClipboard(text))
    return canCopy() && ok
  }
  return h('div', { className: 'deck-recorded-change' },
    fragment ? h('p', { className: 'deck-resource-note' }, '行号相对于本段文本。') : null,
    diff.computed ? h(DiffFileView, { key: path, diff: { path, oldText: before, newText: after }, computed: diff.computed, onCopy: copy, disabled })
      : diff.complete ? h('div', { className: 'dsb-diff-gap', role: 'status' }, diff.error
        ? h('button', { type: 'button', className: 'dsb-diff-gap-btn', onClick: diff.retry }, '差异计算失败，重新计算') : '正在计算差异…')
        : h('div', null,
          typeof before === 'string' ? h(FileCodeView, { path, label: '修改前', text: before, onCopy: copy, disabled }) : h('p', { className: 'deck-resource-note' }, '旧文本不可用，不能计算完整差异。'),
          typeof after === 'string' ? h(FileCodeView, { path, label: '修改后', text: after, onCopy: copy, disabled }) : h('p', { className: 'deck-resource-note' }, '新文本不可用。')))
}
