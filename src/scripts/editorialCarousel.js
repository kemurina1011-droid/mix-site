export function initEditorialCarousels() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  for (const carousel of document.querySelectorAll('[data-carousel]')) {
    const track = carousel.querySelector('[data-carousel-track]')
    const slides = Array.from(track.children)
    const previous = carousel.querySelector('[data-carousel-prev]')
    const next = carousel.querySelector('[data-carousel-next]')
    const progress = carousel.querySelector('[data-carousel-progress]')
    if (slides.length < 2) continue

    let active = 0
    let destination = null
    let frame = 0
    let settle = 0
    const offset = slide => slide.offsetLeft - slides[0].offsetLeft

    function syncControls() {
      active = slides.reduce((nearest, slide, index) =>
        Math.abs(offset(slide) - track.scrollLeft) < Math.abs(offset(slides[nearest]) - track.scrollLeft)
          ? index : nearest, 0)
      if (destination === active && Math.abs(offset(slides[active]) - track.scrollLeft) < 2) destination = null
      const step = offset(slides[1])
      slides.forEach((slide, index) => {
        const relative = step ? Math.max(-1, Math.min(1, (offset(slide) - track.scrollLeft) / step)) : 0
        const distance = Math.abs(relative)
        slide.style.setProperty('--slide-turn', (-relative * 26) + 'deg')
        slide.style.setProperty('--slide-scale', 1 - distance * .17)
        slide.style.setProperty('--slide-opacity', 1 - distance * .55)
        slide.toggleAttribute('data-carousel-active', index === active)
      })
      const position = destination ?? active
      previous.disabled = position === 0
      next.disabled = position === slides.length - 1
      const label = (active + 1) + ' / ' + slides.length
      if (progress.textContent !== label) progress.textContent = label
      progress.style.setProperty('--carousel-progress', (active + 1) / slides.length)
    }

    function move(index) {
      destination = Math.max(0, Math.min(index, slides.length - 1))
      track.scrollTo({ left: offset(slides[destination]), behavior: reducedMotion.matches ? 'auto' : 'smooth' })
      syncControls()
    }

    previous.addEventListener('click', () => move((destination ?? active) - 1))
    next.addEventListener('click', () => move((destination ?? active) + 1))
    track.addEventListener('keydown', event => {
      if (event.target !== track) return
      const index = destination ?? active
      const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: slides.length - 1 }[event.key]
      if (target === undefined) return
      event.preventDefault()
      move(target)
    })
    track.addEventListener('scroll', () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; syncControls() })
      clearTimeout(settle)
      settle = setTimeout(() => { destination = null; syncControls() }, 160)
    }, { passive: true })
    if ('ResizeObserver' in window) new ResizeObserver(syncControls).observe(track)

    carousel.querySelector('[data-carousel-controls]').hidden = false
    syncControls()
  }
}