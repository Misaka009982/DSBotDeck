// SPDX-License-Identifier: Apache-2.0
// 远程设置固定到上游正式版；读取Git对象，不复制整页源码、不修改相邻工作树。
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { paintProviderComponents, paintSettingsComponents, paintToolComponents, SETTINGS_UI_FILES, TOOL_UI_FILES } from './paint-components.mjs'
export { SETTINGS_UI_FILES, TOOL_UI_FILES }
export const PROVIDER_UI_COMMIT = 'eafb1caa20a3861c831c54733ba784d9d2138def'
export const PROVIDER_UI_VERSION = '0.4.5'
export const PROVIDER_UI_PREFIX = '\0dsbotdeck-provider-ui/'
export const PROVIDER_UI_FILES = Object.freeze([
  'providers-page.js', 'model-editor.js', 'retry-editor.js', 'icons.js', 'provider-logos.js', 'provider-logo-data.js',
  'locales/zh.js', 'locales/ja.js', 'locales/ko.js', 'locales/es.js', 'locales/fr.js', 'locales/de.js',
])
const allowed = new Set([...PROVIDER_UI_FILES, ...SETTINGS_UI_FILES, ...TOOL_UI_FILES])
const settings = new Set(SETTINGS_UI_FILES)
const tools = new Set(TOOL_UI_FILES)
const sharedSettings = new Set(['appearance.js', 'model-menu.js', 'schedules.js'])
const execute = promisify(execFile)
const cache = new Map()
const sourcePath = name => name === 'app/ui/src/tool-styles.js' ? 'app/ui/src/app.css' : name.startsWith('app/ui/src/') ? name : `ds-bot/src/client/${name}`
export function providerUiRoot(clientRoot, sourceRoot) {
  return process.env.DSBOT_PROVIDER_SOURCE ? path.resolve(clientRoot, process.env.DSBOT_PROVIDER_SOURCE) : sourceRoot
}
export async function readProviderSource(root, name) {
  if (!allowed.has(name) && !['LICENSE', 'NOTICE'].includes(name)) throw new Error(`未登记的上游模型设置文件：${name}`)
  const file = allowed.has(name) ? sourcePath(name) : name
  const key = `${path.resolve(root)}\0${file}`
  if (!cache.has(key)) cache.set(key, execute('git', ['-C', root, 'show', `${PROVIDER_UI_COMMIT}:${file}`], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }).then(result => result.stdout).catch(() => {
    cache.delete(key)
    throw new Error(`缺少固定v${PROVIDER_UI_VERSION}模型设置源码：${file}。请设置DSBOT_PROVIDER_SOURCE指向含该提交的只读DS-Bot检出。`)
  }))
  return cache.get(key)
}
export function resolveProviderSource(specifier, importer, clientRoot, sourceRoot) {
  let name
  if (specifier.startsWith('@dsbot/provider-ui/')) name = specifier.slice('@dsbot/provider-ui/'.length)
  else if (specifier.startsWith('@dsbot/settings-ui/')) name = specifier.slice('@dsbot/settings-ui/'.length)
  else if (specifier.startsWith('@dsbot/tool-ui/')) name = `app/ui/src/${specifier.slice('@dsbot/tool-ui/'.length)}`
  else if (importer?.startsWith(PROVIDER_UI_PREFIX) && specifier.startsWith('.')) {
    const importedName = importer.slice(PROVIDER_UI_PREFIX.length)
    name = path.posix.normalize(path.posix.join(path.posix.dirname(importedName), specifier))
    if (importedName.startsWith('app/ui/src/')) {
      if (name.startsWith('ds-bot/src/client/')) name = name.slice('ds-bot/src/client/'.length)
      else if (!tools.has(name) && name !== 'app/ui/src/code-highlight.js') throw new Error(`未登记的上游工具组件引用：${name}`)
    }
    if (name === 'i18n.js') return path.join(clientRoot, 'src/remote/provider-locale.js')
    if (name === 'dsh-primitives.js') return path.join(sourceRoot, 'app/ui/src/primitives.js')
    if (name === 'api.js') return path.join(sourceRoot, 'ds-bot/src/client/api.js')
    if (name === 'styles.js') return path.join(sourceRoot, 'ds-bot/src/client/styles.js')
    if (tools.has(name)) return PROVIDER_UI_PREFIX + name
    if (name === 'app/ui/src/code-highlight.js') return path.join(sourceRoot, name)
    // 共享类型与纯数据保持主UI来源；只允许这一层已登记的共享目录。
    if (name.startsWith('../shared/') && /^\.\.\/shared\/[\w-]+\.js$/.test(name)) return path.join(sourceRoot, 'ds-bot/src/shared', name.slice('../shared/'.length))
    if (!allowed.has(name)) {
      // 共享控件、动画和语言状态继续解析到主UI，避免第二份全局状态。
      if (!name.endsWith('.js') || name.startsWith('../') || name.includes('\\')) throw new Error('模型组件引用越过允许目录。')
      return path.join(sourceRoot, 'ds-bot/src/client', name)
    }
  }
  if (specifier.startsWith('@dsbot/client/') && sharedSettings.has(specifier.slice('@dsbot/client/'.length))) return PROVIDER_UI_PREFIX + specifier.slice('@dsbot/client/'.length)
  if (name === undefined && specifier.startsWith('.') && importer && !importer.startsWith('\0')) {
    const resolved = path.resolve(path.dirname(importer), specifier)
    for (const shared of sharedSettings) {
      if (resolved === path.join(sourceRoot, 'ds-bot/src/client', shared)) return PROVIDER_UI_PREFIX + shared
    }
  }
  if (name === undefined) return null
  // 主UI的同一高亮器不持有新版全局正文缓存，关闭工具详情不额外留存远程内容。
  if (name === 'app/ui/src/code-highlight.js') return path.join(sourceRoot, name)
  if (!allowed.has(name)) throw new Error(`未登记的上游模型组件：${name}`)
  return PROVIDER_UI_PREFIX + name
}
export async function loadProviderSource(id, clientRoot, sourceRoot) {
  if (!id.startsWith(PROVIDER_UI_PREFIX)) return null
  const name = id.slice(PROVIDER_UI_PREFIX.length)
  const raw = await readProviderSource(providerUiRoot(clientRoot, sourceRoot), name)
  return tools.has(name) ? paintToolComponents(raw, name) : settings.has(name) ? paintSettingsComponents(raw, name) : paintProviderComponents(raw, name)
}
export async function providerSourceReceipt(root, ids) {
  const names = [...new Set(ids.filter(id => id.startsWith(PROVIDER_UI_PREFIX)).map(id => id.slice(PROVIDER_UI_PREFIX.length)))].sort()
  const files = await Promise.all(names.map(async name => ({ path: sourcePath(name), sha256: createHash('sha256').update(await readProviderSource(root, name)).digest('hex') })))
  return { purpose: 'remote-settings', version: PROVIDER_UI_VERSION, commit: PROVIDER_UI_COMMIT,
    sourceDigest: createHash('sha256').update(JSON.stringify(files)).digest('hex'), files }
}
