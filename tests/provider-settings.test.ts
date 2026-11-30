// SPDX-License-Identifier: Apache-2.0
// 回归只定义；验证新版模型页的原目标、版本、权限与未知保存结果，不启动服务器。
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { ProviderSession, ProviderWriteLedger, providerDetail, providerEditorVersion, providersSupportEditor } from '../src/shared/provider-settings.ts'
interface Request { endpoint: string; payload: any; signal: AbortSignal; resolve(value: unknown): void; reject(error: Error): void }
const detail = (revision = 3) => ({ id: 'relay', name: 'Relay', family: 'pi-ai', declared: true, revision, writable: true, removable: true,
  fields: ['baseURL', 'models', 'retryPolicy'], key: { configured: true, writable: true, masked: '••••last' }, env: [],
  models: { user: [{ id: 'model-a', contextWindow: 262144, maxTokens: 8192, reasoningEfforts: { high: 'high' }, compat: { supportsStore: false } }], overrides: null, inherited: [], installed: [], served: [{ id: 'model-a', ref: 'relay/model-a' }], reasoningLevels: ['off', 'high'], defaults: { input: ['text'] } },
  retry: { value: { mode: 'normal', maxRetries: 4 }, modes: ['normal', 'always'], codes: ['TIMEOUT'], defaults: {} } })
