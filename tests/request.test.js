import assert from 'node:assert/strict'
import test from 'node:test'
import { apiResult, audioError, contactError } from '../src/scripts/requestValidation.js'
import { presentIntakeStatus } from '../src/scripts/intakeStatus.js'

test('X only, email only and both pass, empty contact fails', () => {
  assert.equal(contactError('', '@sample'), '')
  assert.equal(contactError('test@example.invalid', ''), '')
  assert.equal(contactError('test@example.invalid', '@sample'), '')
  assert.match(contactError(' ', '　'), /メールアドレス/)
})

test('accepts either uploaded files or URL and flags unfinished uploads', () => {
  assert.equal(audioError('', 2, 2), '')
  assert.equal(audioError('https://example.invalid/demo', 0, 0), '')
  assert.match(audioError('https://example.invalid/demo', 2, 1), /アップロード/)
  assert.match(audioError('', 0, 0), /外部音源URL/)
})

test('requires explicit confirmation from the Worker', async () => {
  await assert.rejects(apiResult(Response.json({ success: false, error: '登録失敗' }), 'fallback'), /登録失敗/)
  await assert.rejects(apiResult(new Response('<html>'), 'fallback'), /fallback/)
  const receipt = { success: true, requestId: 'receipt' }
  assert.deepEqual(await apiResult(Response.json(receipt), 'fallback'), receipt)
})

test('uses published status and lead time with a numeric fallback', () => {
  const data = { status: 'busy', status_message: '残り2枠', delivery_min_days: 9, delivery_max_days: 16 }
  assert.deepEqual(presentIntakeStatus(data), { status: '混雑中', message: '残り2枠', delivery: '9日〜16日程度' })
  assert.equal(presentIntakeStatus({ ...data, delivery_message: '2週間前後' }).delivery, '2週間前後')
  assert.throws(() => presentIntakeStatus({ ...data, delivery_max_days: 1 }))
})
