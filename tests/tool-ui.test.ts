// SPDX-License-Identifier: Apache-2.0
// CI验证固定新版呈现、只读复制与异步差异；不执行记录中的命令。
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { TOOL_UI_FILES, paintToolComponents } from '../scripts/paint-components.mjs'
import { PROVIDER_UI_PREFIX, loadProviderSource, providerUiRoot, readProviderSource, resolveProviderSource } from '../scripts/provider-ui.mjs'
import { argumentPresentation, fileArgumentPresentation, toolKind } from '../src/shared/tool-display.ts'
import { argumentContent, resultContent, TOOL_FIELD_LABELS } from '../src/shared/tool-content.ts'
import { DetailReadQueue } from '../src/shared/extra-read-model.ts'
import { appendDetailPage, detailPage, keepDetailOnFailure, toolDetailFailure } from '../src/shared/tool-detail.ts'
import { DeckError, errorCode } from '../src/shared/validation.ts'
interface View { type: any; props: Record<string, any>; children: any[] }
const client = fileURLToPath(new URL('../', import.meta.url)); const source = path.resolve(client, '../DS-Bot')
const root = providerUiRoot(client, source)
const strip = (raw: string) => raw.replace(/^import .*\r?\n/gm, '').replace(/^export /gm, '')
const h = (type: any, props: any, ...children: any[]): View => ({ type, props: props ?? {}, children })
const nodes = (view: any): View[] => Array.isArray(view) ? view.flatMap(nodes) : view?.children ? [view, ...view.children.flatMap(nodes)] : []
const react = { h, useMemo: (fn: () => any) => fn(), useState: (value: any) => [typeof value === 'function' ? value() : value, () => {}], useRef: (value: any) => ({ current: value }), useEffect: () => {} }
const text = (key: string, values: Record<string, any> = {}) => key.replace(/\{(\w+)\}/g, (_all, name: string) => String(values[name] ?? name))
const load = async (name: string, exports: string, globals: Record<string, any> = {}) => {
  const code = await loadProviderSource(PROVIDER_UI_PREFIX + name, client, source)
  assert.ok(typeof code === 'string')
  return runInNewContext(`${strip(code)}\n;({ ${exports} })`, {
    ...react, t: text, URL, setTimeout: () => 1, CheckIcon: 'check', CopyIcon: 'copy', ...globals,
  })
}
test('新版工具切片来自固定对象，只导出呈现并共享主UI高亮器与语言', async () => {
  for (const name of TOOL_UI_FILES) {
    const raw = await readProviderSource(root, name)
    const adapted = paintToolComponents(raw, name)
    assert.equal(await loadProviderSource(PROVIDER_UI_PREFIX + name, client, source), adapted)
    assert.equal(paintToolComponents(raw.replace(/\r?\n/g, '\r\n'), name), adapted)
  }
  const id = PROVIDER_UI_PREFIX + 'app/ui/src/builtin-tool-views.js'
  const adapted = await loadProviderSource(id, client, source)
  assert.ok(typeof adapted === 'string')
  assert.equal(adapted.includes('registerBuiltinToolViews'), false)
  assert.equal(adapted.includes('previewDiffsFromArgs'), false)
  assert.equal(adapted.includes('BrowserToolView'), false)
  assert.equal(resolveProviderSource('./code-highlight.js', id, client, source), path.join(source, 'app/ui/src/code-highlight.js'))
  assert.equal(resolveProviderSource('../../../ds-bot/src/client/i18n.js', id, client, source), path.join(client, 'src/remote/provider-locale.js'))
  assert.throws(() => resolveProviderSource('@dsbot/tool-ui/../../../host.js', undefined, client, source))
})
test('新版差异保留大文件上下文和末尾换行，差异复制只经当前回调', async () => {
  const diff = await load('app/ui/src/myers-diff.js', 'computeLineDiff, buildDiffHunks')
  const lines = Array.from({ length: 400 }, (_value, index) => `line ${index}\n`)
  const before = lines.join(''); lines[200] = 'changed\n'
  const after = lines.join(''); const computed = diff.computeLineDiff(before, after)
  assert.equal(computed.added, 1); assert.equal(computed.removed, 1)
  assert.ok(diff.buildDiffHunks(computed.rows).some((block: any) => block.type === 'gap'))
  assert.ok(diff.computeLineDiff('a', 'a\n').rows.some((row: any) => row.noNewline))
  const { DiffFileView } = await load('app/ui/src/builtin-tool-views.js', 'DiffFileView', {
    buildDiffHunks: diff.buildDiffHunks, shortPath: (value: string) => value, isInteractiveOpenFile: () => false,
    normalizeLanguage: () => '', useHighlightedLines: () => null, MiniCopy: 'mini-copy',
  })
  const copy = async () => false
  const tree = DiffFileView({ diff: { path: 'a.ts', oldText: before, newText: after }, computed, onCopy: copy, disabled: true })
  const button = nodes(tree).find(node => node.type === 'mini-copy')!
  assert.equal(button.props.disabled, true); assert.equal(button.props.onCopy, copy)
  assert.ok(button.props.getText().includes('-line 200\n+changed'))
  assert.ok(nodes(tree).some(node => node.props.className === 'dsb-diff-gap'))
  assert.ok(nodes(tree).some(node => node.props['data-kind'] === 'del'))
  assert.ok(nodes(tree).some(node => node.props['data-kind'] === 'add'))
})
test('命令输出沿用ANSI颜色，复制纯文本且禁用后不会调用剪贴板', async () => {
  const ansi = await load('app/ui/src/ansi.js', 'clipAnsiSpans, hasAnsiSequence, parseAnsiSpans, renderAnsiSpans')
  const copied: string[] = []
  const { CodeSection } = await load('app/ui/src/tool-card.js', 'CodeSection', { ...ansi, writeClipboard: () => { throw new Error('不得绕过复制回调') } })
  const props = { text: '\u001b[32mOK\u001b[0m\n'.repeat(30), ansi: true, unfolded: true, onCopy: async (value: string) => { copied.push(value); return true } }
  const tree = CodeSection(props)
  assert.ok(nodes(tree).some(node => node.props['data-fg'] === 'green'))
  assert.equal(nodes(tree).some(node => node.props.className === 'dsb-tool-fold'), false)
  nodes(tree).find(node => node.type === 'button')!.props.onClick(); await Promise.resolve()
  assert.deepEqual(copied, ['OK\n'.repeat(30)])
  const disabled = CodeSection({ ...props, disabled: true })
  nodes(disabled).find(node => node.type === 'button')!.props.onClick()
  assert.equal(copied.length, 1)
})
test('完整edit参数才显示差异，失败输出仍可见且旧复制回调在撤权后失效', async () => {
  const raw = await readFile(new URL('../src/remote/tool-detail.js', import.meta.url), 'utf8')
  const copied: string[] = []; let allowed = true
  const { ToolDetailField } = runInNewContext(`${strip(raw)}\n;({ ToolDetailField })`, {
    ...react, DetailReadQueue: class {}, argumentPresentation, fileArgumentPresentation, toolKind, argumentContent, resultContent,
    CodeSection: 'code', RecordedChange: 'diff', FileCodeView: 'file', ToolContentView: 'content', ToolFields: 'fields', writeClipboard: async (value: string) => { copied.push(value); return true },
  })
  const body = JSON.stringify({ path: 'a.ts', old_string: 'old\n', new_string: 'new\n', replace_all: true })
  const page = { available: true, text: body, previewLimited: false, nextOffset: null, outcome: 'failure', digest: 'one' }
  const reader = { value: page, canCopy: () => allowed, busy: false }
  const tree = ToolDetailField({ reader, field: 'arguments', name: 'edit' })
  const change = nodes(tree).find(node => node.type === 'diff')!
  assert.equal(change.props.before, 'old\n'); assert.equal(change.props.after, 'new\n')
  assert.ok(nodes(tree).some(node => node.children.some((value: any) => typeof value === 'string' && value.includes('不表示修改已应用'))))
  assert.ok(nodes(tree).some(node => node.type === 'code' && node.props.text === body))
  const partial = ToolDetailField({ reader: { ...reader, value: { ...page, nextOffset: 32768 } }, field: 'arguments', name: 'edit' })
  assert.equal(nodes(partial).some(node => node.type === 'diff'), false)
  allowed = false; await change.props.onCopy('old\n')
  assert.equal(copied.length, 0)
  const output = ToolDetailField({ reader: { ...reader, value: { ...page, text: '匹配失败' } }, field: 'output', name: 'edit' })
  assert.equal(nodes(output).find(node => node.type === 'code')?.props.text, '匹配失败')
  assert.equal(nodes(output).find(node => node.type === 'code')?.props.error, true)
})
test('通用详情直接呈现字段和相对输出行号，命令仍保留完整参数', async () => {
  const raw = await readFile(new URL('../src/remote/tool-detail.js', import.meta.url), 'utf8')
  const { ToolDetailField } = runInNewContext(`${strip(raw)}\n;({ ToolDetailField })`, {
    ...react, DetailReadQueue: class {}, argumentPresentation, fileArgumentPresentation, toolKind, argumentContent, resultContent,
    CodeSection: 'code', RecordedChange: 'diff', FileCodeView: 'file', ToolContentView: 'content', ToolFields: 'fields', ToolTextResult: 'prose', writeClipboard: async () => true,
  })
  const reader = (text: string) => ({ value: { available: true, text, previewLimited: false, nextOffset: null, outcome: 'success', digest: 'one' }, canCopy: () => true })
  const generic = ToolDetailField({ reader: reader('{"query":"needle","limit":10}'), name: 'ffgrep', field: 'arguments' })
  const content = nodes(generic).find(node => node.type === 'content')!
  assert.equal(content.props.content.kind, 'fields'); assert.equal(content.props.label, '调用参数')
  const result = ToolDetailField({ reader: reader('  原文\r\n第二行'), name: 'read', filePath: 'a.ts', field: 'output' })
  const file = nodes(result).find(node => node.type === 'file')!
  assert.equal(file.props.output, true); assert.equal(file.props.text, '  原文\r\n第二行'); assert.equal(file.props.path, 'a.ts')
  const source = '{"command":"echo ok","timeout":30}'
  const command = ToolDetailField({ reader: reader(source), name: 'bash', field: 'arguments' })
  assert.equal(nodes(command).find(node => node.type === 'file')?.props.language, 'bash')
  assert.ok(nodes(command).some(node => node.type === 'code' && node.props.text === source))
  const web = ToolDetailField({ reader: reader('网页正文\n[保留原字面]'), name: 'WebFetch', field: 'output' })
  assert.equal(nodes(web).find(node => node.type === 'prose')?.props.text, '网页正文\n[保留原字面]')
})
test('任务与搜索使用原列表正文，网页链接在失效后阻止点击', async () => {
  const shared = await load('app/ui/src/tool-view-shared.js', 'readArgText, readArgValue, shortPath, compact, errorLineOf, safeWebHref')
  const original = await load('app/ui/src/builtin-tool-views.js', 'TodoToolView, PresentToolView, SearchToolView, WebSearchToolView', {
    ...shared, formatToolDuration: () => '', formatResult: () => '', CodeSection: 'code',
    CheckIcon: 'check', FileIcon: 'file', FolderIcon: 'folder', SearchIcon: 'search', GlobeIcon: 'globe', ListCheckIcon: 'tasks', isInteractiveOpenFile: () => false,
  })
  const raw = await readFile(new URL('../src/remote/tool-content.js', import.meta.url), 'utf8')
  const { ToolContentView } = runInNewContext(`${strip(raw)}\n;({ ToolContentView })`, { ...react, ...original, MiniCopy: 'copy', CodeSection: 'code', FileCodeView: 'file', TOOL_FIELD_LABELS })
  const render = (content: any, Component: any, canNavigate = () => false) => {
    const tree = ToolContentView({ content, label: '调用参数', raw: 'original', onCopy: async () => true, canNavigate })
    const view = nodes(tree).find(node => node.type === Component)!
    const body = Component(view.props)
    return typeof body.type === 'function' ? body.type({ ...body.props, children: body.children }) : body
  }
  const tasks = render(argumentContent('todo_write', '{"todos":[{"content":"任务一","status":"completed"},{"content":"任务二","status":"in_progress"}]}', true), original.TodoToolView)
  assert.equal(nodes(tasks).filter(node => node.type === 'li').length, 2)
  assert.ok(nodes(tasks).some(node => node.props['data-status'] === 'in_progress'))
  assert.equal(nodes(tasks).some(node => node.props.className === 'dsb-tool-head'), false)
  const search = { shape: 'matches', truncated: true, total: 5, files: [{ path: '/tmp/a.ts', matches: [{ lineNumber: 12, line: 'needle' }] }] }
  const found = render(resultContent('grep', JSON.stringify(search), true, 'success'), original.SearchToolView)
  assert.ok(nodes(found).some(node => node.children.includes('/tmp/a.ts:12')))
  assert.ok(nodes(found).some(node => node.children.includes('5 matches')))
  assert.ok(nodes(found).some(node => node.children.includes('Truncated')))
  let allowed = true
  const web = { sources: [{ url: 'https://example.com', title: '文档', snippet: '全部摘要', publishedAt: '2026-01-01' }, { url: 'javascript:alert(1)' }], truncated: false }
  const links = render(resultContent('web_search', JSON.stringify(web), true, 'success'), original.WebSearchToolView, () => allowed)
  const anchors = nodes(links).filter(node => node.type === 'a')
  assert.equal(anchors.length, 1); assert.ok(nodes(links).some(node => node.children.includes('2026-01-01')))
  let prevented = 0; const event = { preventDefault: () => { prevented++ } }
  anchors[0].props.onClick(event); assert.equal(prevented, 0)
  allowed = false; anchors[0].props.onClick(event); anchors[0].props.onAuxClick(event); assert.equal(prevented, 2)
})
test('通用字段视图保留false/0/空值，长列表分批呈现且复制完整原文', async () => {
  const raw = await readFile(new URL('../src/remote/tool-content.js', import.meta.url), 'utf8')
  const { ToolFields, ToolValue, ToolContentView, ToolTextResult } = runInNewContext(`${strip(raw)}\n;({ ToolFields, ToolValue, ToolContentView, ToolTextResult })`, {
    ...react, MiniCopy: 'copy', CodeSection: 'code', TOOL_FIELD_LABELS, safeWebHref: () => null,
  })
  const value = JSON.parse('{"enabled":false,"count":0,"empty":"","missing":null,"__proto__":"保留"}')
  const view = ToolFields({ value })
  assert.equal(nodes(view).filter(node => node.type === 'dt').length, 5)
  for (const [value, expected] of [[false, 'false'], [0, '0'], ['', '""'], [null, 'null']]) {
    assert.equal(ToolValue({ value, canNavigate: () => false }).children[0], expected)
  }
  assert.equal(nodes(ToolFields({ value: Array.from({ length: 50 }, (_, index) => index) })).filter(node => node.type === 'dt').length, 16)
  const copied: string[] = []; const source = '{\n  "enabled": false\n}'
  const content = ToolContentView({ content: { kind: 'fields', value }, label: '参数', raw: source, disabled: true, onCopy: async (text: string) => { copied.push(text); return true } })
  const copy = nodes(content).find(node => node.type === 'copy')!
  assert.equal(copy.props.text, source); assert.equal(copy.props.disabled, true)
  await copy.props.onCopy(copy.props.text); assert.deepEqual(copied, [source])
  const prose = ToolTextResult({ text: '<img src="https://example.com">', label: '输出' })
  assert.equal(nodes(prose).some(node => node.type === 'img'), false)
  assert.ok(nodes(prose).some(node => node.children.includes('<img src="https://example.com">')))
})
test('大差异计算在换内容或卸载时取消，迟到结果不能替换当前差异', async () => {
  const raw = await readFile(new URL('../src/remote/change-view.js', import.meta.url), 'utf8')
  const slots: any[] = []; let cursor = 0; let effects: (() => void)[] = []
  const cell = (make: () => any) => slots[cursor++] ??= make()
  const pending: { signal: AbortSignal; resolve: (value: any) => void }[] = []
  const { useLineDiff } = runInNewContext(`${strip(raw)}\n;({ useLineDiff })`, {
    ...react, AbortController, isLargeDiff: () => true,
    useState: (initial: any) => {
      const slot = cell(() => ({ value: initial }))
      return [slot.value, (next: any) => { slot.value = typeof next === 'function' ? next(slot.value) : next }]
    },
    useEffect: (start: () => (() => void), deps: any[]) => {
      const slot = cell(() => ({}))
      if (!slot.deps || deps.some((value, index) => value !== slot.deps[index])) effects.push(() => {
        slot.cleanup?.(); slot.deps = deps; slot.cleanup = start()
      })
    },
    computeLineDiffAsync: (_before: string, _after: string, options: { signal: AbortSignal }) => new Promise(resolve => pending.push({ signal: options.signal, resolve })),
  })
  const render = (after: string) => {
    cursor = 0; effects = []
    const value = useLineDiff('old', after)
    for (const effect of effects) effect()
    return value
  }
  render('one'); render('two')
  assert.equal(pending[0].signal.aborted, true)
  pending[0].resolve({ rows: ['wrong'] }); await Promise.resolve()
  assert.equal(render('two').computed, null)
  const current = { rows: ['right'] }
  pending[1].resolve(current); await Promise.resolve()
  assert.equal(render('two').computed, current)
  for (const slot of slots) slot.cleanup?.()
  assert.equal(pending[1].signal.aborted, true)
})
async function readerFixture(body: string) {
  const raw = await readFile(new URL('../src/remote/tool-detail.js', import.meta.url), 'utf8')
  const slots: any[] = []; let cursor = 0; let changed = false; let effects: (() => void)[] = []
  const requests: { payload: any; signal: AbortSignal; resolve: (value: unknown) => void; reject: (error: Error) => void }[] = []
  const cell = (make: () => any) => slots[cursor++] ??= make()
  const effect = (start: () => (() => void) | void, deps: any[]) => {
    const slot = cell(() => ({}))
    if (!slot.deps || deps.some((value, index) => !Object.is(value, slot.deps[index]))) effects.push(() => {
      slot.cleanup?.(); slot.deps = deps; slot.cleanup = start()
    })
  }
  const { useToolDetail } = runInNewContext(`${strip(raw)}\n;({ useToolDetail })`, {
    ...react, AbortController, DetailReadQueue, appendDetailPage, detailPage, keepDetailOnFailure, toolDetailFailure, errorCode, toolKind,
    useState: (initial: any) => {
      const slot = cell(() => ({ value: typeof initial === 'function' ? initial() : initial }))
      return [slot.value, (next: any) => { const value = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(value, slot.value)) { slot.value = value; changed = true } }]
    },
    useRef: (initial: any) => cell(() => ({ current: initial })), useEffect: effect, useLayoutEffect: effect,
    document: { visibilityState: 'visible', body: { hasAttribute: () => false } },
    call: (_endpoint: string, payload: any, signal: AbortSignal) => new Promise((resolve, reject) => requests.push({ payload, signal, resolve, reject })),
  })
  const reference = { sessionId: 'part-a', callId: 'call-a', callSeq: 1 }
  const props = { tool: { reference, name: 'write', outcome: 'success' }, field: 'arguments', scope: { sessionId: 'part-a' },
    fullMessages: true, enabled: true, node: { current: { isConnected: true, closest: () => null } } }
  const render = (): any => {
    for (let count = 0; count < 15; count++) {
      changed = false; cursor = 0; effects = []
      const value = useToolDetail(props)
      for (const start of effects) start()
      if (!changed) return value
    }
    throw new Error('工具读取更新未收敛')
  }
  const settle = async () => { for (let index = 0; index < 20; index++) await Promise.resolve() }
  const complete = async (index: number) => {
    const request = requests[index]; const offset = request.payload.offset ?? 0; const end = Math.min(body.length, offset + 32768)
    request.resolve({ available: true, redacted: true, ...reference, field: 'arguments', status: 'success', text: body.slice(offset, end),
      offset, totalChars: body.length, nextOffset: end < body.length ? end : null, digest: 'a'.repeat(64) })
    await settle(); render(); await settle()
  }
  return { props, requests, render, settle, complete, close: () => { for (const slot of slots) slot.cleanup?.() } }
}
test('已展开文件参数自动续读到完整正文或128Ki预算，输出不自动翻页', async t => {
  for (const length of [40000, 140000]) {
    const body = JSON.stringify({ path: 'a.txt', content: 'x'.repeat(length) })
    const f = await readerFixture(body); t.after(f.close)
    f.render(); await f.settle()
    const pages = Math.min(4, Math.ceil(body.length / 32768))
    for (let index = 0; index < pages; index++) {
      assert.equal(f.requests[index].payload.offset ?? 0, index * 32768)
      if (index) assert.equal(f.requests[index].payload.digest, 'a'.repeat(64))
      await f.complete(index)
    }
    const value = f.render().value
    assert.equal(f.requests.length, pages); assert.equal(value.text, body.slice(0, 128 * 1024))
    assert.equal(value.previewLimited, length > 128 * 1024)
    const file = fileArgumentPresentation('write', value.text, !value.previewLimited && value.nextOffset === null)
    assert.equal(file?.edits[0].after ?? null, length < 128 * 1024 ? 'x'.repeat(length) : null)
  }
  const f = await readerFixture('x'.repeat(40000)); t.after(f.close); f.props.field = 'output'
  f.render(); await f.settle()
  f.requests[0].resolve({ available: true, redacted: true, ...f.props.tool.reference, field: 'output', status: 'success', text: 'x'.repeat(32768),
    offset: 0, totalChars: 40000, nextOffset: 32768, digest: 'a'.repeat(64) })
  await f.settle(); f.render(); await f.settle()
  assert.equal(f.requests.length, 1)
})
test('自动续读遇到超时不重试，关闭后取消在途请求且拒绝迟到正文', async t => {
  for (const cancel of [false, true]) {
    const f = await readerFixture(JSON.stringify({ path: 'a.txt', content: 'x'.repeat(70000) })); t.after(f.close)
    f.render(); await f.settle(); await f.complete(0)
    assert.equal(f.requests.length, 2)
    if (cancel) {
      f.props.enabled = false; f.render()
      assert.equal(f.requests[1].signal.aborted, true)
      await f.complete(1)
      assert.equal(f.render().value, null)
    } else {
      f.requests[1].reject(new DeckError('RPC_TIMEOUT', '模拟超时')); await f.settle(); f.render(); await f.settle()
      assert.ok(f.render().error); assert.equal(f.render().value.text.length, 32768)
    }
    assert.equal(f.requests.length, 2)
  }
})
test('单张工具卡出错时使用原边界隔离，重试仅重挂载子卡片', async () => {
  class Base {
    props: any; state: any
    constructor(props: any) { this.props = props }
    setState(update: any) { this.state = { ...this.state, ...(typeof update === 'function' ? update(this.state) : update) } }
  }
  const { CellErrorBoundary } = await load('error-boundary.js', 'CellErrorBoundary', { ReactComponent: Base, Fragment: 'fragment', ViewCard: 'view-card' })
  const child = { type: 'file' }; const boundary = new CellErrorBoundary({ children: child, resetKey: 'one' })
  assert.equal(boundary.render(), child)
  boundary.setState(CellErrorBoundary.getDerivedStateFromError())
  assert.equal(boundary.render().props.role, 'alert')
  boundary.retry(); assert.equal(boundary.render().children[0], child)
  const state = CellErrorBoundary.getDerivedStateFromProps({ resetKey: 'two' }, { ...boundary.state, failed: true })
  assert.equal(state.failed, false); assert.equal(state.retryCount, 0)
})
