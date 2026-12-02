// SPDX-License-Identifier: Apache-2.0
// 只读截取固定上游的呈现组件，避免导入本机 Session、工具执行和插件注册。
export const COMPONENT_UI_FILES = ['app/ui/src/composer-menus.js', 'app/ui/src/tool-card.js', 'app/ui/src/builtin-tool-views.js']
export function componentPart(source, first, last) {
  const text = source.replaceAll('\r\n', '\n')
  if (text.split(first).length !== 2 || text.split(last).length !== 2 || text.indexOf(first) >= text.indexOf(last)) throw new Error(`上游组件结构已变化：${first}`)
  return text.slice(text.indexOf(first), text.indexOf(last))
}
function constant(source, name) {
  const rows = source.replaceAll('\r\n', '\n').split('\n').filter(line => line.startsWith(`const ${name} = `))
  if (rows.length !== 1) throw new Error(`上游组件常量结构已变化：${name}`)
  return rows[0] + '\n'
}
function replace(source, before, after) {
  if (source.split(before).length !== 2) throw new Error(`上游组件结构已变化：${before}`)
  return source.replace(before, after)
}
export function composerAttachmentsSource(source) {
  let body = componentPart(source, 'function ComposerAttachments({', 'const keepComposerFocus =')
  body = replace(body, 'function ComposerAttachments({ items, onRemove, onPutBackPaste }) {', 'export function ComposerAttachments({ items, onRemove, onPutBackPaste }) {')
  return "import { createElement as h } from 'react'\nimport { fileExtension, fileSizeText } from './primitives.js'\nimport { PasteCard } from '../../../ds-bot/src/client/paste-card.js'\nimport { CloseIcon, FileIcon } from '../../../ds-bot/src/client/icons.js'\nimport { t } from '../../../ds-bot/src/client/i18n.js'\n" + body
}
export function paintComponents(source, name) {
  if (name === 'app/ui/src/composer-menus.js') {
    const first = 'const keepFocus = event => event.preventDefault()'
    if (source.split(first).length !== 2) throw new Error('上游候选菜单结构已变化。')
    const normalized = source.replaceAll('\r\n', '\n')
    let body = normalized.slice(normalized.indexOf(first))
    // 保留 Deck 的 combobox 活跃项引用与输入焦点，上游负责目录行和滚动呈现。
    body = replace(body, 'export function ComposerMenu({ items, activeIndex, label, onHover, onSelect }) {', 'export function ComposerMenu({ items, activeIndex, label, onHover, onSelect, id }) {')
    body = replace(body, '    ref: listRef,', '    ref: listRef, id,')
    body = replace(body, "        role: 'option',", "        role: 'option', id: id ? `${id}-${index}` : undefined, tabIndex: -1,")
    return "import { createElement as h, Fragment, useEffect, useRef } from 'react'\nimport { BotMark } from '../../../ds-bot/src/client/mark.js'\n" + body
  }
  if (name === 'app/ui/src/tool-card.js') {
    let body = componentPart(source, 'export function clipLongText(', 'export function formatToolDuration(')
    body = replace(body, 'export function CodeSection({ label, text, error = false }) {', 'export function CodeSection({ label, text, error = false, unfolded = false, onCopy, disabled = false }) {')
    body = replace(body, 'const clipped = useMemo(() => clipLongText(text), [text])', "const clipped = useMemo(() => unfolded ? { shown: text, folded: false, lines: 0 } : clipLongText(text), [text, unfolded])")
    body = replace(body, '    void writeClipboard(text).then((ok) => {', '    if (disabled) return\n    void Promise.resolve(onCopy ? onCopy(text) : writeClipboard(text)).then((ok) => {')
    body = replace(body, "        className: 'bt-mini dsb-tool-copy',", "        className: 'bt-mini dsb-tool-copy', disabled,")
    return "import { createElement as h, useMemo, useState } from 'react'\nimport { writeClipboard } from './primitives.js'\nimport { CheckIcon, CopyIcon } from '../../../ds-bot/src/client/icons.js'\nimport { t } from '../../../ds-bot/src/client/i18n.js'\n" + constant(source, 'FOLD_LINES') + constant(source, 'FOLD_CHARS') + body
  }
  if (name === 'app/ui/src/builtin-tool-views.js') {
    const compute = componentPart(source, 'function splitLineTokens(', '// Defensive narrowing of DSH `SearchMeta`')
    let view = componentPart(source, 'function DiffFileView(', 'function DiffToolView(')
    view = replace(view, 'function DiffFileView({ diff, computed, cwd }) {', 'export function DiffFileView({ diff, computed, cwd, onCopy, disabled = false }) {')
    view = replace(view, 'h(MiniCopy, { text: unifiedText })', 'h(MiniCopy, { text: unifiedText, onCopy, disabled })')
    return "import { createElement as h, useMemo, useState } from 'react'\nimport { t } from '../../../ds-bot/src/client/i18n.js'\nimport { MiniCopy, shortPath } from './tool-view-shared.js'\n" + constant(source, 'DIFF_FOLD_LINES') + constant(source, 'MAX_LCS_CELLS') + compute + view
  }
  return null
}

