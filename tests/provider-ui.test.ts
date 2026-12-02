// SPDX-License-Identifier: Apache-2.0
// CI读取固定原版组件，调用真实草稿/字段/列表逻辑；本机仅定义，不运行测试或界面。
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { paintProviderComponents } from '../scripts/paint-components.mjs'
import { loadProviderSource, PROVIDER_UI_COMMIT, PROVIDER_UI_FILES, PROVIDER_UI_PREFIX, providerUiRoot, readProviderSource, resolveProviderSource } from '../scripts/provider-ui.mjs'
import { ProviderSession, ProviderWriteLedger } from '../src/shared/provider-settings.ts'
interface VNode { type: any; props: Record<string, any>; children: any[] }
interface Slot { value?: any; deps?: unknown[]; cleanup?: (() => void) | void }
const client = fileURLToPath(new URL('../', import.meta.url)); const source = path.resolve(client, '../DS-Bot')
const root = providerUiRoot(client, source)
const plain = (value: any): any => JSON.parse(JSON.stringify(value))
const strip = (text: string) => text.replace(/^import .*\r?\n/gm, '').replace(/^export /gm, '')
const nodes = (node: any): VNode[] => Array.isArray(node) ? node.flatMap(nodes) : node?.children ? [node, ...node.children.flatMap(nodes)] : []
function hooks(extra: Record<string, any> = {}) {
  const slots: Slot[] = []; let cursor = 0; let effects: (() => void)[] = []
  const cell = (start: () => Slot) => slots[cursor++] ??= start()
  const effect = (start: () => (() => void) | void, deps: unknown[]) => {
    const slot = cell(() => ({}))
    if (!slot.deps || !deps.every((value, index) => Object.is(value, slot.deps?.[index]))) effects.push(() => { slot.cleanup?.(); slot.deps = deps; slot.cleanup = start() })
  }
  const globals = {
    h: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
    useState: (initial: any) => { const slot = cell(() => ({ value: typeof initial === 'function' ? initial() : initial })); return [slot.value, (value: any) => { slot.value = typeof value === 'function' ? value(slot.value) : value }] },
    useRef: (initial: any) => cell(() => ({ value: { current: initial } })).value,
    useEffect: effect, useLayoutEffect: effect,
    useMemo: (make: () => any) => make(), useFlip: () => {}, useMorph: () => {},
    t: (value: string) => value, hostText: (value: string) => value,
    structuredClone, setTimeout: () => 1, clearTimeout: () => {},
    SPRING_SHAPE: { duration: 120, easing: 'ease' }, SPRING_TAP: { duration: 120, easing: 'ease' }, reducedMotion: () => true,
    PlusIcon: 'plus', CheckIcon: 'check', SearchIcon: 'search', RefreshIcon: 'refresh', TextIcon: 'text', ImageIcon: 'image', TrashIcon: 'trash', CloseIcon: 'close', GripIcon: 'grip', ChevronDownIcon: 'chevron',
    SelectMenu: 'select', BotAvatar: 'avatar', KeyIcon: 'key', MaskedInput: 'masked', EyeIcon: 'eye', HideIcon: 'hide', ChevronRightIcon: 'chevron-right', ProviderLogo: 'logo', PROVIDER_LOGO_CSS: '', matchProviderId: () => '', isLocalRoute: () => false,
    ...extra,
  }
  return { globals, render: (Component: any, props: any): VNode => { cursor = 0; effects = []; const tree = Component(props); for (const run of effects) run(); return tree }, close: () => { for (const slot of slots) slot.cleanup?.() } }
}
const detail = () => ({ id: 'relay', name: 'Relay', family: 'pi-ai', declared: true, writable: true, revision: 8, removable: false,
  fields: ['models', 'retryPolicy'], key: null, env: [], displayName: {}, baseURL: {}, api: {},
  models: { user: [{ id: 'a', name: 'A', contextWindow: 262144, maxTokens: 8192, input: ['text'], reasoningEfforts: { high: 'high' }, compat: { supportsStore: false } }, { id: 'b' }], inherited: [], installed: [], served: [], reasoningLevels: ['off', 'low', 'high'], defaults: {} },
  retry: { value: { mode: 'normal', maxRetries: 5 }, defaults: {}, modes: ['normal', 'always'], codes: ['TIMEOUT'] } })
const settle = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve() }

