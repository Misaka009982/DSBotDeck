// SPDX-License-Identifier: Apache-2.0
// 远程端只说明宿主专属能力及当前设备授权；不请求或修改其他设备的授权。
import { createElement as h } from 'react'
import { toTraditional } from '@dsbot/client/locales/zh-tw.js'
import { language, t } from './provider-locale.js'
export const settingsText = (en, zh) => language() === 'zh' ? zh : language() === 'zh-TW' ? toTraditional(zh) : t(en)
export function AppearanceNote() {
  return h('p', { className: 'bt-set-hint', role: 'status' }, settingsText('These are the server appearance settings. Deck theme and language are managed in Deck settings.', '这里管理服务器外观。Deck 自身的主题和语言请在左下角 Deck 设置中调整。'))
}
export function LimitedSettingsPage() {
  return h('p', { className: 'bt-set-hint', role: 'status' }, settingsText('This setting requires a phone pairing. Browser pairing does not allow access.', '此项需要手机权限配对；当前浏览器配对不能访问。'))
}
function ComputerSetting({ title }) {
  return h('section', { className: 'bt-set-section' }, h('h3', null, t(title)),
    h('div', { className: 'bt-set-card' }, h('p', { className: 'bt-set-row bt-set-hint', role: 'status' },
      settingsText('Manage this setting in DS Bot on the server computer.', '请在服务器电脑的 DS-Bot 设置中管理此项。'))))
}
export const ApiPage = () => h(ComputerSetting, { title: 'API' })
export const PluginsPage = () => h(ComputerSetting, { title: 'Plugins' })
export const PrivacyPage = () => h(ComputerSetting, { title: 'Privacy' })
export const ShortcutsPage = () => h(ComputerSetting, { title: 'Shortcuts' })
export const BrowserPage = () => h(ComputerSetting, { title: 'Browser' })
export const ComputerPage = () => h(ComputerSetting, { title: 'Computer use' })
export const EngineSettingsPage = ({ id }) => h(ComputerSetting, { title: id === 'account' ? 'Account' : 'Web search' })
export function PhonePage({ roster }) {
  const extras = roster.extras
  const entries = extras?.schema === 1 ? [
    [settingsText('Full messages', '完整消息'), extras.fullMessages === true],
    [settingsText('Learning proposal approval', '学习提案审批'), extras.learningApproval?.allowed === true],
    [settingsText('Read workspace files', '读取工作区文件'), extras.workspace?.read === true],
    [settingsText('Save workspace files', '保存工作区文件'), extras.workspace?.write === true],
    [settingsText('Read terminal output', '读取终端输出'), extras.terminals?.read === true],
    [settingsText('Terminal input', '终端输入'), extras.terminals?.write === true],
  ] : []
  return h('section', { className: 'bt-set-section' }, h('h3', null, settingsText('This device', '当前设备')),
    h('div', { className: 'bt-set-card' }, entries.map(([label, enabled]) => h('div', { key: label, className: 'bt-set-row' },
      h('span', { className: 'bt-set-copy' }, label), h('span', { className: 'bt-set-hint' }, t(enabled ? 'On' : 'Off'))))),
    h('p', { className: 'bt-set-hint', role: 'status' }, settingsText('Pair devices and change their permissions in DS Bot on the server computer.', '配对设备及修改授权需在服务器电脑的 DS-Bot 设置中完成。')))
}
