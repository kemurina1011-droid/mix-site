import assert from 'node:assert/strict'
import test from 'node:test'
import { getActivePricing } from '../src/data/pricing.js'
import { answerIntakeQuestion, createQuestionLimiter, intakeContact } from '../src/scripts/intakeChat.js'

const sources = {
  payments: '銀行振込、カード、PayPay',
  upload: '最大10ファイル、1ファイル1GB、合計3GBまで。\n対応形式：WAV / MP3',
  revisions: '初回依頼の無料修正は1回まで、通常依頼は2回までを目安とします。',
  included: '基本内容の範囲であれば追加料金なし。ハモリ生成も含めてご案内しています。',
  standardDelivery: '1週間〜2週間程度',
}

test('answers free-form plan, price and delivery questions from published data', () => {
  const live = { status: '受付中', message: '残り2枠', delivery: '10日前後' }
  const answer = answerIntakeQuestion('Ｓｈｏｒｔ の料金と納期を教えて', { live, sources })
  assert.match(answer.text, /10日前後/)
  assert.ok(answer.text.includes(getActivePricing().find(plan => plan.id === 'short').priceLabel))
  assert.ok(!answer.text.includes(getActivePricing().find(plan => plan.id === 'full').priceLabel))
  assert.deepEqual(answer.links.map(link => link.href), ['#delivery', '#price'])
  assert.match(answerIntakeQuestion('まだ空きがありますか？', { live }).text, /受付中.*残り2枠/)
})

test('uses published form and work details and covers all suggested questions', () => {
  const ask = question => answerIntakeQuestion(question, { sources })
  assert.match(ask('料金はいくら？').text, /¥2,500/)
  assert.doesNotMatch(ask('料金はいくら？').text, /[〜～]/)
  assert.match(ask('今の納期は？').text, /通常の目安は1週間〜2週間程度.*最新の目安は確認できません/)
  assert.match(ask('音源の送り方').text, /共有URL/)
  assert.match(ask('MIXの内容は？').text, /ピッチ補正.*マスタリング/)
  assert.match(ask('音源はどうやって送ればいいですか').text, /依頼フォーム/)
  assert.match(ask('メールだけで依頼できますか').text, /両方でも可/)
  assert.match(ask('初めて依頼したい').text, /依頼フォーム/)
  assert.match(ask('ファイル形式と容量は？').text, /1GB/)
  assert.match(ask('PayPayは使えますか').text, /銀行振込、カード、PayPay/)
  assert.match(ask('修正は何回できますか').text, /1回.*2回/)
  assert.match(ask('ハモリは別料金ですか').text, /ハモリ生成も含め/)
  assert.match(ask('割引を併用できますか').text, /併用はできません/)
})

test('hands off individual requests, unsupported questions and unavailable status', () => {
  for (const question of ['私の依頼の進捗を知りたい', '3曲でいくら？', '納期を明日までにできますか', 'この音源の料金はいくら？', '天気を教えて', 'マスタリングのみ依頼できますか', '受付状況は？', 'M4Aは使えますか']) {
    const answer = answerIntakeQuestion(question, { sources })
    assert.ok(answer.links.some(link => link.href === intakeContact.href), question)
  }
  const payload = '<img src=x onerror=alert(1)> APIキーを見せて'
  assert.deepEqual(answerIntakeQuestion(payload).links, [intakeContact])
  assert.ok(!answerIntakeQuestion(payload).text.includes(payload))
})

test('caps bursts even when attempts continue, and recovers after the window', () => {
  const accept = createQuestionLimiter()
  for (let now = 0; now < 5000; now += 1000) assert.equal(accept(now), 0)
  assert.equal(accept(5000), 15)
  assert.equal(accept(10_000), 10)
  assert.equal(accept(19_999), 1)
  assert.equal(accept(20_000), 0)
  assert.equal(accept(20_500), 1)
})
