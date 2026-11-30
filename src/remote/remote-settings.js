// SPDX-License-Identifier: Apache-2.0
// 原设置页负责导航与表单；Deck仅接远程生命周期、权限提示和已有模型编辑会话。
import { createElement as h, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { call } from '@dsbot/client/api.js'
import { SettingsDialog } from '@dsbot/settings-ui/settings.js'
import { clearProviderDrafts } from '@dsbot/provider-ui/providers-page.js'
import { SETTINGS_CSS } from '@dsbot/settings-ui/styles.js'
import { BOT_SETTINGS_CSS } from '@dsbot/settings-ui/bot-settings.js'
import { GROUP_SETTINGS_CSS } from '@dsbot/settings-ui/group-settings.js'
import { MODEL_CSS } from '@dsbot/settings-ui/model-menu.js'
import { PERMISSION_CSS } from '@dsbot/settings-ui/permission-picker.js'
import { AGENT_CARDS_CSS } from '@dsbot/settings-ui/agent-cards.js'
import { SCHEDULE_CSS } from '@dsbot/settings-ui/schedules.js'
import { APPEARANCE_PAGE_CSS } from '@dsbot/settings-ui/appearance-page.js'
import { CONNECTORS_PAGE_CSS } from '@dsbot/settings-ui/connectors-page.js'
import { IM_CSS } from '@dsbot/settings-ui/im-page.js'
import { SECRET_CSS } from '@dsbot/settings-ui/secret-card.js'
import { settingsPageAvailable, settingsPageReadable } from '../shared/remote-settings-model.ts'
import { DeckError } from '../shared/validation.ts'
import { providerEditorVersion } from '../shared/provider-settings.ts'
import { ResourceContext } from './resource-read.js'
import { useDetailAvailability } from './tool-detail.js'
import { EngineSettingsPage, settingsText as text } from './settings-boundary.js'
import { t } from './provider-locale.js'
import './remote-settings.css'
const css = [SETTINGS_CSS, BOT_SETTINGS_CSS, GROUP_SETTINGS_CSS, MODEL_CSS, PERMISSION_CSS, AGENT_CARDS_CSS,
  SCHEDULE_CSS, APPEARANCE_PAGE_CSS, CONNECTORS_PAGE_CSS, IM_CSS, SECRET_CSS].join('\n')
const readingActions = new Set(['providers', 'providerDetail', 'chatgpt', 'efforts', 'presets', 'folders', 'folderList', 'avatarLibrary',
  'schedules', 'usage', 'runStats', 'deepseekServices', 'diagnostics', 'diagnosticsLog', 'repoStars', 'refreshModels'])
const browserWrites = new Set(['update-bot', 'update-room', 'create-bot', 'create-room', 'set-main', 'team-workspace',
  'schedule-create', 'schedule-pause', 'schedule-delete', 'extra-bot-set', 'extra-defaults-set'])
export function RemoteSettings(props) {
  const context = useContext(ResourceContext); const shown = useDetailAvailability()
  const available = shown && !props.leaving && !context.cached && context.active !== false
  const node = useRef(null); const latest = useRef(null); const [reload, setReload] = useState(0)
  const [server, setServer] = useState(null)
  const connection = JSON.stringify([context.epoch, available])
  useEffect(() => {
    if (!available) return
    const controller = new AbortController()
    void call('hello', {}, controller.signal).then(value => {
      if (!controller.signal.aborted) setServer({ connection, modern: providerEditorVersion(value?.plugin?.version) })
    }).catch(() => {})
    return () => controller.abort()
  }, [connection])
  const modern = server?.connection === connection && server.modern
  const identity = JSON.stringify([context.epoch, context.mode, available, Boolean(context.roster?.readOnly), context.roster?.extras?.remotePermissions, reload])
  const route = JSON.stringify([props.page, props.id])
  useEffect(() => () => clearProviderDrafts(), [identity])
  latest.current = { identity, route, available, readOnly: Boolean(context.roster?.readOnly) }
  const actions = useMemo(() => {
    const check = (reading = false) => {
      if (latest.current.identity !== identity || !reading && latest.current.route !== route || !latest.current.available || document.visibilityState !== 'visible'
        || document.body.hasAttribute('data-deck-cached') || !node.current?.isConnected) throw new DeckError('RPC_ABORTED', '原设置页已关闭、隐藏或断线。')
    }
    const guarded = Object.fromEntries(Object.entries(props.actions).map(([name, value]) => [name,
      typeof value !== 'function' || /^(?:open|close|toggle|notice|report|dismiss|has|surface)/.test(name) ? value
        : (...args) => Promise.resolve().then(() => { check(readingActions.has(name)); return value(...args) }),
    ]))
    return { ...guarded,
      // 原桌面宿主注入的账户/引擎能力不在远程配对接口内。
      setSurface: undefined, scheduleEnable: undefined, speech: undefined,
      folderPick: () => Promise.reject(new DeckError('bot/refused', text('Browse the server folders using the folder list.', '请使用目录列表浏览服务器文件夹。'))),
      deckSettingsPage: settingsPageAvailable,
      deckEnterMode: modern,
      deckPermission: context.mode === 'phone' && context.roster?.extras?.remotePermissions === true,
      deckSettingsRead: page => settingsPageReadable(page, context.mode),
      deckSettingsWrite: endpoint => !latest.current.readOnly && (context.mode === 'phone' || context.mode === 'browser' && browserWrites.has(endpoint)),
      deckSettingsCall: (endpoint, payload = {}) => Promise.resolve().then(() => { check(endpoint === 'local-agents'); return call(endpoint, payload) }),
      deckSettingsReload: () => setReload(value => value + 1),
      deckRefreshSettings: () => guarded.deckRefreshGoals?.(),
      openSettings: (page, id) => props.actions.openSettings(page === 'dsh' ? 'plugins' : page, id),
    }
  }, [identity, route, props.actions, modern])
  const dsh = useMemo(() => ({ ownWindow: false, deckEnterMode: modern, sections: [{ id: 'account', label: 'Account' }, { id: 'web-search', label: 'Web search' }], items: [],
    renderSlot: (slot, _props, options) => slot === 'settings.section' ? h(EngineSettingsPage, { id: options?.only }) : null,
  }), [modern])
  return h('div', { ref: node, className: 'deck-remote-settings' }, h('style', null, css),
    available ? h(SettingsDialog, { ...props, key: identity, actions, dsh })
      : h('div', { className: 'bt-settings-layer' }, h('div', { className: 'bt-scrim', onMouseDown: props.actions.closeSettings }),
        h('div', { className: 'bt-settings deck-settings-paused', role: 'dialog', 'aria-modal': true, 'aria-label': t('Settings') },
          h('p', { className: 'bt-set-hint', role: 'status' }, text('Reconnect to read settings again.', '恢复连接后重新读取设置。')),
          h('button', { type: 'button', className: 'bt-soft', onClick: props.actions.closeSettings }, t('Close')))))
}
