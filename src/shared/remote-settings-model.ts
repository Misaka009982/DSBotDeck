// SPDX-License-Identifier: Apache-2.0
// 设置导航只展示远程可用页面；固定写入口不包含逐设备授权或宿主引擎设置。
import { DeckError, errorCode, record, validEntityId } from './validation.ts'
export const EXTRA_SETTING_WRITES = new Set(['extra-defaults-set', 'extra-bot-set'])
const phonePages = new Set(['local-agents', 'connectors', 'im', 'deepseek-services', 'capabilities', 'secrets'])
export const settingsPageAvailable = (page: string): boolean => !['computer', 'browser'].includes(page)
export const settingsPageReadable = (page: string, mode: string): boolean => mode === 'phone' || !phonePages.has(page)
export function extraDefaults(value: unknown): { messageMode: 'inherit' | 'queue' | 'steer'; autoArchive: boolean } | null {
  const root = record(value); const defaults = record(root?.defaults)
  if (root?.schema !== 1 || defaults?.schema !== 1 || !['inherit', 'queue', 'steer'].includes(String(defaults.messageMode)) || typeof defaults.autoArchive !== 'boolean') return null
  return { messageMode: defaults.messageMode as 'inherit' | 'queue' | 'steer', autoArchive: defaults.autoArchive }
}
export const extraSettingsKey = (botId: string | null): string => JSON.stringify(botId === null ? ['defaults'] : ['bot', botId])
export function extraSettingsPatch(botId: string | null, value: unknown): Record<string, unknown> {
  if (botId !== null && !validEntityId(botId)) throw new DeckError('bot/invalid', '原 Bot 编号无效。')
  const patch = record(value)
  if (!patch || Object.keys(patch).length !== 1) throw new DeckError('bot/invalid', '请选择一项设置。')
  const [key] = Object.keys(patch)
  if (key === 'autoArchive' && (typeof patch[key] === 'boolean' || botId !== null && patch[key] === null)) return { ...(botId === null ? {} : { id: botId }), autoArchive: patch[key] }
  if (botId === null && key === 'messageMode' && ['inherit', 'queue', 'steer'].includes(String(patch[key]))) return { messageMode: patch[key] }
  throw new DeckError('bot/invalid', 'Bot 单独消息方式不可修改，请使用通用基础设置。')
}
type Call = (endpoint: string, payload: unknown) => Promise<unknown>
export class ExtraSettingsLedger {
  pending = false
  readonly unknown = new Set<string>()
  private listeners = new Set<() => void>()
  revision = 0
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private changed(): void { this.revision++; for (const listener of this.listeners) listener() }
  async save(botId: string | null, value: unknown, call: Call, active: () => boolean): Promise<Record<string, unknown>> {
    const key = extraSettingsKey(botId); const patch = extraSettingsPatch(botId, value)
    if (this.pending || this.unknown.size > 0) throw new DeckError('bot/refused', '上次设置修改尚待核对。')
    if (!active()) throw new DeckError('bot/read-only', '原设置页已关闭、隐藏或断线。')
    this.pending = true; this.changed()
    try {
      const result = record(await call(botId === null ? 'extra-defaults-set' : 'extra-bot-set', patch))
      if (!active()) throw new DeckError('bot/outcome-unknown', '设置修改结果待核对，未自动重发。')
      const confirmed: Record<string, unknown> | null = botId === null ? extraDefaults(result) : result
      const field = Object.keys(patch).find(name => name !== 'id')!
      if (!confirmed || confirmed[field] !== patch[field]) throw new DeckError('bot/incompatible', '设置回执无效，请重新读取核对。')
      return result!
    } catch (error) {
      if (!['bot/invalid', 'bot/not-found', 'bot/refused', 'bot/read-only', 'bot/stale', 'HTTP_401', 'HTTP_403'].includes(errorCode(error))) this.unknown.add(key)
      throw error
    } finally { this.pending = false; this.changed() }
  }
  async reconcile(botId: string | null, call: Call, active: () => boolean): Promise<Record<string, unknown>> {
    if (this.pending || !active()) throw new DeckError('bot/read-only', '当前无法核对设置。')
    this.pending = true; this.changed()
    try {
      const result = record(await call(botId === null ? 'extra-status' : 'state', botId === null ? {} : { since: -1 }))
      if (!active()) throw new DeckError('RPC_ABORTED', '原设置页已变化。')
      let value = result
      if (botId !== null) {
        if (result?.unchanged === true || !Number.isSafeInteger(result?.revision) || !Array.isArray(result?.bots)) throw new DeckError('bot/incompatible', '服务器没有返回完整设置。')
        const bot = result.bots.map(record).find(row => row?.id === botId)
        value = bot ? record(bot.extras) ?? {} : { deleted: true }
        if (value.autoArchive != null && typeof value.autoArchive !== 'boolean') throw new DeckError('bot/incompatible', '服务器归档设置无效。')
      } else if (!extraDefaults(result)) throw new DeckError('bot/incompatible', '服务器没有返回默认设置。')
      this.unknown.delete(extraSettingsKey(botId))
      return value!
    } finally { this.pending = false; this.changed() }
  }
}
