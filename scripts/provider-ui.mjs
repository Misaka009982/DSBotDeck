// SPDX-License-Identifier: Apache-2.0
// 模型设置单独固定到上游正式版；读取Git对象，不复制整页源码、不修改相邻工作树。
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { promisify } from 'node:util'
import { paintProviderComponents } from './paint-components.mjs'
export const PROVIDER_UI_COMMIT = '5a9dc8d3dc9e2dc22679a97e7028476ace62640c'
export const PROVIDER_UI_VERSION = '0.4.3'
export const PROVIDER_UI_PREFIX = '\0dsbotdeck-provider-ui/'
export const PROVIDER_UI_FILES = Object.freeze([
  'providers-page.js', 'model-editor.js', 'retry-editor.js', 'icons.js',
  'locales/zh.js', 'locales/ja.js', 'locales/ko.js', 'locales/es.js', 'locales/fr.js', 'locales/de.js',
])
const allowed = new Set(PROVIDER_UI_FILES)
const execute = promisify(execFile)
const cache = new Map()
const sourcePath = name => `ds-bot/src/client/${name}`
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
  else if (importer?.startsWith(PROVIDER_UI_PREFIX) && specifier.startsWith('.')) {
    name = path.posix.normalize(path.posix.join(path.posix.dirname(importer.slice(PROVIDER_UI_PREFIX.length)), specifier))
    if (name === 'i18n.js') return path.join(clientRoot, 'src/remote/provider-locale.js')
    if (!allowed.has(name)) {
      // 共享控件、动画和语言状态继续解析到主UI，避免第二份全局状态。
      if (!name.endsWith('.js') || name.startsWith('../') || name.includes('\\')) throw new Error('模型组件引用越过允许目录。')
      return path.join(sourceRoot, 'ds-bot/src/client', name)
    }
  }
  if (name === undefined) return null
  if (!allowed.has(name)) throw new Error(`未登记的上游模型组件：${name}`)
  return PROVIDER_UI_PREFIX + name
}
export async function loadProviderSource(id, clientRoot, sourceRoot) {
  if (!id.startsWith(PROVIDER_UI_PREFIX)) return null
  const name = id.slice(PROVIDER_UI_PREFIX.length)
  const raw = await readProviderSource(providerUiRoot(clientRoot, sourceRoot), name)
  return paintProviderComponents(raw, name)
}
export async function providerSourceReceipt(root, ids) {
  const names = [...new Set(ids.filter(id => id.startsWith(PROVIDER_UI_PREFIX)).map(id => id.slice(PROVIDER_UI_PREFIX.length)))].sort()
  const files = await Promise.all(names.map(async name => ({ path: sourcePath(name), sha256: createHash('sha256').update(await readProviderSource(root, name)).digest('hex') })))
  return { purpose: 'provider-settings', version: PROVIDER_UI_VERSION, commit: PROVIDER_UI_COMMIT,
    sourceDigest: createHash('sha256').update(JSON.stringify(files)).digest('hex'), files }
}
