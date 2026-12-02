// SPDX-License-Identifier: Apache-2.0
// 只验证纯展示模型，不运行被展示的命令。
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { argumentPresentation, displayToolPath, fileArgumentPresentation, toolKind, toolPresentation } from '../src/shared/tool-display.ts'
import { toolCalls } from '../src/shared/tool-model.ts'
const tool = () => ({ name: 'read', label: null, description: null, filePath: null })
test('真实路径进入摘要，坏路径丢弃，参数正文不因列表展开而提前提取', () => {
  const call = toolCalls({ kind: 'steps', sessionId: 'part-a', tools: [{ name: 'read', callId: 'call-a', filePath: '/repo/src/main.ts', arguments: '{"path":"/other"}' }] })[0]
  assert.equal(call.filePath, '/repo/src/main.ts')
  assert.equal(toolPresentation(call, null, '/repo').title, '读取 · repo/src/main.ts')
  for (const filePath of ['x'.repeat(1025), 'bad\npath', 1]) assert.equal(toolCalls({ kind: 'steps', tools: [{ name: 'read', filePath }] })[0].filePath, null)
  assert.equal(toolPresentation(tool(), null).title, '读取 · read')
  assert.equal(toolPresentation(tool(), '{broken').title, '读取 · read')
})
test('路径只按明确工作目录缩短，目录外、相似前缀和遍历路径保留原样', () => {
  assert.equal(displayToolPath('/repo/src/main.ts', '/repo'), 'repo/src/main.ts')
  assert.equal(displayToolPath('D:\\Repo\\src\\main.ts', 'd:/repo'), 'repo/src/main.ts')
  for (const value of ['/repo-other/a', '/outside/a', '/repo/../outside/a']) assert.equal(displayToolPath(value, '/repo'), value)
  assert.equal(displayToolPath('/repo/a', undefined), '/repo/a')
  assert.equal(displayToolPath('src/a', 'src'), 'src/a')
})
test('命令标题只取真实说明，完整命令原样显示并保留其他参数', () => {
  const command = 'pwsh -Command "中文"\r\nexit 0'
  const text = JSON.stringify({ description: '核对配置', script: command, timeout: 30 })
  assert.equal(toolPresentation({ ...tool(), name: 'powershell' }, text).title, '运行命令 · 核对配置')
  const display = argumentPresentation('powershell', text, true)
  assert.equal(display.title, '命令'); assert.equal(display.text, command)
  assert.deepEqual(JSON.parse(display.extra!), { description: '核对配置', timeout: 30 })
  assert.equal(argumentPresentation('powershell', text, false).text, text)
  assert.equal(argumentPresentation('powershell', text, false).title, '参数')
  assert.equal(toolPresentation({ ...tool(), name: 'bash' }, '{"command":"猜测用途"}').title, '运行命令 · bash')
})
test('文件写入参数提取原始正文，保留空文件、换行与额外字段', () => {
  const content = 'const greeting = "你好"\r\n'
  const view = fileArgumentPresentation('write', JSON.stringify({ file_path: '/repo/main.ts', content, mode: 'overwrite' }), true)!
  assert.equal(view.kind, 'write'); assert.equal(view.path, '/repo/main.ts')
  assert.deepEqual(view.edits, [{ before: null, after: content }])
  assert.deepEqual(JSON.parse(view.extra!), { mode: 'overwrite' })
  assert.equal(fileArgumentPresentation('write_file', '{"path":"empty.txt","content":""}', true)?.edits[0].after, '')
})
test('编辑参数支持原工具与逐段替换，预览不冒充服务器已应用结果', () => {
  for (const name of ['edit', 'edit_file', 'str_replace_editor']) {
    const args = name === 'str_replace_editor' ? { path: 'a.ts', command: 'str_replace', old_str: 'a\n', new_str: 'b\n' }
      : { path: 'a.ts', old_string: 'a\n', new_string: 'b\n' }
    assert.equal(toolKind(name), 'edit')
    const view = fileArgumentPresentation(name, JSON.stringify(args), true)!
    assert.equal(view.kind, 'edit'); assert.deepEqual(view.edits, [{ before: 'a\n', after: 'b\n' }])
    assert.equal('applied' in view, false)
  }
  const view = fileArgumentPresentation('edit', JSON.stringify({ path: 'a.ts', edits: [{ oldText: '', newText: '新增' }, { oldText: '删除', newText: '' }], replace_all: true }), true)!
  assert.deepEqual(view.edits, [{ before: '', after: '新增' }, { before: '删除', after: '' }])
  assert.deepEqual(JSON.parse(view.extra!), { replace_all: true })
})
test('文件参数未读完整、格式有歧义或超出预算时仍交给原文展示', () => {
  const valid = JSON.stringify({ path: 'a.txt', old_string: 'a', new_string: 'b' })
  assert.equal(fileArgumentPresentation('edit', valid, false), null)
  for (const text of ['{broken', '{"path":"a","old_string":"a"}', '{"path":"a","file_path":"b","content":"x"}', '{"path":"bad\\npath","content":"x"}',
    JSON.stringify({ path: 'a', content: 'x'.repeat(128 * 1024) }), JSON.stringify({ path: 'a', edits: Array.from({ length: 65 }, () => ({ oldText: 'a', newText: 'b' })) })]) {
    assert.equal(fileArgumentPresentation('edit', text, true), null)
  }
  assert.equal(fileArgumentPresentation('other', valid, true), null)
  assert.equal(fileArgumentPresentation('str_replace_editor', '{"command":"view","path":"a","file_text":"x"}', true), null)
})
test('补丁参数仅展示真实补丁文本和路径，保留无法解释的选项', () => {
  const patch = '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-old\n+new\n*** End Patch'
  const view = fileArgumentPresentation('apply_patch', JSON.stringify({ input: patch, explanation: '调整' }), true)!
  assert.equal(view.kind, 'patch'); assert.equal(view.path, 'src/a.ts')
  assert.equal(view.edits[0].after, patch); assert.deepEqual(JSON.parse(view.extra!), { explanation: '调整' })
})
test('读取常规参数紧凑显示，额外业务字段与不完整JSON保留完整原文', () => {
  const text = '{"path":"/repo/a","offset":0,"limit":50}'
  const view = argumentPresentation('read', text, true)
  assert.equal(view.compact, true); assert.equal(view.text, 'path: /repo/a · offset: 0 · limit: 50')
  for (const source of ['{"path":"a","custom":{"value":1}}', '{broken', '{"path":"a","limit":null}']) {
    assert.equal(argumentPresentation('read', source, true).text, source)
    assert.equal(argumentPresentation('read', source, true).compact, false)
  }
  assert.equal(toolPresentation({ ...tool(), name: 'edit' }, '{"file_path":"/repo/a"}', '/repo').title, '编辑 · repo/a')
})
