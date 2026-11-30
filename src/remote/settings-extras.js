// SPDX-License-Identifier: Apache-2.0
// 增补设置使用原Row/Card控件，固定schema协议；不提供Bot独立消息方式。
import { createElement as h, useContext, useRef, useState, useSyncExternalStore } from 'react'
import { call } from '@dsbot/client/api.js'
import { ExtraSettingsLedger, extraDefaults, extraSettingsKey } from '../shared/remote-settings-model.ts'
import { ResourceContext } from './resource-read.js'
import { settingsText as text } from './settings-boundary.js'
import { hostText, t } from './provider-locale.js'
const ledger = new ExtraSettingsLedger()
function useExtraSettings(botId, source, actions) {
  useSyncExternalStore(ledger.subscribe, () => ledger.revision)
  const context = useContext(ResourceContext); const latest = useRef(null); const node = useRef(null)
  const [confirmed, setConfirmed] = useState(null); const [error, setError] = useState(''); const [reading, setReading] = useState(false)
  const sourceKey = JSON.stringify(botId === null ? extraDefaults(source) : source?.autoArchive); const identity = JSON.stringify([context.epoch, context.mode, botId])
  latest.current = { identity, context }
  const active = () => latest.current.identity === identity && !latest.current.context.cached && !latest.current.context.roster?.readOnly
    && document.visibilityState === 'visible' && !document.body.hasAttribute('data-deck-cached') && node.current?.isConnected && !node.current.closest('[data-leaving]')
  const busy = reading || ledger.pending; const unknown = ledger.unknown.size > 0
  const disabled = Boolean(context.cached || context.roster?.readOnly || busy || unknown)
  const save = async patch => {
    if (disabled) return
    setError('')
    try {
      const value = await ledger.save(botId, patch, call, active)
      if (active()) setConfirmed({ identity, sourceKey, value })
      // 已确认写入不因随后目录刷新失败改判结果。
      void Promise.resolve().then(() => actions.deckRefreshSettings?.()).catch(() => {})
    } catch (failure) { if (node.current?.isConnected) setError(hostText(failure?.message ?? String(failure))) }
  }
  const reload = async () => {
    if (busy || !active()) return
    setReading(true); setError('')
    try {
      const [kind, id] = JSON.parse([...ledger.unknown][0] ?? extraSettingsKey(botId))
      const originalId = kind === 'bot' ? id : null
      const value = await ledger.reconcile(originalId, call, active)
      if (originalId === botId) setConfirmed({ identity, sourceKey, value })
      if (value.deleted === true) setError(text('The original Bot no longer exists. The pending change has been checked.', '原 Bot 已不存在，本次待确认修改已核对。'))
    } catch (failure) { if (node.current?.isConnected) setError(hostText(failure?.message ?? String(failure))) }
    finally { setReading(false) }
  }
  return { node, disabled, save, value: confirmed?.identity === identity && confirmed.sourceKey === sourceKey ? confirmed.value : source,
    note: h('div', { className: 'deck-settings-result' }, error ? h('p', { className: 'bt-error', role: 'alert' }, error) : null,
      unknown ? h('p', { className: 'bt-set-hint', role: 'status' }, text('The previous change needs checking. It will not be sent again automatically.', '上次修改结果待核对，不会自动重发。'),
        h('button', { type: 'button', className: 'bt-soft bt-soft-sm', disabled: busy || context.cached, onClick: reload }, text('Reload and check', '重新读取并核对'))) : null) }
}
export function DefaultExtras({ roster, actions, Row, Switch }) {
  const view = useExtraSettings(null, roster.extras, actions)
  const defaults = extraDefaults(view.value)
  if (!defaults) return null
  return h('div', { ref: view.node, className: 'deck-settings-extras' },
    h(Row, { label: text('Default message delivery', '默认消息发送方式'), hint: text('Applies to all Bots. Use DSH default follows the composer and Enter while running.', '统一用于所有 Bot。“使用 DSH 默认值”遵循输入框和运行中 Enter 的选择。') },
      h('select', { className: 'bt-input', value: defaults.messageMode, disabled: view.disabled, 'aria-label': text('Default message delivery', '默认消息发送方式'), onChange: event => view.save({ messageMode: event.target.value }) },
        [['inherit', text('Use DSH default', '使用 DSH 默认值')], ['queue', text('Queue — wait for the turn', '排队 — 等待下一轮')], ['steer', text('Steer — join the current turn', '引导 — 加入当前轮')]].map(([id, label]) => h('option', { key: id, value: id }, label)))),
    h(Row, { label: text('Archive inactive sessions by default', '默认归档非活跃会话'), hint: text('Keeps the 24-hour limit and active-work protections.', '保留 24 小时限制及运行中任务保护。') },
      h(Switch, { on: defaults.autoArchive, disabled: view.disabled, label: text('Archive inactive sessions by default', '默认归档非活跃会话'), onChange: autoArchive => view.save({ autoArchive }) })), view.note)
}
export function BotExtras({ bot, roster, actions, Card, Row }) {
  const view = useExtraSettings(bot.id, bot.extras, actions)
  if (roster.extras?.schema !== 1) return null
  const value = view.value?.autoArchive
  return h('div', { ref: view.node }, h(Card, { title: text('Extra settings', '增补设置') },
    h(Row, { label: text('Archive inactive sessions', '归档非活跃会话'), hint: text('Keeps history and skips running work, queues and approvals.', '保留历史，跳过运行中任务、消息队列和待审批。'), stack: true },
      h('select', { className: 'bt-input', disabled: view.disabled, value: typeof value === 'boolean' ? value ? 'on' : 'off' : 'inherit', 'aria-label': text('Archive inactive sessions', '归档非活跃会话'),
        onChange: event => view.save({ autoArchive: event.target.value === 'inherit' ? null : event.target.value === 'on' }) },
      h('option', { value: 'inherit' }, text('Follow basic settings', '跟随基础设置'), ' · ', t(roster.extras.defaults?.autoArchive ? 'On' : 'Off')),
      h('option', { value: 'on' }, t('On')), h('option', { value: 'off' }, t('Off')))), view.note))
}