// 新版文件工具只取纯呈现：不注册本机工具、不挂载本机文件或会话访问。
export const TOOL_UI_FILES = Object.freeze([
  'app/ui/src/tool-card.js', 'app/ui/src/tool-view-shared.js', 'app/ui/src/builtin-tool-views.js',
  'app/ui/src/myers-diff.js', 'app/ui/src/ansi.js', 'app/ui/src/tool-styles.js',
])
export function paintToolComponents(source, name) {
  const text = source.replaceAll('\r\n', '\n')
  if (name === 'app/ui/src/tool-styles.js') {
    const css = componentPart(text, '/* Generic tool call cards', '/* Tool image thumbnails,')
      + componentPart(text, '.dsb-slot-error,', '/* Composer "@" mention,')
    return `export const TOOL_CSS = ${JSON.stringify(css)}\n`
  }
  if (name === 'app/ui/src/tool-card.js') {
    let body = componentPart(text, 'export function clipLongText(', 'export function formatToolDuration(')
    body = replace(body, 'export function CodeSection({ label, text, error = false, ansi = false }) {', 'export function CodeSection({ label, text, error = false, ansi = false, unfolded = false, onCopy, disabled = false }) {')
    body = replace(body, 'const clipped = useMemo(() => (ansiData ? ansiData.clipped : clipLongText(text)), [ansiData, text])', 'const clipped = useMemo(() => unfolded ? { shown: text, folded: false } : (ansiData ? ansiData.clipped : clipLongText(text)), [ansiData, text, unfolded])')
    body = replace(body, 'renderAnsiSpans(expanded || !ansiData.clipped.folded', 'renderAnsiSpans(unfolded || expanded || !ansiData.clipped.folded')
    body = replace(body, '    void writeClipboard(copyText).then((ok) => {', '    if (disabled) return\n    void Promise.resolve(onCopy ? onCopy(copyText) : writeClipboard(copyText)).then((ok) => {')
    body = replace(body, "        className: 'bt-mini dsb-tool-copy',", "        className: 'bt-mini dsb-tool-copy', disabled,")
    return "import { createElement as h, useMemo, useState } from 'react'\nimport { writeClipboard } from '../../../ds-bot/src/client/dsh-primitives.js'\nimport { CheckIcon, CopyIcon } from '../../../ds-bot/src/client/icons.js'\nimport { t } from '../../../ds-bot/src/client/i18n.js'\nimport { clipAnsiSpans, hasAnsiSequence, parseAnsiSpans, renderAnsiSpans } from './ansi.js'\n"
      + "import { elapsedLabel } from '../../../ds-bot/src/client/text.js'\n"
      + constant(text, 'FOLD_LINES') + constant(text, 'FOLD_CHARS')
      + componentPart(text, 'export function formatResult(', 'export function clipLongText(')
      + componentPart(text, 'export function formatToolDuration(', '// Stable disclosure hook')
      + "export const isInteractiveOpenFile = fn => typeof fn === 'function' && fn.noop !== true\n" + body
  }
  if (name === 'app/ui/src/tool-view-shared.js') {
    let body = replace(text, 'export function MiniCopy({ text, getText }) {', 'export function MiniCopy({ text, getText, onCopy, disabled = false }) {')
    body = replace(body, '  const copy = () => {', '  const copy = () => {\n    if (disabled) return')
    body = replace(body, '    void writeClipboard(value).then((ok) => {', '    void Promise.resolve(onCopy ? onCopy(value) : writeClipboard(value)).then((ok) => {')
    return replace(body, "    className: 'bt-mini dsb-tool-copy',", "    className: 'bt-mini dsb-tool-copy', disabled,")
  }
  if (name === 'app/ui/src/builtin-tool-views.js') {
    const language = componentPart(text, 'const BASENAME_LANGS =', '// Defensive narrowing of DSH `FsReadMeta`')
    let view = componentPart(text, 'function formatUnifiedDiff(', 'function DiffToolView(')
    view = replace(view, 'function DiffFileView({ diff, computed, cwd, openFile, sessionId }) {', 'export function DiffFileView({ diff, computed, cwd, openFile, sessionId, onCopy, disabled = false }) {')
    view = replace(view, 'h(MiniCopy, { getText: () => formatUnifiedDiff(computed.rows) })', 'h(MiniCopy, { getText: () => formatUnifiedDiff(computed.rows), onCopy, disabled })')
    // 保留原结果列表，只替换外层壳；远程已在ToolCall提供唯一展开入口。
    let lists = componentPart(text, 'function SearchToolView(', 'function WebFetchToolView(')
      + componentPart(text, 'function TodoToolView(', 'function RunCodeToolView(')
    for (const name of ['SearchToolView', 'WebSearchToolView', 'TodoToolView', 'PresentToolView']) lists = replace(lists, `function ${name}(`, `export function ${name}(`)
    lists = replace(lists, 'function WebSearchToolView({ block, phase, useDisclosure }) {', 'function WebSearchToolView({ block, phase, useDisclosure, canNavigate = () => false }) {')
    lists = replace(lists, "href: safe.href, target: '_blank', rel: 'noopener noreferrer'", "href: safe.href, target: '_blank', rel: 'noopener noreferrer', onClick: event => { if (!canNavigate()) event.preventDefault() }, onAuxClick: event => { if (!canNavigate()) event.preventDefault() }")
    lists = replace(lists, "src.snippet ? h('p', { className: 'dsb-web-snippet' }, src.snippet) : null)", "src.snippet ? h('p', { className: 'dsb-web-snippet' }, src.snippet) : null,\n        src.publishedAt ? h('span', { className: 'deck-tool-limit' }, src.publishedAt) : null)")
    return "import { createElement as h, useMemo, useState } from 'react'\nimport { t } from '../../../ds-bot/src/client/i18n.js'\nimport { CheckIcon, FileIcon, FolderIcon, GlobeIcon, ListCheckIcon, SearchIcon } from '../../../ds-bot/src/client/icons.js'\nimport { MiniCopy, shortPath, compact, errorLineOf, readArgText, readArgValue, safeWebHref } from './tool-view-shared.js'\nimport { CodeSection, formatResult, formatToolDuration, isInteractiveOpenFile } from './tool-card.js'\nimport { normalizeLanguage, renderTokenList, useHighlightedLines } from './code-highlight.js'\nimport { buildDiffHunks } from './myers-diff.js'\n"
      + ['DIFF_CONTEXT_LINES', 'DIFF_HUNK_INITIAL_LINES', 'DIFF_HUNK_STEP_LINES', 'DIFF_GAP_STEP_LINES', 'HIGHLIGHT_FULL_MAX_CHARS', 'SEARCH_FOLD_ITEMS'].map(name => constant(text, name)).join('')
      + "const ToolCardShell = ({ badges, children }) => h('div', { className: 'deck-tool-native-body' }, badges?.length ? h('div', { className: 'deck-tool-native-badges' }, badges) : null, children)\n"
      + language + view + componentPart(text, '// Defensive narrowing of DSH `SearchMeta`', 'function ShellToolView(') + lists
  }
  return text
}

