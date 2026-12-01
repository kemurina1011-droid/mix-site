import assert from 'node:assert/strict'
import test from 'node:test'
import { createHmac } from 'node:crypto'
import worker from '../cloudflare/mix-upload-api/worker.js'

const origin = 'https://kemurinabgm.com'
const env = {
  TURNSTILE_SECRET_KEY: 'test-site-secret',
  FORM_SESSION_SECRET: 'test-signing-secret',
  R2_ACCOUNT_ID: 'unit-test-account',
  R2_ACCESS_KEY_ID: 'test-access-key',
  R2_SECRET_ACCESS_KEY: 'test-r2-secret',
  R2_BUCKET_NAME: 'test-recordings',
  SUPABASE_URL: 'https://db.example.invalid',
  SUPABASE_SECRET_KEY: 'test-api-secret',
  MIX_MANAGER_USER_ID: '8d444108-e9f5-4fa3-a888-a393ac9e6e5b',
}
const requestId = 'bc5c9c27-4479-4cd8-a633-68c006c44729'
const token = (expiry) => {
  const body = Buffer.from(JSON.stringify({ version: 1, purpose: 'mix-request', requestId, issuedAt: expiry - 3600, expiresAt: expiry })).toString('base64url')
  return body + '.' + createHmac('sha256', env.FORM_SESSION_SECRET).update(body).digest('base64url')
}
const now = () => Math.floor(Date.now() / 1000)
const post = async (path, data, session = token(now() + 1800)) => worker.fetch(new Request(origin + path, {
  method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
  body: JSON.stringify({ requestId, ...data }),
}), env)
const gigabyte = 1024 ** 3
const fields = { clientName: '花/音：🎵', songTitle: '夜の曲?「光」', requestType: 'full', paymentMethod: 'bank' }

test('Worker accepts X, email and both, rejects neither, and verifies the source before saving', async t => {
  const inserts = []
  const uploaded = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'HEAD') {
      const key = decodeURIComponent(new URL(url).pathname)
      assert.equal(new URL(url).searchParams.get('X-Amz-SignedHeaders'), 'host')
      return uploaded.includes(key) ? new Response(null, { headers: { 'Content-Length': '8' } }) : new Response(null, { status: 404 })
    }
    assert.equal(url, env.SUPABASE_URL + '/rest/v1/projects')
    inserts.push(JSON.parse(options.body))
    return Response.json([], { status: 201 })
  })
  for (const contact of [{ xAccount: '@sample' }, { email: 'test@example.invalid' }, { email: 'test@example.invalid', xAccount: '@sample' }]) {
    const response = await post('/submit-project', { ...fields, ...contact, externalAudioUrl: 'https://example.invalid/audio' })
    assert.equal(response.status, 201)
    assert.equal((await response.json()).requestId, requestId)
  }
  assert.match(inserts[2].contact, /X: @sample.*Email: test@example.invalid/)
  assert.equal(inserts[2].song_title, fields.songTitle)
  assert.equal(inserts[2].client_name, fields.clientName)
  assert.equal((await post('/submit-project', { ...fields, externalAudioUrl: 'https://example.invalid/audio' })).status, 400)
  assert.equal((await post('/submit-project', { ...fields, xAccount: '@sample' })).status, 400)

  const oldKey = 'requests/' + requestId + '/old-uuid-recording.wav'
  const file = { originalFileName: '夜の曲.wav', objectKey: oldKey, fileSize: 8, contentType: 'audio/wav' }
  const request = { ...fields, email: 'test@example.invalid', xAccount: '@sample', uploadedFiles: [file] }
  assert.equal((await post('/submit-project', request)).status, 400)
  assert.equal(inserts.length, 3)
  uploaded.push('/' + env.R2_BUCKET_NAME + '/' + oldKey)
  assert.equal((await post('/submit-project', request)).status, 201)
  assert.ok(inserts[3].memo.includes(oldKey))
})

test('presigns 1 GB, keeps human-readable names, avoids conflicts and bounds UTF-8 keys', async () => {
  const input = { ...fields, clientName: '花/音:*name', songTitle: '朝 の\\曲?', fileName: '主旋律?01.wav', fileSize: gigabyte, contentType: 'audio/wav' }
  const first = await post('/presign', input)
  assert.equal(first.status, 200)
  const object = await first.json()
  const second = await (await post('/presign', input)).json()
  assert.ok(object.objectKey.startsWith('requests/' + requestId + '/花_音_name_朝_の_曲_主旋律_01_'))
  assert.notEqual(object.objectKey, second.objectKey)
  assert.equal(object.originalFileName, input.fileName)
  assert.match(decodeURIComponent(new URL(object.uploadUrl).pathname), /花_音_name_朝_の_曲_主旋律_01_/)
  assert.equal((await post('/presign', { ...input, fileSize: gigabyte + 1 })).status, 400)
  const long = await (await post('/presign', {
    ...input, fileName: '音'.repeat(400) + '.WAV', clientName: '活動'.repeat(400), songTitle: '曲'.repeat(400),
  })).json()
  assert.ok(Buffer.byteLength(long.objectKey) <= 600)
  assert.ok(long.objectKey.endsWith('.wav'))
  const ascii = await (await post('/presign', { ...input, clientName: 'Artist', songTitle: 'Song', fileName: 'Vocal01.wav' })).json()
  assert.ok(ascii.objectKey.includes('/Artist_Song_Vocal01_'))
})

test('a fresh Turnstile verification renews a recent expired session with the same request ID', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, action: 'mix_request', hostname: 'kemurinabgm.com' }))
  const expired = token(now() - 30)
  assert.equal((await post('/presign', {}, expired)).status, 401)
  const renewal = await post('/create-form-session', { turnstileToken: 'test', previousSessionToken: expired })
  assert.equal(renewal.status, 201)
  const session = await renewal.json()
  assert.equal(session.requestId, requestId)
  assert.notEqual(session.sessionToken, expired)
  const tooOld = await post('/create-form-session', { turnstileToken: 'test', previousSessionToken: token(now() - 90000) })
  assert.equal(tooOld.status, 403)
})
