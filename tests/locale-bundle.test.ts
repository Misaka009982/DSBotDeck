// SPDX-License-Identifier: Apache-2.0
// 仅由CI执行真实Vite内存打包；覆盖别名与上游页面相对导入之间的词典实例身份。
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { build, normalizePath } from 'vite'
import { uiResolver } from '../scripts/ui-resolver.mjs'
import { PROVIDER_UI_PREFIX } from '../scripts/provider-ui.mjs'

const client = fileURLToPath(new URL('../', import.meta.url))
const upstream = path.resolve(client, '../DS-Bot')
test('Windows构建中Deck与服务器设置、Bot设置、后台按钮共用同一语言实例', async t => {
  const entry = normalizePath(path.join(client, 'src/renderer/locale-bundle-probe.js'))
  const modules = new Map<string, string>()
  const names = ['settings', 'bot-settings', 'activity-row']
  for (const name of names) {
    const file = path.join(upstream, `ds-bot/src/client/${name}.js`)
    const text = await readFile(file, 'utf8')
    const specifier = /^import [^\r\n]+ from ['"]([^'"]*i18n\.js)['"]/m.exec(text)?.[1]
    assert.ok(specifier, `${name}必须沿实际页面的词典导入路径验证`)
    // 替身与实际页面同目录，只去掉无关控件；词典源码与模块解析均使用正式实现。
    modules.set(normalizePath(`${file}.deck-locale-probe.js`), `export * from ${JSON.stringify(specifier)};`)
  }
  modules.set(entry, `
import * as deck from '@dsbot/client/i18n.js';
import { createDeckLocale } from ${JSON.stringify(normalizePath(path.join(client, 'src/renderer/locale-service.js')))};
import { t as providerText, language as providerLanguage } from ${JSON.stringify(normalizePath(path.join(client, 'src/remote/provider-locale.js')))};
import { parseCapacity } from '@dsbot/provider-ui/model-editor.js';
import { searchHits } from '@dsbot/settings-ui/settings-palette.js';
import { langFromPath } from '@dsbot/tool-ui/builtin-tool-views.js';
import { TOOL_CSS } from '@dsbot/tool-ui/tool-styles.js';
export const toolLanguage = langFromPath('src/main.ts');
export const toolDiffStyle = TOOL_CSS.includes('.dsb-diff-gap');
import { settingsText } from ${JSON.stringify(normalizePath(path.join(client, 'src/remote/settings-boundary.js')))};
export const settingsSearch = () => searchHits('Enter while running', { roster: { bots: [], rooms: [], models: [] }, dsh: { deckEnterMode: true } }).map(row => row.title);
export const settingsLabel = () => settingsText('Archive inactive sessions by default', '默认归档非活跃会话');
${[...modules.keys()].map((id, index) => `import * as page${index} from ${JSON.stringify(id)};`).join('\n')}
export const shared = [page0, page1, page2].every(page => page.t === deck.t && page.language === deck.language) && providerLanguage === deck.language;
export const capacity = parseCapacity('1M');
export function labels(tag) {
  const dispose = deck.installLocale(createDeckLocale(tag));
  try { return { deck: deck.language(), settings: page0.language(), bot: page1.language(), activity: page2.language(),
    connection: page0.t('Connection'), profile: page1.t('Profile'), background: page2.t('Move to background'),
    provider: providerLanguage(), providerModel: providerText('Context window'), providerRetry: providerText('Max retries'),
    general: settingsSearch(), defaults: settingsLabel() }; }
  finally { dispose(); }
}
`)
  let ids: string[] = []; let providerDictionary = false
  const result = await build({
    configFile: false, root: client,
    // Vite库模式保留NODE_ENV；此浏览器夹具须与正式页面一样选择React生产分支。
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [uiResolver(client, upstream), {
      name: 'deck-locale-probe',
      resolveId(id) { return modules.has(normalizePath(id)) ? normalizePath(id) : null },
      load(id) { return modules.get(normalizePath(id)) ?? null },
      generateBundle() { ids = [...this.getModuleIds()].filter(id => /[\\/]i18n\.js$/.test(id)); providerDictionary = [...this.getModuleIds()].includes(PROVIDER_UI_PREFIX + 'locales/zh.js') },
    }],
    build: { write: false, minify: false, lib: { entry, name: 'DeckLocaleProbe', formats: ['iife'] } },
  })
  const outputs = Array.isArray(result) ? result : [result]
  assert.equal(outputs.length, 1)
  const output = outputs[0]
  assert.ok(output && 'output' in output)
  const entryChunk = output.output.find(item => item.type === 'chunk' && item.isEntry)
  assert.ok(entryChunk?.type === 'chunk')
  const device = { language: 'en-US' }
  // 设置搜索带入共享Markdown依赖，模块初始化需要DOM；只在此VM复用上游测试宿主。
  const domSource = await readFile(path.join(upstream, 'app/test/mini-dom.mjs'), 'utf8')
  const install = 'export function installMiniDom()'
  assert.equal(domSource.split(install).length, 2, '固定上游DOM夹具入口必须唯一')
  const setup = `${domSource.replace(install, 'function installMiniDom()')}\n;installMiniDom(); window.navigator = navigator;`
  const bundle = runInNewContext(`${setup}\n${entryChunk.code}\n;DeckLocaleProbe`, { navigator: device, setTimeout, clearTimeout })
  t.diagnostic(JSON.stringify({ ids, chinese: bundle.labels('zh') }))
  assert.equal(bundle.shared, true, `词典被解析为不同模块：${JSON.stringify(ids)}`)
  assert.equal(ids.length, 1, '一个页面只能安装一份上游词典模块')
  assert.equal(providerDictionary, true)
  assert.equal(bundle.capacity, 1000000)
  assert.equal(bundle.toolLanguage, 'typescript'); assert.equal(bundle.toolDiffStyle, true)
  assert.equal(bundle.labels('zh').providerModel, '上下文窗口')
  assert.equal(bundle.labels('zh').providerRetry, '最多重试次数')
  assert.equal(bundle.labels('zh').defaults, '默认归档非活跃会话')
  assert.ok(bundle.labels('zh').general.includes('运行中按 Enter'))
  assert.ok(bundle.labels('en').general.includes('Enter while running'))
  assert.equal(bundle.labels('en').providerModel, 'Context window')
  for (const [tag, expected, connection, profile, background] of [
    ['zh', 'zh', '连接方式', '资料', '转到后台'],
    ['en', 'en', 'Connection', 'Profile', 'Move to background'],
    ['zh-TW', 'zh-TW', '連接方式', '資料', '轉到後台'],
    ['zh', 'zh', '连接方式', '资料', '转到后台'],
  ]) {
    const labels = bundle.labels(tag)
    assert.equal(labels.deck, expected); assert.equal(labels.settings, expected)
    assert.equal(labels.bot, expected); assert.equal(labels.activity, expected); assert.equal(labels.provider, expected)
    assert.equal(labels.connection, connection); assert.equal(labels.profile, profile); assert.equal(labels.background, background)
  }
  device.language = 'en-GB'; assert.equal(bundle.labels().settings, 'en')
  device.language = 'zh-CN'; assert.equal(bundle.labels().settings, 'zh')
})