export const SETTINGS_UI_FILES = Object.freeze([
  'settings.js', 'settings-pages.js', 'settings-overview.js', 'settings-palette.js', 'settings-tour.js', 'settings-preferences.js',
  'bot-settings.js', 'group-settings.js', 'bot-models-page.js', 'local-agents-page.js', 'create-bot.js', 'kept-private.js',
  'schedules.js', 'agent-cards.js', 'permission-picker.js', 'model-menu.js', 'capability-settings.js',
  'connectors-page.js', 'connectors.js', 'im-page.js', 'secret-card.js', 'services-settings.js',
  'appearance-page.js', 'appearance.js', 'enter-key.js', 'about.js', 'feedback.js', 'usage-page.js', 'styles.js',
  'agent-preset-menu.js', 'delayed-loading.js', 'error-boundary.js', 'view-card.js',
])

// 设置组件读取固定正式版；状态模块及请求通道由解析器归并到主UI。
export function paintSettingsComponents(source, name) {
  let text = source.replaceAll('\r\n', '\n')
  if (name === 'styles.js') {
    const css = componentPart(text, '/* Bot settings: fields,', '/* Under a Windows title bar our own switch')
      + componentPart(text, '/* Narrow cards (', '/* iOS zooms the whole page')
    return "import { SPRING_SHAPE, SPRING_TAP, SPRING_POP, spring } from './motion.js'\nexport const SETTINGS_CSS = `" + css + '`\n'
  }
  if (name === 'settings-pages.js') {
    for (const [component, file] of [['ApiPage', 'api-page'], ['BrowserPage', 'browser-settings'], ['ComputerPage', 'computer'],
      ['PhonePage', 'phone-page'], ['PluginsPage', 'plugins-page'], ['PrivacyPage', 'privacy-page'], ['ShortcutsPage', 'shortcuts-page']]) {
      text = replace(text, `export { ${component} } from './${file}.js'`, `export { ${component} } from '@dsbotdeck/settings-boundary'`)
    }
    text = replace(text, "export { ProviderPage, ProvidersPage } from './providers-page.js'", "export { ProviderSettings as ProviderPage, ProviderSettingsList as ProvidersPage } from '@dsbotdeck/provider-settings'")
  }
  if (name === 'settings.js') {
    text = replace(text, "import { runningEnterMode } from './enter-key.js'", "import { runningEnterMode } from './enter-key.js'\nimport { DefaultExtras } from '@dsbotdeck/settings-extras'\nimport { LimitedSettingsPage, AppearanceNote } from '@dsbotdeck/settings-boundary'")
    text = replace(text, "import { requestWindowReload } from './reload-action.js'\n", '')
    text = replace(text, "requestWindowReload({ onBlocked: (reason) => { setError(reason) } })", 'actions.deckSettingsReload()')
    text = replace(text, '  const partPage = (key) => {', "  const partPage = (key) => {\n    if (!actions.deckSettingsRead(key)) return h(LimitedSettingsPage, { page: key })")
    text = replace(text, "    && (key !== 'shortcuts' || ownWindow)", "    && (key !== 'shortcuts' || ownWindow)\n    && actions.deckSettingsPage(key)")
    text = replace(text, "tools: 'computer', guide: 'overview'", "tools: 'capabilities', guide: 'overview'")
    text = replace(text, "        : dshItem(dsh, 'composer-enter')),", "        : dshItem(dsh, 'composer-enter')) : null,\n      h(DefaultExtras, { roster, actions, Row: SetRow, Switch })),")
    text = replace(text, "      !basicDsh.includes('composer-enter')", "      actions.deckEnterMode ? (!basicDsh.includes('composer-enter')")
    text = replace(text, "        shown === 'appearance' ? h(AppearancePage,", "        shown === 'appearance' ? h(AppearanceNote) : null,\n        shown === 'appearance' ? h(AppearancePage,")
    text = replace(text, "id === 'add' || id === 'custom' || /^(?:provider|new):./.test(id)", "id === 'advanced' || id === 'add' || id === 'custom' || /^(?:provider|new|advanced):./.test(id)")
    text = replace(text, "const readOnly = Boolean(roster?.readOnly)\n  const inAgentMode", "const readOnly = Boolean(roster?.readOnly) || !actions.deckSettingsWrite('set-prefs')\n  const inAgentMode")
    // 多节同页仍由上游负责；完整详情的生命周期与旧服务器兼容交给既有适配器。
    text = replace(text, "h(ProviderPage, { key: providerRoute, route: providerRoute, actions, roster })", "h(ProviderPage, { key: providerRoute, route: providerRoute, actions, roster, Section: SetSection, leaving })")
  }
  if (name === 'bot-settings.js') {
    text = replace(text, "import { t } from './i18n.js'", "import { t } from './i18n.js'\nimport { PrivateGoalSettings } from '@dsbotdeck/private-goal'\nimport { BotExtras } from '@dsbotdeck/settings-extras'")
    text = replace(text, '    h(BotComputerCard, { bot, roster, actions, run, Card, Row, disabled: readOnly }),\n', '')
    text = replace(text, "    h(Card, { title: t('Profile') },", "    h(PrivateGoalSettings, { key: bot.id, botId: bot.id, Card }),\n    h(BotExtras, { bot, roster, actions, Card, Row }),\n    h(Card, { title: t('Profile') },")
    text = replace(text, 'h(BotCapabilitiesCard, { bot, roster, actions, run, Card, disabled: readOnly })', "h(BotCapabilitiesCard, { bot, roster, actions, run, Card, disabled: readOnly || !actions.deckSettingsWrite('bot-capability') })")
    text = replace(text, 'h(RunModeCard, { bot, roster, actions, run, Card, disabled: readOnly }', "h(RunModeCard, { bot, roster, actions, run, Card, disabled: readOnly || !actions.deckSettingsWrite('local-agents') }")
  }
  if (name === 'bot-settings.js' || name === 'group-settings.js') {
    text = text.replaceAll('disabled: readOnly, onChange: pinned', "disabled: readOnly || !actions.deckSettingsWrite('set-flags'), onChange: pinned")
    text = text.replaceAll('disabled: readOnly, onChange: hidden', "disabled: readOnly || !actions.deckSettingsWrite('set-flags'), onChange: hidden")
    text = text.replaceAll('Section: Card, disabled: readOnly })', "Section: Card, disabled: readOnly || !actions.deckSettingsWrite('set-chat-background') })")
    text = text.replaceAll("className: 'bt-avatar-trigger', disabled: readOnly,", "className: 'bt-avatar-trigger', disabled: readOnly || !actions.deckSettingsWrite('avatar-import'),")
  }
  if (name === 'settings-palette.js') {
    text = replace(text, 'export const SEARCH_ENTRIES = [', `export const SEARCH_ENTRIES = [
  { id: 'running-enter', label: 'Enter while running', group: 'General', page: 'general', icon: 'general', deckEnterMode: true, keywords: 'queue steer Enter 运行中 回车 排队 引导' },
  { id: 'message-default', label: 'Default message delivery', group: 'General', page: 'general', icon: 'general', deckDefaults: true, keywords: 'queue steer DSH 默认消息 发送方式 排队 引导' },
  { id: 'archive-default', label: 'Archive inactive sessions by default', group: 'General', page: 'general', icon: 'general', deckDefaults: true, keywords: 'archive inactive 默认归档 非活跃 会话' },`)
    text = replace(text, "...SEARCH_ENTRIES.filter(entry => pageAvailable(entry.page)", "...SEARCH_ENTRIES.filter(entry => (!entry.deckDefaults || roster.extras?.defaults?.schema === 1) && (!entry.deckEnterMode || dsh?.deckEnterMode === true) && pageAvailable(entry.page)")
  }
  if (name === 'group-settings.js') text = replace(text, 'h(GroupPermission, { room, catalog: roster.permissions, update, disabled: readOnly })', 'h(GroupPermission, { room, catalog: roster.permissions, update, disabled: readOnly || !actions.deckPermission })')
  if (name === 'settings-overview.js') {
    text = replace(text, 'h(KeyEditor, { provider, apply, actions, compact: true })', "h('button', { type: 'button', className: 'bt-soft bt-soft-sm', onClick: () => navigate('models', `provider:${provider.id}`) }, t('Open'))")
  }
  if (['appearance-page.js', 'bot-models-page.js', 'capability-settings.js', 'connectors-page.js', 'im-page.js', 'secret-card.js'].includes(name)) {
    const endpoint = { 'appearance-page.js': 'set-prefs', 'bot-models-page.js': 'update-bot', 'capability-settings.js': 'capability-save',
      'connectors-page.js': 'connector-set', 'im-page.js': 'im-update', 'secret-card.js': 'secret-store' }[name]
    const anchor = 'const readOnly = Boolean(roster?.readOnly)'
    if (text.split(anchor).length !== (name === 'im-page.js' ? 3 : 2)) throw new Error(`上游设置只读结构已变化：${name}`)
    text = text.replaceAll(anchor, `${anchor} || !actions.deckSettingsWrite('${endpoint}')`)
  }
  if (name === 'local-agents-page.js') text = replace(text, 'export function LocalAgentsPage({ run, Row, readOnly = false }) {', "export function LocalAgentsPage({ run, Row, actions, readOnly = false }) {\n  const call = actions.deckSettingsCall\n  readOnly = readOnly || !actions.deckSettingsWrite('local-agent-add')")
  // 新版用量配色需要额外服务端字段；本轮只迁入图标与读取呈现，不开放该写入。
  if (name === 'usage-page.js') text = replace(text, "const canEditColors = !readOnly && typeof actions?.setPrefs === 'function'", 'const canEditColors = false')
  if (name === 'settings.js') text = replace(text, 'h(LocalAgentsPage, { run, Section: SetSection, Row: SetRow, readOnly:', 'h(LocalAgentsPage, { actions, run, Section: SetSection, Row: SetRow, readOnly:')
  return text
}

