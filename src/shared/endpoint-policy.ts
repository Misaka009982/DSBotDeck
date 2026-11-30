// SPDX-License-Identifier: Apache-2.0
// 复用上游敏感端点分类；标准 Deck 不额外要求设备验证，未知宿主端点仍由服务器最终授权。
// 客户端不提供电脑控制或浏览器接管；旧截图附件使用原 image/file-download 读取。
import { EXTRA_SETTING_WRITES } from './remote-settings-model.ts'
import { BROWSER_ALLOWED } from '@dsbot/browser-policy'
import { isComputerOnlyEndpoint, isTeamEndpoint } from '@dsbot/remote-policy'
import { GATED } from '@dsbot/gated'
// v0.4.3新增的两个官方服务商端点；浏览器权限仍拒绝详情和配置写入。
export const PROVIDER_READS = new Set(['provider-detail', 'provider-models'])
export const PROVIDER_WRITES = new Set(['provider-save', 'provider-add', 'provider-remove'])
const PROVIDER_ADDITIONS = new Set(['provider-detail', 'provider-save'])
const LOCAL_ONLY = new Set(['folder-pick', 'computer-user-active', 'computer-permission', 'data-move'])
// 仅登记已核对的资源、私聊目标与设置操作；权限和对象归属由服务器逐次校验。
export const EXTRA_READS = new Set(['extra-status', 'extra-messages', 'extra-task-read', 'extra-tool-list', 'extra-tool-detail', 'extra-todos',
  'extra-attachment-status',
  'extra-delegation-list', 'extra-delegation-read', 'extra-tool-change', 'extra-workspace-open', 'extra-workspace-list', 'extra-workspace-read',
  'extra-workspace-save-status', 'extra-workspace-change', 'extra-terminal-list', 'extra-terminal-read'])
export const EXTRA_WRITES = new Set([...EXTRA_SETTING_WRITES, 'extra-attachment-open', 'extra-attachment-chunk', 'extra-attachment-send', 'extra-attachment-discard', 'extra-terminal-create', 'extra-terminal-input', 'extra-terminal-resize', 'extra-terminal-close', 'extra-workspace-save', 'extra-goal-control'])
export const EXTRA_OPERATIONS = new Set([...EXTRA_READS, ...EXTRA_WRITES])
const READ_ONLY = new Set([
  'hello', 'state', 'notices', 'avatar', 'models', 'efforts', 'providers', 'usage', 'usage-summary', 'run-stats',
  'chat', 'room-chat', 'file-text', 'file-download', 'image', 'markdown-image', 'exchange', 'exchange-text',
  'schedules', 'memory-view', 'folders', 'folder-list', 'update-check', 'diagnostics', 'diagnostics-log',
  'bot-task-read', 'bot-task-list', 'avatar-library', 'capabilities', 'secrets', 'connectors', 'im-status',
  'client-error',
])
const TEAM_ACTIONS = new Set([
  'set-prefs', 'set-flags', 'section-save', 'section-order', 'section-delete', 'room-todo', 'resume',
  'stop-member-work', 'bot-task-send', 'goal-draft', 'goal-control', 'task-note', 'task-cancel',
])
export type EndpointPolicy = 'safe' | 'unlock' | 'denied'
export const computerControl = (endpoint: string): boolean => endpoint.startsWith('browser-') || (endpoint.startsWith('computer-') && endpoint !== 'computer-shot')
export function endpointPolicy(endpoint: string, mode: 'phone' | 'browser', learningApproval = mode === 'phone'): EndpointPolicy {
  if (endpoint === 'learning-answer') return learningApproval ? 'unlock' : 'denied'
  if (computerControl(endpoint) || isComputerOnlyEndpoint(endpoint) || LOCAL_ONLY.has(endpoint)) return 'denied'
  if (PROVIDER_ADDITIONS.has(endpoint)) return mode === 'phone' ? endpoint === 'provider-detail' ? 'safe' : 'unlock' : 'denied'
  if (!isTeamEndpoint(endpoint) && !EXTRA_OPERATIONS.has(endpoint)) return 'denied'
  if (endpoint.startsWith('extra-') && !EXTRA_OPERATIONS.has(endpoint)) return 'denied'
  if (mode === 'browser' && !BROWSER_ALLOWED.has(endpoint) && !EXTRA_OPERATIONS.has(endpoint)) return 'denied'
  if (GATED.has(endpoint)) return 'unlock'
  return BROWSER_ALLOWED.has(endpoint) || READ_ONLY.has(endpoint) || EXTRA_OPERATIONS.has(endpoint) || TEAM_ACTIONS.has(endpoint) ? 'safe' : 'unlock'
}
export const backgroundRead = (endpoint: string): boolean => READ_ONLY.has(endpoint)
export const openingRead = (endpoint: string): boolean => ['hello', 'state', 'notices'].includes(endpoint)