test('模型组件来自固定Git对象，锚点变更即失败，词典仍绑定主UI语言实例', async () => {
  for (const name of PROVIDER_UI_FILES) {
    const id = resolveProviderSource(`@dsbot/provider-ui/${name}`, undefined, client, source)
    assert.equal(id, PROVIDER_UI_PREFIX + name)
    const raw = await readProviderSource(root, name)
    assert.equal(await loadProviderSource(id!, client, source), paintProviderComponents(raw, name))
    assert.equal(paintProviderComponents(raw.replace(/\r?\n/g, '\r\n'), name), paintProviderComponents(raw, name))
  }
  assert.throws(() => paintProviderComponents('changed', 'providers-page.js'), /结构已变化/)
  assert.equal(resolveProviderSource('./i18n.js', PROVIDER_UI_PREFIX + 'model-editor.js', client, source), path.join(client, 'src/remote/provider-locale.js'))
  assert.equal(resolveProviderSource('./motion.js', PROVIDER_UI_PREFIX + 'model-editor.js', client, source), path.join(source, 'ds-bot/src/client/motion.js'))
  assert.throws(() => resolveProviderSource('@dsbot/provider-ui/../../host.js', undefined, client, source))
})
test('原模型编辑器保留高级字段，支持自然容量、行内编辑与完整列表重排', async t => {
  const env = hooks(); t.after(env.close)
  const { ModelsEditor, DragList, parseCapacity, formatCapacity, modelRows } = runInNewContext(`${strip(await readProviderSource(root, 'model-editor.js'))}\n;({ ModelsEditor, DragList, parseCapacity, formatCapacity, modelRows })`, env.globals)
  assert.equal(parseCapacity('1.5M'), 1500000); assert.equal(parseCapacity('256K'), 256000); assert.equal(formatCapacity(262144), '262,144')
  const info = detail(); let draft: any = { models: structuredClone(info.models.user) }
  const render = () => env.render(ModelsEditor, { detail: info, draft, update: (patch: any) => { draft = { ...draft, ...patch } }, disabled: false, discover: async () => [] })
  const list = () => nodes(render()).find(node => node.type === DragList)!
  list().props.onMove(0, 1)
  assert.deepEqual(draft.models.map((row: any) => row.id), ['b', 'a'])
  const editor = list().props.renderEditor(modelRows(info, draft).rows[1], 1)
  editor.props.onChange({ ...draft.models[1], name: 'Renamed', contextWindow: 1000000 })
  assert.equal(draft.models[1].contextWindow, 1000000)
  assert.deepEqual(plain(draft.models[1].compat), { supportsStore: false })
  assert.deepEqual(plain(draft.models[1].reasoningEfforts), { high: 'high' })
  assert.equal(draft.models[1].maxTokens, 8192)
})
test('真实上游详情表单通过Deck保存会话发送差量，刷新错误不撤销成功，未知结果阻止第二次提交', async t => {
  const models = runInNewContext(`${strip(await readProviderSource(root, 'model-editor.js'))}\n;({ modelRows })`, hooks().globals)
  let saved: any = detail(); let fail = false; const calls: any[] = []
  const ledger = new ProviderWriteLedger()
  const session = new ProviderSession({ ledger, active: () => true, writable: () => true,
    call: async (endpoint, payload: any) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'provider-detail') return saved
      assert.equal(endpoint, 'provider-save')
      if (fail) throw new Error('断线')
      saved = { ...saved, revision: 9, models: { ...saved.models, user: payload.patch.models }, retry: { ...saved.retry, value: payload.patch.retryPolicy } }
      return saved
    } })
  const env = hooks({ ModelsEditor: 'models-editor', RetryEditor: 'retry-editor', ChatGPTSettings: 'chatgpt', MODEL_EDITOR_CSS: '', RETRY_EDITOR_CSS: '', modelRows: models.modelRows })
  t.after(env.close); t.after(() => session.dispose())
  const { ProviderEditor, SaveBar } = runInNewContext(`${strip(paintProviderComponents(await readProviderSource(root, 'providers-page.js'), 'providers-page.js'))}\n;({ ProviderEditor, SaveBar })`, env.globals)
  const actions = { providerDetail: (id: string) => session.detail(id), saveProvider: (body: any) => session.save(body),
    providerWritable: () => !ledger.pending && ledger.blocked.size === 0, refreshModels: async () => { throw new Error('目录刷新失败') } }
  const render = () => env.render(ProviderEditor, { kind: 'provider', id: 'relay', actions, roster: { bots: [] } })
  render(); await settle()
  const model = nodes(render()).find(node => node.type === 'models-editor')!
  model.props.update({ models: [{ ...model.props.draft.models[0], contextWindow: 1000000 }, model.props.draft.models[1]], retry: { mode: 'always', backoff: { initialDelayMs: 500 } } })
  nodes(render()).find(node => node.type === SaveBar)!.props.onSave(); await settle()
  assert.equal(calls[1].payload.revision, 8)
  assert.deepEqual(plain(calls[1].payload.patch.models[0].compat), { supportsStore: false })
  assert.equal(calls[1].payload.patch.retryPolicy.mode, 'always')
  assert.equal(nodes(render()).find(node => node.type === SaveBar)!.props.notice, 'Saved')
  fail = true
  const edit = nodes(render()).find(node => node.type === 'models-editor')!
  edit.props.update({ models: [{ ...edit.props.draft.models[0], name: 'Later' }, edit.props.draft.models[1]] })
  nodes(render()).find(node => node.type === SaveBar)!.props.onSave(); await settle()
  const bar = nodes(render()).find(node => node.type === SaveBar)!
  assert.equal(bar.props.ready, false)
  bar.props.onSave(); await settle()
  assert.equal(calls.length, 3)
})