// 固定原模型设置保留完整呈现；只补远程只读、在途操作与刷新结算边界。
export function paintProviderComponents(source, name) {
  let text = source.replaceAll('\r\n', '\n')
  if (name !== 'providers-page.js') return text
  text = replace(text, 'const drafts = new Map()', 'const drafts = new Map()\nexport const clearProviderDrafts = () => drafts.clear()')
  text = replace(text, '  const writable = detail.writable !== false', '  const writable = detail.writable !== false && actions.providerWritable()')
  text = replace(text, '  const ready = missing.length === 0 && !badId && !saving', '  const ready = writable && missing.length === 0 && !badId && !saving')
  text = replace(text, '    if (busy.current) return\n    busy.current = true\n    setSaving(true)\n    void translated(actions.removeProvider(id))', '    if (!writable || busy.current) return\n    busy.current = true\n    setSaving(true)\n    void translated(actions.removeProvider(id))')
  text = replace(text, '      void actions.refreshModels?.()', '      void Promise.resolve().then(() => actions.refreshModels?.()).catch(() => {})')
  text = text.replaceAll('disabled: !writable && !customFields', 'disabled: !writable || saving')
  text = replace(text, "disabled: !writable, onChange: event => setDraft({ displayName: event.target.value })", "disabled: !writable || saving, onChange: event => setDraft({ displayName: event.target.value })")
  text = replace(text, "value: draft.id, autoFocus: true, placeholder: 'my-gateway'", "value: draft.id, autoFocus: true, disabled: !writable || saving, placeholder: 'my-gateway'")
  text = replace(text, '      draft, update: setDraft, disabled: !writable || saving, discover,', "      draft, update: setDraft, disabled: !writable || saving || !fields.includes('models'), discover,")
  text = replace(text, 'disabled: saving, onClick: remove', 'disabled: !writable || saving, onClick: remove')
  text = replace(text, 'disabled: saving, onClick: () => setConfirmRemove(true)', 'disabled: !writable || saving, onClick: () => setConfirmRemove(true)')
  return text
}
