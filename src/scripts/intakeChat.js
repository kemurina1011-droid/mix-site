import { getActiveDiscounts } from '../data/discounts.js'
import { getActivePricing } from '../data/pricing.js'
import { getActiveServices } from '../data/services.js'

export const questionLimit = 200

const pricing = getActivePricing()
const discounts = getActiveDiscounts()
const services = getActiveServices()
export const intakeContact = { label: 'XでKemurinaに相談', href: 'https://x.com/Kemurina_BGM' }
const fallback = {
  text: '公開情報だけではこの質問にお答えできません。XからKemurinaに直接ご相談ください。',
  links: [intakeContact],
}

const pricePlans = {
  first: /初回|初めて|はじめて/,
  short: /short|ショート|短尺/,
  'one-chorus': /ワンコーラス|1コーラス|onechorus/,
  full: /full|フル(?:コーラス|尺)?|全部歌う/,
}

const discountTypes = {
  'flexible-delivery': /納期(?:を)?お?任せ|納期おまかせ/,
  'bank-transfer': /銀行振込|振込割/,
  'no-correction': /補正(?:が)?不要|補正なし/,
  repeat: /継続|リピート|3回目/,
  referral: /紹介/,
}

const uploadLimits = /容量|何(?:個|本|点|ファイル)|何gb|\d+(?:\.\d+)?(?:gb|mb)|サイズ|上限|制限|形式|拡張子|大容量/
const uploadFormat = /wav|mp3|flac|aiff?|zip|m4a|ogg|aac|mp4|wma/
const urgency = /お?急ぎ|特急|今日中|明日(?:中|まで)|翌日|今週(?:中|まで)|最短|至急|即日|指定納期|納期指定|確約|間に合|\d+(?:日|週間|時間)以内|\d+月\d+日|\d+\/\d+/
const needsPersonalHelp = /見積|みつもり|請求|領収書|キャンセル|返金|支払[いっ]?済|入金済|進捗|まだ届|返信(?:が)?来|返事(?:が)?来|変更したい|差し替え|依頼(?:中|済|した(?!い)|しました|している)|受付番号|依頼番号|私の(?:依頼|曲|音源)|(?:この|今の|自分の)(?:曲|音源|案件)|\d+曲|具体的な(?:金額|納期)|パスワード|apiキー|秘密情報|個人情報/

function priceAnswer(question) {
  const matches = pricing.filter(plan => pricePlans[plan.id]?.test(question))
  const amounts = (matches.length ? matches : pricing).map(plan => `${plan.title} ${plan.priceLabel}${plan.suffix}`)
  return `掲載料金は${amounts.join('、')}です。内容や作業量により追加料金が発生する場合があります。`
}

function discountAnswer(question) {
  if (/併用|同時|組み合わせ/.test(question)) {
    return '割引の併用はできません。ご希望の割引は、ご相談・お見積り時に事前にお知らせください。'
  }
  const matches = discounts.filter(discount => discountTypes[discount.id]?.test(question))
  if (matches.length) {
    return matches.map(discount => `${discount.title} ${discount.amountLabel}。${discount.note}`).join('\n') + '\n適用条件は割引欄をご確認ください。'
  }
  return `掲載中の割引は${discounts.map(discount => `${discount.title} ${discount.amountLabel}`).join('、')}です。適用条件は割引欄をご確認ください。`
}

function serviceAnswer(question) {
  const matches = services.filter(service => question.includes(normalize(service.title)) ||
    (service.id === 'harmony' && /ハモリ|はもり|コーラス生成/.test(question)) ||
    (service.id === 'noise' && /ノイズ|雑音/.test(question)))
  return matches.length
    ? matches.map(service => `${service.title}。${service.description}${service.note}`).join('\n')
    : `${services.map(service => service.title).join('、')}に対応しています。`
}

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
}

