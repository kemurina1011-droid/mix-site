const EDGE_TOLERANCE = 24
const WHEEL_GAP = 160
const TRANSITION_WINDOW = 560

export function sectionWheelDestination(starts, position, viewport, direction) {
  const index = starts.findLastIndex(top => top <= position + EDGE_TOLERANCE)
  if (index < 0) return null

  if (direction > 0) {
    const next = starts[index + 1]
    return next !== undefined && next <= position + viewport + EDGE_TOLERANCE ? next : null
  }

  const previous = starts[index - 1]
  return previous !== undefined && position <= starts[index] + EDGE_TOLERANCE ? previous : null
}

export function initEditorialMotion() {
  const header = document.querySelector('.editorial-page .site-header')
  if (header && 'ResizeObserver' in window) {
    const syncHeader = () => document.documentElement.style.setProperty('--site-header-height', header.offsetHeight + 'px')
    new ResizeObserver(syncHeader).observe(header)
    syncHeader()
  }
  if ('IntersectionObserver' in window) {
    const textObserver = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        target.classList.add('motion-entered')
        textObserver.unobserve(target)
      }
    }, { rootMargin: '0px 0px 3% 0px' })

    document.querySelectorAll('[data-motion-text]').forEach(text => textObserver.observe(text))
  }

  const desktop = window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)')
  const sections = [...document.querySelectorAll('.editorial-page main > section, .editorial-page > footer')]
  let lastWheel = -Infinity
  let lastDirection = 0
  let lockedUntil = 0
  let movedThisGesture = false

  function handleWheel(event) {
    const { deltaX, deltaY, target } = event
    if (!event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
      Math.abs(deltaY) <= Math.abs(deltaX) || Math.abs(deltaY) < 1 ||
      document.activeElement?.matches('input, select, textarea, [contenteditable]') ||
      target?.closest?.('form, [contenteditable], details[open], .intake-dock, iframe')) return

    const direction = Math.sign(deltaY)
    const now = performance.now()
    if (now - lastWheel > WHEEL_GAP || direction !== lastDirection) movedThisGesture = false
    lastWheel = now
    lastDirection = direction

    if (now < lockedUntil || movedThisGesture) {
      event.preventDefault()
      return
    }

    const position = window.scrollY
    const viewport = document.documentElement.clientHeight
    const maxScroll = document.documentElement.scrollHeight - viewport
    const starts = [...new Set([0, ...sections.slice(1).map(section =>
      Math.min(maxScroll, Math.round(section.getBoundingClientRect().top + position - (header?.offsetHeight ?? 0)))
    )])]
    const next = sectionWheelDestination(starts, position, viewport, direction)
    if (next === null) return

    event.preventDefault()
    movedThisGesture = true
    lockedUntil = now + TRANSITION_WINDOW
    window.scrollTo({ top: next, behavior: 'smooth' })
  }

  function syncWheel() {
    if (desktop.matches) window.addEventListener('wheel', handleWheel, { passive: false })
    else {
      window.removeEventListener('wheel', handleWheel)
      lockedUntil = 0
      movedThisGesture = false
    }
  }

  desktop.addEventListener('change', syncWheel)
  syncWheel()
}