test('新版原服务端与Deck详情/保存接线保留兼容字段和实际思考配置，外部revision冲突不覆盖', async t => {
  const fixedSource = (file: string) => execFileSync('git', ['-C', root, 'show', `${PROVIDER_UI_COMMIT}:ds-bot/src/host/${file}`], { encoding: 'utf8' })
  const schema = runInNewContext(`${strip(fixedSource('provider-schema.js'))}\n;({ PROTOCOLS, protocolsOf, reasoningLevelsOf, retryShapeOf, schemaDefault })`)
  const raw = fixedSource('providers.js').replace(/^export \{[^\r\n]+\} from [^\r\n]+\r?\n/gm, '')
  const { install } = runInNewContext(`${strip(raw)}\n;({ install })`, { ...schema, serviceOf: (ctx: any, name: string) => ctx.get(name), CHATGPT_PROVIDER: 'openai-chatgpt', URL })
  let revision = 5
  let user: any = { providers: { relay: {
    api: 'openai-responses', baseURL: 'https://relay.example/v1', apiKeyEnv: 'FICTIONAL_PROVIDER_KEY',
    models: [{ id: 'a', name: '原模型', contextWindow: 128000, maxTokens: 8192, input: ['text'], reasoningEfforts: { high: 'high' }, compat: { supportsStore: false } }, { id: 'b', contextWindow: 64000 }],
  } } }
  const llm = { listConfigurableProviders: () => [{ provider: 'relay', displayName: 'Relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'], declared: true }] }
  const writes: any[] = []
  const settings = { describe: () => [{ ns: 'llm-pi-ai', revision, value: user, user, base: {} }],
    mutate: async (ns: string, operations: any[], expected: number) => {
      assert.equal(ns, 'llm-pi-ai'); assert.equal(expected, revision)
      const next = structuredClone(user)
      for (const operation of operations) {
        const parent = operation.path.slice(0, -1).reduce((value: any, key: string) => value[key] ??= {}, next)
        if (operation.op === 'set') parent[operation.path.at(-1)] = structuredClone(operation.value)
        else delete parent[operation.path.at(-1)]
      }
      writes.push(operations); user = next; revision++
    } }
  const credentials = { describe: async () => ({ configured: true, writable: true, source: 'file', masked: '••••demo' }) }
  const services: Record<string, any> = { settings, credentials, llm }
  const rt: any = { ctx: { llm, get: (name: string) => services[name] },
    catalog: async () => user.providers.relay.models.map((row: any) => ({ ...row, provider: 'relay', ref: `relay/${row.id}` })), dropCatalog: () => {} }
  install(rt)
  const session = new ProviderSession({ ledger: new ProviderWriteLedger(), active: () => true, writable: () => true,
    call: async (endpoint, body: any) => endpoint === 'provider-detail' ? rt.providerDetail(body.provider) : rt.saveProvider(body) })
  t.after(() => session.dispose())
  const first = await session.detail('relay')
  const rows = first.models.user as any[]
  const result = await session.save({ provider: 'relay', revision: first.revision, patch: { models: [{ ...rows[0], contextWindow: 1000000 }, rows[1]], retryPolicy: { mode: 'normal', maxRetries: 7 } } })
  assert.equal((result.models.user as any[])[0].contextWindow, 1000000)
  assert.deepEqual(plain((result.models.user as any[])[0].reasoningEfforts), { high: 'high' })
  assert.deepEqual(plain((result.models.user as any[])[0].compat), { supportsStore: false })
  assert.equal((result.models.user as any[])[1].contextWindow, 64000)
  assert.equal(user.providers.relay.apiKeyEnv, 'FICTIONAL_PROVIDER_KEY')
  const count = writes.length; revision++
  await assert.rejects(session.save({ provider: 'relay', revision: result.revision, patch: { retryPolicy: null } }), { code: 'bot/stale' })
  assert.equal(writes.length, count)
})
