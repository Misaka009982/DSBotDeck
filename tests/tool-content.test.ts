// SPDX-License-Identifier: Apache-2.0
// 仅定义回归；未知/不完整字段保留原文，不从文本推断工具成功。
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { argumentContent, resultContent, structuredToolValue } from '../src/shared/tool-content.ts'
import { toolKind, toolPresentation } from '../src/shared/tool-display.ts'
test('常见工具分类与摘要取真实查询、网址、技能和工作目录', () => {
  const base = { label: null, description: null, filePath: null }
  for (const [name, kind] of [['web_fetch', 'web'], ['web_search', 'web'], ['todo_write', 'tasks'], ['run_code', 'code'], ['skill', 'skill'], ['working_directory', 'directory'], ['present', 'files']]) {
    assert.equal(toolKind(name), kind)
  }
  assert.equal(toolPresentation({ ...base, name: 'grep' }, '{"pattern":"needle","path":"src"}').summary, 'needle · src')
  assert.equal(toolPresentation({ ...base, name: 'web_fetch' }, '{"url":"https://example.com/docs"}').summary, 'https://example.com/docs')
  assert.equal(toolPresentation({ ...base, name: 'skill' }, '{"name":"review"}').summary, 'review')
  assert.equal(toolPresentation({ ...base, name: 'working_directory' }, '{"path":"/repo/src"}', '/repo').summary, 'repo/src')
})
test('未知工具参数按字段保留所有值，嵌套超预算及不完整JSON回退原文', () => {
  const value = { path: '中文', enabled: false, count: 0, empty: '', unset: null, custom: { values: [1, '二'] } }
  assert.deepEqual(argumentContent('custom', JSON.stringify(value), true), { kind: 'fields', value })
  assert.equal(argumentContent('custom', JSON.stringify(value), false), null)
  assert.equal(structuredToolValue('{broken', true), null)
  assert.equal(structuredToolValue('{"value":1e400}', true), null)
  assert.equal(structuredToolValue('{"value":9007199254740993}', true), null)
  let nested: unknown = 'leaf'
  for (let index = 0; index < 15; index++) nested = { nested }
  assert.equal(structuredToolValue(JSON.stringify(nested), true), null)
  assert.equal(structuredToolValue(JSON.stringify(Array.from({ length: 5000 }, () => 1)), true), null)
})
test('任务和交付文件沿真实参数展示，缺失或未知状态不默认为待办', () => {
  const todos = [{ content: '检查', status: 'completed' }, { content: '修改', status: 'in_progress' }]
  assert.deepEqual(argumentContent('todo_write', JSON.stringify({ todos, owner: '甲' }), true), { kind: 'tasks', items: todos, extra: { owner: '甲' } })
  const plan = [{ step: '核对', status: 'pending' }]
  const view = argumentContent('update_plan', JSON.stringify({ plan }), true)
  assert.equal(view?.kind, 'tasks')
  if (view?.kind === 'tasks') assert.deepEqual(view.items, [{ content: '核对', status: 'pending' }])
  for (const row of [{ content: '缺状态' }, { content: '未知', status: 'paused' }, { content: '有条件', status: 'pending', dependsOn: 'a' }]) {
    assert.equal(argumentContent('todo_write', JSON.stringify({ todos: [row] }), true)?.kind, 'fields')
  }
  assert.equal(argumentContent('present', '{"files":[{"path":"docs/a.md","description":"说明"}]}', true)?.kind, 'files')
})
test('搜索结果只有显式结构才进入原结果列表，额外字段不被吞掉', () => {
  const value = { shape: 'matches', total: 1, truncated: false, files: [{ path: 'src/a.ts', matches: [{ lineNumber: 12, line: 'needle' }] }] }
  const view = resultContent('grep', JSON.stringify(value), true, 'success')
  assert.equal(view?.kind, 'search')
  assert.equal(resultContent('grep', JSON.stringify({ ...value, warning: '保留提示' }), true, 'success')?.kind, 'fields')
  assert.equal(resultContent('grep', JSON.stringify({ ...value, files: [{ path: 'a', matches: [{ lineNumber: -1, line: 'bad' }] }] }), true, 'success')?.kind, 'fields')
  assert.equal(resultContent('grep', 'src/a.ts:12:needle\n其他诊断', true, 'success'), null)
  assert.equal(resultContent('grep', JSON.stringify(value), false, 'success'), null)
  assert.equal(resultContent('grep', JSON.stringify(value), true, 'failure'), null)
  assert.equal(resultContent('read', '{"enabled":false}', true, 'success'), null)
})
test('网页来源只按显式字段呈现，网址不自动请求，未知字段仍显示', () => {
  const value = { sources: [{ url: 'https://example.com/docs', title: '文档', snippet: '摘要' }], truncated: false, answer: '已读说明' }
  assert.equal(resultContent('web_search', JSON.stringify(value), true, 'success')?.kind, 'web')
  assert.equal(resultContent('web_search', JSON.stringify({ ...value, sources: [{ ...value.sources[0], rank: 1 }] }), true, 'success')?.kind, 'fields')
  assert.equal(resultContent('web_search', JSON.stringify(value), true, 'unknown')?.kind, 'fields')
})
test('代码执行参数提取真实源码及语言，其他选项完整保留', () => {
  assert.deepEqual(argumentContent('run_code', JSON.stringify({ code: 'print(1)\n', language: 'python', timeout: 10 }), true),
    { kind: 'code', text: 'print(1)\n', language: 'python', extra: { language: 'python', timeout: 10 } })
  assert.equal(argumentContent('run_code', '{"code":"a","script":"b"}', true)?.kind, 'fields')
})
