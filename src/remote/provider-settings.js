// SPDX-License-Identifier: Apache-2.0
// 原版v0.4.3负责服务商/模型/重试策略呈现，Deck只适配远程连接及版本边界。
import { createElement as h, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { call } from '@dsbot/client/api.js'
import { ProvidersPage as LegacyProvidersPage } from '@dsbot/client/providers-page.js'
import { toTraditional } from '@dsbot/client/locales/zh-tw.js'
import { ProvidersPage, ProviderPage, PROVIDERS_CSS, clearProviderDrafts } from '@dsbot/provider-ui/providers-page.js'
import { ProviderSession, ProviderWriteLedger, providersSupportEditor } from '../shared/provider-settings.ts'
import { errorCode } from '../shared/validation.ts'
import { ModelSettings as LegacyModelSettings } from './model-settings.js'
import { ResourceContext } from './resource-read.js'
import { useDetailAvailability } from './tool-detail.js'
import { hostText, language, t } from './provider-locale.js'
const ledger = new ProviderWriteLedger()
const tr = (en, zh) => language() === 'zh' ? zh : language() === 'zh-TW' ? toTraditional(zh) : t(en)
export function ProviderSettingsList(props) { return h(ProviderSettings, { ...props, route: '' }) }
export function ProviderSettings({ actions, roster, Section, route = '', leaving = false }) {
  const context = useContext(ResourceContext); const shown = useDetailAvailability()
  const available = shown && !leaving && context.active !== false && !context.cached
  const identity = JSON.stringify([context.epoch, context.mode, available, Boolean(context.roster?.readOnly)])
  const [lease, setLease] = useState(() => ({ identity, revision: 0 }))
  const [invalidated, setInvalidated] = useState(false)
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [, update] = useState(0)
  const node = useRef(null); const latest = useRef(null); const reconcile = useRef(false)
  latest.current = { identity, available, writable: available && context.mode === 'phone' && !context.roster?.readOnly }
  const session = useMemo(() => new ProviderSession({ call, ledger,
    active: () => latest.current.identity === lease.identity && latest.current.available && document.visibilityState === 'visible'
      && !document.body.hasAttribute('data-deck-cached') && node.current?.isConnected && !node.current.closest('[data-leaving]'),
    writable: () => latest.current.writable,
  }), [lease])
  useLayoutEffect(() => ledger.subscribe(() => update(value => value + 1)), [])
  const stale = invalidated || identity !== lease.identity
  useLayoutEffect(() => {
    if (identity !== lease.identity) { session.dispose(); clearProviderDrafts(); setInvalidated(true) }
  }, [identity, session])
  useLayoutEffect(() => {
    let live = true
    setError(''); setState(null)
    if (available) {
      void (async () => {
        const view = reconcile.current ? await session.reconcile() : await session.catalog()
        if (live) { reconcile.current = false; setState({ session, view }) }
      })().catch(failure => { if (live && latest.current.available) setError(hostText(failure?.message ?? String(failure))) })
    }
    return () => { live = false; session.dispose() }
  }, [session])
  const view = state?.session === session ? state.view : null
  const modern = view && providersSupportEditor(view)
  const selected = route.startsWith('advanced:') ? `provider:${route.slice(9)}` : route === 'advanced' ? '' : route
  const providerId = selected.startsWith('provider:') ? selected.slice(9) : ''
  const guard = promise => promise.catch(failure => {
    if (['bot/refused', 'HTTP_401', 'HTTP_403'].includes(errorCode(failure))) {
      clearProviderDrafts(); session.dispose(); setInvalidated(true)
      setError(hostText(failure?.message ?? String(failure)))
    }
    throw failure
  })
  const bridge = useMemo(() => ({ ...actions,
    providers: () => Promise.resolve(latest.current.writable ? view : { ...view, addable: [], protocols: [] }),
    providerDetail: (id, options) => guard(session.detail(id, options)),
    saveProvider: body => guard(session.save(body)),
    addProvider: body => guard(session.add(body)),
    removeProvider: id => guard(session.remove(id)),
    providerModels: body => guard(session.discover(body)),
    providerWritable: () => latest.current.writable && !stale && ledger.blocked.size === 0 && ledger.pending === null,
    refreshModels: () => Promise.resolve().then(() => actions.refreshModels?.()).catch(() => {}),
  }), [actions, session, view, stale])
  const reload = () => {
    if (!available || ledger.pending) return
    reconcile.current = ledger.blocked.size > 0
    clearProviderDrafts(); setInvalidated(false)
    setLease(value => ({ identity, revision: value.revision + 1 }))
  }
  const locked = ledger.blocked.size > 0
  let reason = ''
  if (!available) reason = tr('Reconnect to read provider settings.', '恢复连接后可重新读取服务商设置。')
  else if (stale) reason = tr('The settings page changed. Reload before editing.', '连接或页面已变化，请重新读取后再编辑。')
  else if (locked) reason = tr('The previous change needs checking. Reload and review the server values before saving again.', '上次修改结果需要核对。请重新读取并查看服务器现值后再保存；没有自动重发。')
  else if (context.mode !== 'phone') reason = tr('A phone pairing is required for provider details and changes. This browser pairing can view the model list.', '服务商详情与修改需要手机权限配对；当前浏览器权限可查看模型列表。')
  else if (context.roster?.readOnly) reason = t('This window is read-only')
  else if (view?.available && !modern) reason = tr('This server provides the basic model API. Upgrade DS Bot to v0.4.3 to edit the full provider configuration.', '当前服务器只提供基础模型接口；升级到 DS-Bot v0.4.3 后可使用完整服务商配置。')
  let body = null
  if (view && !stale && available) {
    if (modern && (selected === '' || context.mode === 'phone')) {
      body = selected === '' ? h(ProvidersPage, { actions: bridge, roster, Section }) : h(ProviderPage, { key: selected, route: selected, actions: bridge, roster })
    } else if (!locked && !ledger.pending) {
      body = providerId || route === 'advanced'
        ? h(LegacyModelSettings, { actions, initialProvider: providerId, leaving })
        : h(LegacyProvidersPage, { actions, roster, Section, run: promise => Promise.resolve(promise).then(() => true).catch(failure => { setError(hostText(failure?.message ?? String(failure))); return false }), advanced: () => actions.openSettings('models', 'advanced') })
    }
  }
  return h('section', { ref: node, className: 'deck-provider-settings', 'aria-label': t('Providers') },
    h('style', null, PROVIDERS_CSS),
    h('div', { className: 'deck-provider-toolbar' },
      h('button', { type: 'button', className: 'bt-soft bt-soft-sm', disabled: !available || ledger.pending !== null, onClick: reload },
        tr('Reload and discard edits', '重新读取并丢弃未保存编辑'))),
    reason ? h('p', { className: 'bt-set-hint', role: 'status' }, reason) : null,
    error ? h('p', { className: 'bt-error', role: 'alert' }, error) : null,
    !view && available && !stale && !error ? h('p', { className: 'bt-set-hint', role: 'status' }, t('Loading…')) : null,
    body)
}
