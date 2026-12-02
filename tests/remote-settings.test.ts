// SPDX-License-Identifier: Apache-2.0
// 回归定义由CI执行；覆盖固定上游导航、真实表单事件及远程设置边界。
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { SETTINGS_UI_FILES, paintSettingsComponents } from '../scripts/paint-components.mjs'
import { loadProviderSource, PROVIDER_UI_PREFIX, providerUiRoot, readProviderSource, resolveProviderSource } from '../scripts/provider-ui.mjs'
import { ExtraSettingsLedger, extraDefaults, extraSettingsKey, extraSettingsPatch, settingsPageAvailable, settingsPageReadable } from '../src/shared/remote-settings-model.ts'
import { DeckError } from '../src/shared/validation.ts'
const client = fileURLToPath(new URL('../', import.meta.url)); const source = path.resolve(client, '../DS-Bot')
const root = providerUiRoot(client, source)
const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
const defaults = (archive = false) => ({ schema: 1, defaults: { schema: 1, autoArchive: archive } })
interface Node { type: any; props: Record<string, any>; children: any[] }
const nodes = (value: any): Node[] => Array.isArray(value) ? value.flatMap(nodes) : value?.children ? [value, ...value.children.flatMap(nodes)] : []
function fixture(raw: string, extra: Record<string, any> = {}) {
  const imports: Record<string, any> = {}
  for (const match of raw.matchAll(/^import\s+\{([^}]+)\}\s+from[^\r\n]+/gm)) for (const part of match[1].split(',')) {
    const name = part.trim().split(/\s+as\s+/).at(-1)!
    imports[name] = name
  }
  let cursor = 0; const slots: any[] = []
  const cell = (value: () => any) => slots[cursor++] ??= value()
  const code = raw.replace(/^import\s+(?:[^'"{}]*\{[^}]*\}[^\r\n]*from\s*)?['"][^'"\r\n]+['"];?\r?\n/gm, '')
    .replace(/^export \{[^}]+\};?\r?\n/gm, '').replace(/^export /gm, '')
  const globals = { ...imports, Component: class {},
    h: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children }),
    useState: (initial: any) => { const state = cell(() => ({ value: typeof initial === 'function' ? initial() : initial })); return [state.value, (next: any) => { state.value = typeof next === 'function' ? next(state.value) : next }] },
    useRef: (initial: any) => cell(() => ({ current: initial })), useEffect: () => {}, useLayoutEffect: () => {},
    useMemo: (make: () => any) => make(), useCallback: (fn: any) => fn, useGlide: () => ({ box: { current: null }, thumb: { current: null } }),
    t: (key: string) => key, isMainOf: () => false, isLocalRoute: () => false, runningEnterMode: (prefs: any) => prefs?.runningEnter ?? 'queue',
    canAutoStartTour: () => false, hasSectionTour: () => false, useEscape: () => {}, SETTINGS_ICONS: {}, PREFERENCE_ITEMS: new Set(),
    setTimeout: () => 1, clearTimeout: () => {}, ...extra,
  }
  return { load: (expression: string) => runInNewContext(`${code}\n;(${expression})`, globals),
    render: (Component: any, props: any) => { cursor = 0; return Component(props) } }
}
test('整套设置由固定新版对象只读接入，旧聊天及共享状态不产生第二套实例', async () => {
  for (const name of SETTINGS_UI_FILES) {
    const raw = await readProviderSource(root, name)
    const adapted = paintSettingsComponents(raw, name)
    assert.equal(await loadProviderSource(PROVIDER_UI_PREFIX + name, client, source), adapted)
    assert.equal(paintSettingsComponents(raw.replace(/\r?\n/g, '\r\n'), name), adapted)
  }
  for (const name of ['settings.js', 'settings-pages.js', 'bot-settings.js', 'styles.js']) assert.throws(() => paintSettingsComponents('changed', name), /结构已变化/)
  for (const name of ['appearance.js', 'model-menu.js', 'schedules.js']) {
    assert.equal(resolveProviderSource(`@dsbot/client/${name}`, undefined, client, source), PROVIDER_UI_PREFIX + name)
    assert.equal(resolveProviderSource(`./${name}`, path.join(source, 'ds-bot/src/client/settings.js'), client, source), PROVIDER_UI_PREFIX + name)
  }
  assert.equal(resolveProviderSource('./overlay-hooks.js', PROVIDER_UI_PREFIX + 'settings.js', client, source), path.join(source, 'ds-bot/src/client/overlay-hooks.js'))
  assert.equal(resolveProviderSource('./api.js', PROVIDER_UI_PREFIX + 'appearance-page.js', client, source), path.join(source, 'ds-bot/src/client/api.js'))
})
test('原通用页分基础与高级，真实事件保存Enter方式，默认归档放在基础区域', async () => {
  const raw = paintSettingsComponents(await readProviderSource(root, 'settings.js'), 'settings.js')
  const env = fixture(raw); const { GeneralPage } = env.load('{ GeneralPage }')
  const writes: any[] = []
  const props = { roster: { prefs: {}, models: [] }, dsh: undefined,
    actions: { deckEnterMode: true, deckSettingsWrite: () => true, setPrefs: (patch: any) => { writes.push(patch); return Promise.resolve() } }, run: (promise: any) => promise }
  let tree = env.render(GeneralPage, props)
  const enter = nodes(tree).find(node => node.props.label === 'Enter while running' && node.props.pick)!
  await enter.props.pick('steer')
  assert.deepEqual(plain(writes), [{ runningEnter: 'steer' }])
  const basics = nodes(tree).find(node => node.props.key === 'basics')!
  assert.ok(nodes(basics).some(node => node.type === 'DefaultExtras'))
  assert.equal(nodes(tree).some(node => node.props.label === 'Group memory size'), false)
  nodes(tree).find(node => node.props['data-tour'] === 'advanced')!.props.onClick()
  tree = env.render(GeneralPage, props)
  assert.ok(nodes(tree).some(node => node.props.label === 'Group memory size'))
  props.actions.deckEnterMode = false
  assert.equal(nodes(env.render(GeneralPage, props)).some(node => node.props.label === 'Enter while running'), false)
})
test('增补基础页不显示消息方式，新旧回包均能独立保存默认归档', async () => {
  const raw = await readFile(new URL('../src/remote/settings-extras.js', import.meta.url), 'utf8')
  for (const legacy of [undefined, 'steer']) {
    const writes: any[] = []
    const context = { epoch: 1, mode: 'phone', cached: false, roster: {} }
    const env = fixture(raw, { ExtraSettingsLedger, extraDefaults, extraSettingsKey,
      useContext: () => context, useSyncExternalStore: () => {}, text: (en: string) => en, hostText: (text: string) => text,
      call: async (endpoint: string, payload: any) => { writes.push({ endpoint, payload }); return defaults(payload.autoArchive) },
      document: { visibilityState: 'visible', body: { hasAttribute: () => false } } })
    const { DefaultExtras } = env.load('{ DefaultExtras }')
    const tree = env.render(DefaultExtras, { roster: { extras: { schema: 1, defaults: { schema: 1, autoArchive: true, messageMode: legacy } } }, actions: {}, Row: 'row', Switch: 'switch' })
    tree.props.ref.current = { isConnected: true, closest: () => null }
    assert.equal(nodes(tree).some(node => node.type === 'select'), false)
    assert.equal(nodes(tree).some(node => node.props.label === 'Default message delivery'), false)
    const toggle = nodes(tree).find(node => node.type === 'switch')!
    assert.equal(toggle.props.on, true)
    await toggle.props.onChange(false)
    assert.deepEqual(writes, [{ endpoint: 'extra-defaults-set', payload: { autoArchive: false } }])
  }
})

