// SPDX-License-Identifier: Apache-2.0
// 新版服务商页只调用固定远程端点；原版组件负责草稿，本文负责请求生命周期。
import { DeckError, errorCode, record } from './validation.ts'
const invalid = () => new DeckError('bot/incompatible', 'Provider settings are invalid. Read them again.')
const idOf = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\s\u0000-\u001f\u007f]/.test(value)
const revisionOf = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const FIELDS = new Set(['displayName', 'baseURL', 'api', 'models', 'modelOverrides', 'retryPolicy'])
function models(value: unknown, nullable = false): void {
  if (nullable && (value === null || value === undefined)) return
  if (!Array.isArray(value) || value.length > 4096) throw invalid()
  const ids = new Set<string>()
  for (const row of value) {
    const model = record(row)
    if (!model || !idOf(model.id) || ids.has(model.id)) throw invalid()
    ids.add(model.id)
  }
}
export interface ProviderOverview extends Record<string, unknown> {
  available: boolean
  providers: (Record<string, unknown> & { id: string; models: unknown[] })[]
  addable: unknown[]
  protocols: string[]
}
export function providerOverview(value: unknown): ProviderOverview {
  const view = record(value)
  if (view?.available === false) return { available: false, providers: [], addable: [], protocols: [] }
  if (view?.available !== true || !Array.isArray(view.providers) || view.providers.length > 256
    || (view.addable !== undefined && !Array.isArray(view.addable)) || (view.protocols !== undefined && (!Array.isArray(view.protocols) || !view.protocols.every(item => typeof item === 'string')))) throw invalid()
  const ids = new Set<string>()
  for (const row of view.providers) {
    const provider = record(row)
    if (!provider || !idOf(provider.id) || ids.has(provider.id)) throw invalid()
    ids.add(provider.id); models(provider.models)
  }
  return structuredClone({ ...view, addable: view.addable ?? [], protocols: view.protocols ?? [] }) as ProviderOverview
}
export function providersSupportEditor(value: unknown): boolean {
  const view = providerOverview(value)
  // 空目录没有逐项声明；仅采用同连接hello返回的正式版本，不探测写端点。
  return view.available && (view.providers.length > 0 ? view.providers.every(provider => typeof provider.editable === 'boolean') : view.editorAvailable === true)
}
export function providerEditorVersion(value: unknown): boolean {
  const match = typeof value === 'string' ? /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value) : null
  return match !== null && (Number(match[1]) > 0 || Number(match[2]) > 4 || (Number(match[2]) === 4 && Number(match[3]) >= 3))
}
export interface ProviderDetail extends Record<string, unknown> {
  id: string
  revision: number | null
  writable: boolean
  fields: string[]
  models: Record<string, unknown>
}
export function providerDetail(value: unknown, provider: string, custom = false): ProviderDetail {
  const detail = record(value); const list = record(detail?.models)
  if (!detail || detail.id !== (custom ? '' : provider) || (detail.writable === true && !revisionOf(detail.revision)) || typeof detail.writable !== 'boolean'
    || ![null, 'pi-ai', 'deepseek'].includes(detail.family as null | string) || !list
    || !Array.isArray(detail.fields) || !detail.fields.every(field => typeof field === 'string' && FIELDS.has(field))) throw invalid()
  models(list.user, true)
  for (const field of ['inherited', 'installed', 'served']) models(list[field])
  if (list.overrides !== null && list.overrides !== undefined && !record(list.overrides)) throw invalid()
  if (detail.key !== null && !record(detail.key)) throw invalid()
  if (detail.retry !== null && detail.retry !== undefined && !record(detail.retry)) throw invalid()
  return structuredClone({ ...detail, revision: revisionOf(detail.revision) ? detail.revision : null }) as ProviderDetail
}
type Call = (endpoint: string, payload: unknown, signal: AbortSignal) => Promise<unknown>
interface Operation { provider: string; controller: AbortController }
// 每个隔离服务器页面一份；换设置页不解除未知写入锁，也不保留用户输入的密钥。
export class ProviderWriteLedger {
  pending: Operation | null = null
  readonly blocked = new Set<string>()
  private readonly listeners = new Set<() => void>()
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  notify(): void { for (const listener of this.listeners) listener() }
}
export class ProviderSession {
  private readonly call: Call
  private readonly active: () => boolean
  private readonly writable: () => boolean
  private readonly ledger: ProviderWriteLedger
  private readonly requests = new Set<AbortController>()
  private readonly details = new Map<string, ProviderDetail>()
  private disposed = false
  constructor(options: { call: Call; active(): boolean; writable(): boolean; ledger: ProviderWriteLedger }) {
    this.call = options.call; this.active = options.active; this.writable = options.writable
    this.ledger = options.ledger
  }
  private check(write = false): void {
    if (this.disposed || !this.active()) throw new DeckError('RPC_ABORTED', 'The settings page is no longer active.')
    if (write && !this.writable()) throw new DeckError('bot/read-only', 'This window is read-only')
  }
  private async read<T>(endpoint: string, payload: unknown, validate: (value: unknown) => T): Promise<T> {
    this.check()
    const controller = new AbortController(); this.requests.add(controller)
    try {
      const value = await this.call(endpoint, structuredClone(payload), controller.signal)
      this.check()
      if (controller.signal.aborted) throw new DeckError('RPC_ABORTED', 'The settings page is no longer active.')
      return validate(value)
    } finally { this.requests.delete(controller) }
  }
  async catalog(): Promise<ProviderOverview> {
    const view = await this.read('providers', {}, providerOverview)
    if (!view.available || view.providers.length > 0) return view
    const version = await this.read('hello', {}, raw => record(record(raw)?.plugin)?.version)
    return { ...view, editorAvailable: providerEditorVersion(version) }
  }
  async detail(provider: string, options?: { custom?: boolean }): Promise<ProviderDetail> {
    const custom = options?.custom === true
    if (!custom && !idOf(provider)) throw invalid()
    const value = await this.read('provider-detail', { provider, ...(custom ? { custom: true } : {}) }, raw => providerDetail(raw, provider, custom))
    this.details.set(custom ? '' : provider, value)
    return structuredClone(value)
  }
  async discover(body: Record<string, unknown>): Promise<unknown[]> {
    this.check(true)
    if (this.ledger.pending) throw new DeckError('bot/busy', 'A provider change is still being checked.')
    return this.read('provider-models', body, value => { models(value); return value as unknown[] })
  }
  private async write<T>(endpoint: string, provider: string, payload: unknown, validate: (raw: unknown) => T): Promise<T> {
    this.check(true)
    if (this.ledger.pending) throw new DeckError('bot/busy', 'A provider change is still being checked.')
    if (this.ledger.blocked.size > 0) throw new DeckError('bot/stale', 'Read the provider settings and check the previous change first.')
    const operation = { provider, controller: new AbortController() }
    this.ledger.pending = operation; this.requests.add(operation.controller); this.ledger.notify()
    let received = false
    try {
      const raw = await this.call(endpoint, structuredClone(payload), operation.controller.signal)
      received = true; this.check()
      if (operation.controller.signal.aborted) throw new DeckError('RPC_ABORTED', 'The settings page is no longer active.')
      return validate(raw)
    } catch (error) {
      this.ledger.blocked.add(provider)
      if (!received && ['bot/stale', 'bot/refused', 'bot/invalid', 'bot/read-only'].includes(errorCode(error))) throw error
      throw new DeckError('bot/outcome-unknown', 'Save result is unknown. Read the provider settings and check before saving again.')
    } finally {
      this.requests.delete(operation.controller)
      if (this.ledger.pending === operation) this.ledger.pending = null
      this.ledger.notify()
    }
  }
  async save(body: Record<string, unknown>): Promise<ProviderDetail> {
    const id = body.provider
    const base = typeof id === 'string' ? this.details.get(id) : undefined
    const patch = record(body.patch)
    if (!base || !base.writable || base.revision === null || body.revision !== base.revision || !patch || !Object.keys(patch).every(field => base.fields.includes(field))) throw invalid()
    if (body.key !== undefined && body.key !== null && typeof body.key !== 'string') throw invalid()
    const revision = base.revision
    const value = await this.write('provider-save', base.id, { provider: base.id, revision, patch, ...(body.key !== undefined ? { key: body.key } : {}) }, raw => {
      const next = providerDetail(raw, base.id)
      if (next.revision === null || next.revision < revision) throw invalid()
      return next
    })
    this.details.set(base.id, value)
    return structuredClone(value)
  }
  add(body: Record<string, unknown>): Promise<ProviderOverview> {
    if (!idOf(body.provider)) return Promise.reject(invalid())
    const id = body.provider
    const base = this.details.get(body.custom === true ? '' : id)
    if (!base?.writable || base.isNew !== true) return Promise.reject(invalid())
    return this.write('provider-add', id, body, raw => {
      const view = providerOverview(raw)
      if (!view.providers.some(row => row.id === id)) throw invalid()
      return view
    })
  }
  remove(provider: string): Promise<ProviderOverview> {
    const base = this.details.get(provider)
    if (!base?.writable || base.removable !== true) return Promise.reject(invalid())
    return this.write('provider-remove', provider, { provider }, raw => {
      const view = providerOverview(raw)
      if (!view.available || view.providers.some(row => row.id === provider)) throw invalid()
      return view
    })
  }
  async reconcile(): Promise<ProviderOverview> {
    this.check()
    if (this.ledger.pending) throw new DeckError('bot/busy', 'A provider change is still being checked.')
    const blocked = [...this.ledger.blocked]
    const view = await this.catalog()
    if (!view.available) throw invalid()
    for (const provider of blocked) {
      if (view.providers.some(row => row.id === provider)) await this.detail(provider)
    }
    this.check()
    for (const provider of blocked) this.ledger.blocked.delete(provider)
    this.ledger.notify()
    return view
  }
  dispose(): void {
    this.disposed = true
    const pending = this.ledger.pending
    if (pending && this.requests.has(pending.controller)) { this.ledger.blocked.add(pending.provider); this.ledger.notify() }
    for (const controller of this.requests) controller.abort()
    this.requests.clear(); this.details.clear()
  }
}
