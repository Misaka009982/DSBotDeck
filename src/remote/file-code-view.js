// SPDX-License-Identifier: Apache-2.0
// 远程只读代码适配：复用上游高亮与行布局，不把参数路径当成本机文件入口。
import { createElement as h, useMemo, useState } from 'react'
import { MiniCopy } from '@dsbot/tool-ui/tool-view-shared.js'
import { langFromPath } from '@dsbot/tool-ui/builtin-tool-views.js'
import { renderTokenList, useHighlightedLines } from '@dsbot/tool-ui/code-highlight.js'
export function FileCodeView({ path, text, label, language, onCopy, disabled = false, output = false }) {
  const [limit, setLimit] = useState(80)
  const lines = useMemo(() => text === '' ? [] : text.replace(/\n$/, '').split('\n'), [text])
  const tokens = useHighlightedLines(text, language ?? langFromPath(path))
  const visible = lines.slice(0, limit)
  return h('div', { className: 'dsb-code-box deck-file-code' },
    h('div', { className: 'dsb-code-head' },
      h('span', { className: 'dsb-code-path', title: path ?? label }, path ?? label),
      h('span', { className: 'dsb-tool-pill', title: output ? '行号相对于已读输出，不代表原文件行号。' : undefined }, `${output ? '输出 · ' : ''}${lines.length} 行`),
      h(MiniCopy, { text, onCopy, disabled })),
    text === '' ? h('p', { className: 'deck-tool-limit' }, output ? '（服务器返回空文本）' : '（空文件内容）')
      : h('div', { className: 'dsb-code-lines', role: 'region', 'aria-label': label }, visible.map((line, index) => h('div', { key: index, className: 'dsb-code-row' },
        h('span', { className: 'dsb-code-num', 'aria-hidden': true }, index + 1),
        h('span', { className: 'dsb-code-text' }, tokens?.[index]?.length ? renderTokenList(tokens[index], `file-${index}`) : line || '\u00a0')))),
    limit < lines.length ? h('button', { type: 'button', className: 'dsb-tool-fold', onClick: () => setLimit(value => value + 120) }, `继续显示（剩余 ${lines.length - limit} 行）`) : null)
}
