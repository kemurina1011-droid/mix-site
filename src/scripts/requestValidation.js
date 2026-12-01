export const contactRequired = 'Xアカウントまたはメールアドレスのどちらか一方を入力してください。'

export function contactError(email, xAccount) {
  return email.trim() || xAccount.trim() ? '' : contactRequired
}

export function audioError(externalUrl, selectedCount, uploadedCount) {
  if (selectedCount && selectedCount !== uploadedCount) {
    return '選択したファイルのアップロードを完了してから、依頼内容を送信してください。'
  }
  return externalUrl.trim() || uploadedCount ? '' : '音源ファイルまたは外部音源URLを提出してください。'
}

export async function apiResult(response, fallback) {
  const data = await response.json().catch(() => null)
  if (response.ok && data?.success === true) return data
  const detail = data?.error || data?.message
  throw new Error(typeof detail === 'string' && detail.length <= 220 ? detail : fallback)
}