const overview = () => ({ available: true, providers: [{ id: 'relay', name: 'Relay', editable: true, models: [{ id: 'model-a' }] }], addable: [], protocols: [] })
function fixture(ledger = new ProviderWriteLedger()) {
  const requests: Request[] = []; let active = true; let writable = true
  const session = new ProviderSession({ ledger, active: () => active, writable: () => writable,
    call: (endpoint, payload, signal) => new Promise((resolve, reject) => requests.push({ endpoint, payload, signal, resolve, reject })) })
  return { session, requests, ledger, hide: () => { active = false; session.dispose() }, readOnly: () => { writable = false } }
}
test('新版详情保留实际高级值与未知模型字段，旧目录不能冒充新协议', () => {
  const value = providerDetail(detail(), 'relay')
  assert.deepEqual(value.models.user, detail().models.user)
  assert.equal(value.revision, 3)
  assert.equal(providersSupportEditor(overview()), true)
  assert.equal(providersSupportEditor({ ...overview(), providers: [{ id: 'relay', models: [] }] }), false)
  assert.throws(() => providerDetail({ ...detail(), id: 'other' }, 'relay'))
  assert.throws(() => providerDetail({ ...detail(), models: { user: 'broken' } }, 'relay'))
  assert.throws(() => providerDetail({ ...detail(), revision: undefined }, 'relay'))
  assert.equal(providerDetail({ ...detail(), writable: false, revision: undefined }, 'relay').revision, null)
  assert.equal(providerEditorVersion('0.4.3-addons.1'), true)
  assert.equal(providerEditorVersion('0.4.0-addons.1'), false)
  assert.equal(providerEditorVersion(undefined), false)
})
test('无服务商时按同连接正式版本启用新建页，不把旧版空目录当成新协议', async () => {
  for (const version of ['0.4.3-addons.1', '0.4.0-addons.1']) {
    const f = fixture(); const reading = f.session.catalog()
    f.requests[0].resolve({ ...overview(), providers: [] })
    for (let turn = 0; turn < 8; turn++) await Promise.resolve()
    assert.equal(f.requests[1].endpoint, 'hello')
    f.requests[1].resolve({ plugin: { name: 'ds-bot', version } })
    assert.equal(providersSupportEditor(await reading), version.startsWith('0.4.3'))
  }
})
test('模型保存绑定已读详情及revision，重复提交只发一次，完整回显作为新基线', async () => {
  const f = fixture(); const read = f.session.detail('relay')
  f.requests[0].resolve(detail()); await read
  await assert.rejects(f.session.save({ provider: 'other', revision: 3, patch: {} }))
  await assert.rejects(f.session.save({ provider: 'relay', revision: 2, patch: {} }))
  const body = { provider: 'relay', revision: 3, patch: { models: [...detail().models.user, { id: 'model-b' }] } }
  const save = f.session.save(body)
  await assert.rejects(f.session.save(body), { code: 'bot/busy' })
  body.patch.models[0].id = 'changed-locally'
  assert.equal(f.requests[1].payload.patch.models[0].id, 'model-a')
  f.requests[1].resolve(detail(4)); assert.equal((await save).revision, 4)
  assert.equal(f.ledger.blocked.size, 0)
  assert.equal(f.requests.length, 2)
})
test('断线后的迟到回执不回填，关闭再开仍需显式核对，读取核对不重发写入', async () => {
  const f = fixture(); const read = f.session.detail('relay'); f.requests[0].resolve(detail()); await read
  const save = f.session.save({ provider: 'relay', revision: 3, patch: { retryPolicy: null } })
  f.hide(); assert.equal(f.requests[1].signal.aborted, true)
  f.requests[1].resolve(detail(4)); await assert.rejects(save)
  const reopened = fixture(f.ledger)
  const next = reopened.session.detail('relay'); reopened.requests[0].resolve(detail(4)); await next
  await assert.rejects(reopened.session.save({ provider: 'relay', revision: 4, patch: {} }), { code: 'bot/stale' })
  const check = reopened.session.reconcile()
  reopened.requests[1].resolve(overview()); for (let turn = 0; turn < 8; turn++) await Promise.resolve()
  assert.equal(reopened.requests[2].endpoint, 'provider-detail')
  reopened.requests[2].resolve(detail(4)); await check
  assert.equal(f.ledger.blocked.size, 0)
  assert.equal(reopened.requests.some(row => row.endpoint === 'provider-save'), false)
})
test('拒绝、版本冲突与损坏回包均锁住原表单，禁止自动重试和降级旧保存接口', async () => {
  for (const code of ['bot/refused', 'bot/stale', 'broken', 'older']) {
    const f = fixture(); const read = f.session.detail('relay'); f.requests[0].resolve(detail()); await read
    const save = f.session.save({ provider: 'relay', revision: 3, patch: { models: null } })
    if (code === 'broken') f.requests[1].resolve({ id: 'relay' })
    else if (code === 'older') f.requests[1].resolve(detail(2))
    else f.requests[1].reject(Object.assign(new Error('拒绝或冲突'), { code }))
    await assert.rejects(save)
    await assert.rejects(f.session.save({ provider: 'relay', revision: 3, patch: {} }))
    assert.deepEqual(f.requests.map(row => row.endpoint), ['provider-detail', 'provider-save'])
    assert.ok(f.ledger.blocked.has('relay'))
  }
})
test('新增和删除沿官方协议确认目录变化，不把服务不可用回包当作删除成功', async () => {
  const f = fixture()
  const opening = f.session.detail('', { custom: true }); f.requests[0].resolve({ ...detail(), id: '', isNew: true }); await opening
  const adding = f.session.add({ provider: 'gateway', custom: true, models: [{ id: 'm' }], key: '' })
  assert.equal(f.requests[1].endpoint, 'provider-add')
  f.requests[1].resolve({ ...overview(), providers: [{ id: 'gateway', name: 'Gateway', editable: true, models: [{ id: 'm' }] }] }); await adding
  const reading = f.session.detail('gateway'); f.requests[2].resolve({ ...detail(), id: 'gateway' }); await reading
  const removing = f.session.remove('gateway')
  assert.equal(f.requests[3].endpoint, 'provider-remove')
  f.requests[3].resolve({ available: false })
  await assert.rejects(removing, { code: 'bot/outcome-unknown' })
  assert.ok(f.ledger.blocked.has('gateway'))
})
test('只读和隐藏页不发修改或探测，字段未获服务器声明不能提交', async () => {
  const f = fixture(); const read = f.session.detail('relay'); f.requests[0].resolve(detail()); await read
  await assert.rejects(f.session.save({ provider: 'relay', revision: 3, patch: { arbitrary: true } }))
  f.readOnly()
  await assert.rejects(f.session.save({ provider: 'relay', revision: 3, patch: { models: null } }))
  await assert.rejects(f.session.discover({ provider: 'relay' }))
  f.hide(); await assert.rejects(f.session.catalog())
  assert.equal(f.requests.length, 1)
})