test('原设置导航保留团队/连接分类与服务商详情，电脑接管不出现在导航', async () => {
  const env = fixture(paintSettingsComponents(await readProviderSource(root, 'settings.js'), 'settings.js'))
  const { SettingsDialog } = env.load('{ SettingsDialog }')
  const actions = { providers: () => {}, deckSettingsPage: settingsPageAvailable, deckSettingsRead: (page: string) => settingsPageReadable(page, 'phone') }
  const props = { page: 'models', id: 'provider:relay', roster: { bots: [], rooms: [], byId: {}, roomsById: {}, models: [] }, actions,
    dsh: { ownWindow: false, sections: [], items: [], renderSlot: () => null } }
  const tree = env.render(SettingsDialog, props)
  assert.ok(nodes(tree).some(node => node.type === 'ProviderPage' && node.props.route === 'provider:relay'))
  assert.ok(nodes(tree).some(node => node.children.includes('Team')))
  assert.ok(nodes(tree).some(node => node.children.includes('Connect')))
  assert.equal(nodes(tree).some(node => node.children.includes('Computer use')), false)
  assert.equal(nodes(tree).some(node => node.children.includes('Browser')), false)
  props.id = 'advanced:relay'
  assert.ok(nodes(env.render(SettingsDialog, props)).some(node => node.type === 'ProviderPage' && node.props.route === 'advanced:relay'))
})
test('默认设置与Bot归档严格验证回执，Bot旧消息方式和跨字段修改均拒绝', async () => {
  assert.equal(extraDefaults({ schema: 1, defaults: { schema: 2 } }), null)
  for (const mode of [undefined, null, 'inherit', 'queue', 'steer']) {
    assert.throws(() => extraSettingsPatch(null, { messageMode: mode }), { code: 'bot/invalid' })
    assert.throws(() => extraSettingsPatch('bot-a', { messageMode: mode }), { code: 'bot/invalid' })
  }
  assert.throws(() => extraSettingsPatch(null, { messageMode: 'steer', autoArchive: true }), { code: 'bot/invalid' })
  assert.deepEqual(extraSettingsPatch('bot-a', { autoArchive: null }), { id: 'bot-a', autoArchive: null })
  const ledger = new ExtraSettingsLedger(); const calls: any[] = []
  const result = await ledger.save(null, { autoArchive: true }, async (endpoint, payload) => { calls.push({ endpoint, payload }); return defaults(true) }, () => true)
  assert.equal(extraDefaults(result)?.autoArchive, true)
  assert.deepEqual(calls, [{ endpoint: 'extra-defaults-set', payload: { autoArchive: true } }])
  assert.deepEqual(extraDefaults({ schema: 1, defaults: { schema: 1, messageMode: 'steer', autoArchive: false } }), { autoArchive: false })
  await assert.rejects(ledger.save('bot-a', { autoArchive: true }, async () => ({ autoArchive: false }), () => true), { code: 'bot/incompatible' })
  assert.ok(ledger.unknown.has(extraSettingsKey('bot-a')))
})
test('设置结果未知跨页面锁定且不重发，必须读取原对象完整状态才能继续', async () => {
  const ledger = new ExtraSettingsLedger(); let calls = 0
  await assert.rejects(ledger.save('bot-a', { autoArchive: true }, async () => { calls++; throw new Error('断线') }, () => true))
  await assert.rejects(ledger.save(null, { autoArchive: false }, async () => { calls++; return defaults() }, () => true), { code: 'bot/refused' })
  assert.equal(calls, 1)
  await assert.rejects(ledger.reconcile('bot-a', async () => ({ unchanged: true }), () => true), { code: 'bot/incompatible' })
  assert.ok(ledger.unknown.has(extraSettingsKey('bot-a')))
  await assert.rejects(ledger.reconcile('bot-a', async () => ({ bots: [{ id: 'bot-b', extras: {} }] }), () => true), { code: 'bot/incompatible' })
  const value = await ledger.reconcile('bot-a', async (endpoint, payload) => {
    assert.equal(endpoint, 'state'); assert.deepEqual(payload, { since: -1 })
    return { revision: 5, bots: [{ id: 'bot-a', extras: { autoArchive: true } }] }
  }, () => true)
  assert.equal(value.autoArchive, true); assert.equal(ledger.unknown.size, 0)
  await assert.rejects(ledger.save('bot-a', { autoArchive: false }, async () => { throw new Error('断线') }, () => true))
  const removed = await ledger.reconcile('bot-a', async () => ({ revision: 6, bots: [] }), () => true)
  assert.equal(removed.deleted, true); assert.equal(ledger.unknown.size, 0)
})
test('设置提交前隐藏不发送，写后隐藏和同时点击保持单次操作', async () => {
  const ledger = new ExtraSettingsLedger(); let calls = 0; let active = true; let resolve!: (value: unknown) => void
  await assert.rejects(ledger.save(null, { autoArchive: true }, async () => { calls++; return defaults() }, () => false))
  assert.equal(calls, 0)
  const pending = ledger.save(null, { autoArchive: true }, async () => { calls++; return new Promise(done => { resolve = done }) }, () => active)
  await assert.rejects(ledger.save(null, { autoArchive: false }, async () => { calls++; return defaults() }, () => active))
  active = false; resolve(defaults(true))
  await assert.rejects(pending, { code: 'bot/outcome-unknown' })
  assert.equal(calls, 1); assert.equal(ledger.pending, false); assert.ok(ledger.unknown.has(extraSettingsKey(null)))
})
test('原Enter选择逻辑在运行中遵循设置，Ctrl+Enter反向，关闭Enter发送仍保留换行', async () => {
  const env = fixture(await readProviderSource(root, 'enter-key.js'))
  const { submitModeForKey } = env.load('{ submitModeForKey }')
  for (const runningEnter of ['queue', 'steer']) {
    assert.equal(submitModeForKey({ running: true, enterToSend: true, runningEnter, plainEnter: true }), runningEnter)
    assert.equal(submitModeForKey({ running: true, enterToSend: true, runningEnter, modEnter: true }), runningEnter === 'queue' ? 'steer' : 'queue')
    assert.equal(submitModeForKey({ running: true, enterToSend: false, runningEnter, plainEnter: true }), null)
    assert.equal(submitModeForKey({ running: false, enterToSend: true, runningEnter, plainEnter: true }), 'queue')
  }
})
test('远程设置导航更新后旧写函数不能再发送，读取允许同组导航但断线停止', async () => {
  let context: any = { epoch: 1, mode: 'phone', cached: false, roster: { extras: {} } }; let calls = 0
  const raw = await readFile(new URL('../src/remote/remote-settings.js', import.meta.url), 'utf8')
  const env = fixture(raw, { useContext: () => context, useDetailAvailability: () => true, DeckError, settingsPageAvailable, settingsPageReadable,
    document: { visibilityState: 'visible', body: { hasAttribute: () => false } }, text: (en: string) => en,
    SETTINGS_CSS: '', BOT_SETTINGS_CSS: '', GROUP_SETTINGS_CSS: '', MODEL_CSS: '', PERMISSION_CSS: '', AGENT_CARDS_CSS: '',
    SCHEDULE_CSS: '', APPEARANCE_PAGE_CSS: '', CONNECTORS_PAGE_CSS: '', IM_CSS: '', SECRET_CSS: '' })
  const RemoteSettings = env.load('RemoteSettings')
  const props = { page: 'general', actions: { setPrefs: async () => { calls++ }, schedules: async () => { calls++; return {} } } }
  let tree = env.render(RemoteSettings, props); tree.props.ref.current = { isConnected: true }
  const first = nodes(tree).find(node => node.type === 'SettingsDialog')!.props.actions
  props.page = 'bots'; tree = env.render(RemoteSettings, props)
  await assert.rejects(first.setPrefs({}), { code: 'RPC_ABORTED' })
  await first.schedules(); assert.equal(calls, 1)
  context = { ...context, cached: true }; env.render(RemoteSettings, props)
  await assert.rejects(first.schedules(), { code: 'RPC_ABORTED' }); assert.equal(calls, 1)
})
