// SPDX-License-Identifier: Apache-2.0
// 新版设置组件使用同一语言状态，词条直接取固定新版上游；不创建第二个locale服务。
import { language, t as sharedText, hostText as sharedHostText } from '@dsbot/client/i18n.js'
import { convertDict, convertHostErrors } from '@dsbot/client/locales/zh-tw.js'
import { ZH, HOST_ERRORS } from '@dsbot/provider-ui/locales/zh.js'
import { JA, HOST_ERRORS_JA } from '@dsbot/provider-ui/locales/ja.js'
import { KO, HOST_ERRORS_KO } from '@dsbot/provider-ui/locales/ko.js'
import { ES, HOST_ERRORS_ES } from '@dsbot/provider-ui/locales/es.js'
import { FR, HOST_ERRORS_FR } from '@dsbot/provider-ui/locales/fr.js'
import { DE, HOST_ERRORS_DE } from '@dsbot/provider-ui/locales/de.js'
const dictionaries = { zh: ZH, 'zh-TW': convertDict(ZH), ja: JA, ko: KO, es: ES, fr: FR, de: DE }
const errors = { zh: HOST_ERRORS, 'zh-TW': convertHostErrors(HOST_ERRORS), ja: HOST_ERRORS_JA, ko: HOST_ERRORS_KO, es: HOST_ERRORS_ES, fr: HOST_ERRORS_FR, de: HOST_ERRORS_DE }
const deckLabels = { 'Default message delivery': '默认消息发送方式', 'Archive inactive sessions by default': '默认归档非活跃会话' }
const deckLabelsTraditional = convertDict(deckLabels)
export { language }
export { dateLocale } from '@dsbot/client/i18n.js'
export function t(key, params) {
  const value = dictionaries[language()]?.[key] ?? (language() === 'zh' ? deckLabels[key] : language() === 'zh-TW' ? deckLabelsTraditional[key] : undefined)
  return typeof value === 'string' ? value.replace(/\{(\w+)\}/g, (match, name) => params && Object.hasOwn(params, name) ? String(params[name]) : match) : sharedText(key, params)
}
const deckErrors = {
  'Provider settings are invalid. Read them again.': '服务商配置格式无效，请重新读取。',
  'The settings page is no longer active.': '原设置页已关闭、隐藏或断线。',
  'A provider change is still being checked.': '正在核对服务商修改，请稍候。',
  'Read the provider settings and check the previous change first.': '请重新读取服务商配置，先核对上次修改的结果。',
  'Save result is unknown. Read the provider settings and check before saving again.': '保存结果待确认。请重新读取并核对后再保存；没有自动重发。',
}
const deckTraditional = convertDict(deckErrors)
export function hostText(message) {
  const extra = language() === 'zh' ? deckErrors : language() === 'zh-TW' ? deckTraditional : {}
  if (Object.hasOwn(extra, message)) return extra[message]
  if (Object.hasOwn(dictionaries[language()] ?? {}, message)) return t(message)
  for (const [pattern, template] of errors[language()] ?? []) if (pattern.test(message)) return message.replace(pattern, template)
  return sharedHostText(message)
}