export function answerIntakeQuestion(input, { live, sources = {} } = {}) {
  const question = normalize(input.slice(0, questionLimit))
  if (needsPersonalHelp.test(question) || /問い合わせ|問合せ|相談したい|直接連絡|dm|(?:マスタリング|補正|ハモリ生成|ノイズ処理)(?:だけ|のみ)/.test(question)) return fallback

  const answers = []
  const links = []
  const add = (text, label, href) => {
    answers.push(text)
    links.push({ label, href })
  }

  const contactDetails = /連絡先|メール|メアド|xアカウント|xだけ|xのみ/.test(question)
  if (!contactDetails && /受付中|受付状況|受付して|受付は|受付け|空き|空いて|依頼できる|依頼できます|依頼可能|今頼め|満員|何枠/.test(question)) {
    const text = live
      ? `現在は「${live.status}」です。${live.message ? ` ${live.message}` : ''}`
      : '最新の受付状況を確認できません。Xから直接ご確認ください。'
    if (live) answers.push(text)
    else add(text, intakeContact.label, intakeContact.href)
  }

  const deliveryQuestion = question.replace(/納期(?:を)?(?:お任せ|おまかせ)/g, '')
  if (urgency.test(deliveryQuestion)) {
    add('お急ぎ対応や納期の指定は事前相談が必要です。ご希望の日付をXでお知らせください。', intakeContact.label, intakeContact.href)
  } else if (/納期|リードタイム|何日|何週間|いつ頃|第一稿|初稿|納品まで|どのくらい.*かか/.test(deliveryQuestion)) {
    const timing = live?.delivery
      ? `現在の第一稿の目安は${live.delivery}です。`
      : `${sources.standardDelivery ? `第一稿の通常の目安は${sources.standardDelivery}です。` : ''}最新の目安は確認できません。`
    add(`${timing} ご依頼内容や受付状況によって前後します。`, '納期のご案内', '#delivery')
  }

  const asksDiscount = /割引|安く|クーポン|併用|納期(?:を)?(?:お任せ|おまかせ)|補正不要/.test(question)
  if (asksDiscount) add(discountAnswer(question), '割引のご案内', '#discount')
  const asksHarmonyPrice = /ハモリ|はもり/.test(question) && /別料金|追加料金|オプション|込み|含ま/.test(question)
  if (asksHarmonyPrice && sources.included) add(sources.included, '料金表', '#price')
  if (/料金|値段|価格|いくら|費用|相場|金額/.test(question) ||
      (!asksDiscount && Object.values(pricePlans).some(pattern => pattern.test(question)))) {
    if (!asksHarmonyPrice || !sources.included) add(priceAnswer(question), '料金表', '#price')
  }

  if (/支払|決済|払え|paypay|applepay|googlepay|クレジット|カード|銀行振込/.test(question) && !asksDiscount) {
    const text = sources.payments
      ? `${sources.payments}に対応しています。`
      : 'お支払い方法は依頼フォームで確認できます。'
    add(text, '依頼フォーム', '#contact')
  }

  if (uploadFormat.test(question) || (/音源|ファイル|添付|アップロード/.test(question) && uploadLimits.test(question))) {
    const mentionsOtherFormat = /m4a|ogg|aac|mp4|wma/.test(question)
    const text = [mentionsOtherFormat ? 'その形式は掲載されている対応形式に含まれません。個別の対応はXからご相談ください。' : '', sources.upload].filter(Boolean).join('\n')
    add(text || '対応形式と容量の上限は依頼フォームで確認できます。', '音源提出欄', '#contact')
    if (mentionsOtherFormat) links.push(intakeContact)
  } else if (contactDetails || /依頼方法|依頼したい|依頼の仕方|どう(?:やって|すれば).*依頼|頼むには|フォーム|申し込|アップロード|(?:音源|録音).*?(?:送|提出)|添付|共有url|外部url/.test(question)) {
    add('依頼フォームに活動名と連絡先（Xまたはメール。両方でも可）を入力し、音源をアップロードするか、外部音源の共有URLを入力してください。', '依頼フォーム', '#contact')
  }

  if (/無料修正|修正(?:は|って|回数|でき|何回)|リテイク|修正の/.test(question)) {
    add(sources.revisions || '修正回数と追加作業の条件は規約で確認できます。', '規約・注意事項', '#terms')
  } else if (/規約|注意事項|実績掲載|実績.*公開|掲載(?:する|され|不可)/.test(question)) {
    add('ご依頼前に規約・注意事項をご確認ください。実績としての掲載可否は事前に確認します。', '規約・注意事項', '#terms')
  }

  if (/何が含|何をして|何をや|作業内容|サービス|ミックス|ハモリ|ピッチ|タイミング|ノイズ|マスタリング|mixの内容/.test(question) || /^mix(?:とは|って|について)?[?。!]*$/.test(question)) {
    add(serviceAnswer(question), 'MIXのサービス内容', '#service')
  }
  if (/サンプル|実績|仕上がり例|聞き比べ|beforeafter/.test(question) && !/掲載|実績.*公開/.test(question)) {
    add('公開できる制作実績と、補正・バランス調整のBefore / Afterを掲載しています。', '制作実績', '#works')
  }

  if (!answers.length || answers.length > 3) return fallback
  return { text: answers.join('\n\n'), links: links.filter((link, index) => links.findIndex(item => item.href === link.href) === index) }
}

export function createQuestionLimiter() {
  const accepted = []
  const windowMs = 20_000
  return (now = Date.now()) => {
    while (accepted.length && now - accepted[0] >= windowMs) accepted.shift()
    if (accepted.length === 5) return Math.ceil((accepted[0] + windowMs - now) / 1000)
    accepted.push(now)
    return 0
  }
}
