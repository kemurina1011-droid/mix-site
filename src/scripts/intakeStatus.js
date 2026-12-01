const statusLabels = {
  accepting: '受付中',
  busy: '混雑中',
  full: '只今満員です',
}

export function presentIntakeStatus(data) {
  const status = Object.hasOwn(statusLabels, data?.status) && statusLabels[data.status]
  const min = data?.delivery_min_days
  const max = data?.delivery_max_days
  if (!status || !Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 365) {
    throw new Error('Invalid intake status')
  }
  return {
    status,
    message: typeof data.status_message === 'string' ? data.status_message.trim() : '',
    delivery: typeof data.delivery_message === 'string' && data.delivery_message.trim()
      || (min === max ? min + '日程度' : min + '日〜' + max + '日程度'),
  }
}

export async function updateIntakeStatus() {
  try {
    const response = await fetch('https://mix-manager-app.pages.dev/api/intake-status', {
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return
    const { status, message, delivery } = presentIntakeStatus(await response.json())
    const fields = { status, message, delivery }
    for (const [name, value] of Object.entries(fields)) {
      document.querySelectorAll('[data-intake="' + name + '"]').forEach(element => {
        element.textContent = value
        if (name === 'message') element.hidden = !value
      })
    }
    document.querySelectorAll('[data-intake-title]').forEach(element => {
      element.textContent = '現在の目安納期'
    })
  } catch {
    // Keep the standard lead time and the contact link when the live status is unavailable.
  }
}
