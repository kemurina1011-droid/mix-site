const MOTION_LENGTH = 4300
const TAU = Math.PI * 2

function signal(context, width, height, phase) {
  const stroke = context.createLinearGradient(0, 0, width, 0)
  stroke.addColorStop(0, '#9f846708')
  stroke.addColorStop(.24, '#bd9b76b0')
  stroke.addColorStop(.56, '#f0d8b6')
  stroke.addColorStop(.81, '#ad8968a0')
  stroke.addColorStop(1, '#98775708')
  context.strokeStyle = stroke

  for (let line = 0; line < 25; line++) {
    const layer = (line - 12) / 12
    context.globalAlpha = line === 12 ? .94 : .41 - Math.abs(layer) * .17
    context.lineWidth = line === 12 ? 1.55 : .83
    context.beginPath()
    for (let point = 0; point <= 100; point++) {
      const position = point / 100
      const envelope = Math.sin(Math.PI * position) ** 1.35
      const first = Math.sin(position * TAU * 1.46 - phase * .85 + layer * .54)
      const second = Math.sin(position * TAU * 2.55 + phase * .72 + layer * .86)
      const spread = layer * (.088 + .029 * Math.cos(position * TAU - phase))
      const x = width * (.035 + .93 * position)
      const y = height * (.51 + envelope * (.15 * first + .072 * second + spread) + layer * .036)
      if (point === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.stroke()
  }
  context.globalAlpha = 1
}

function orbit(context, width, height, phase) {
  const radius = Math.min(width * .30, height * .43)
  const centerX = width * .50
  const centerY = height * .50
  const stroke = context.createLinearGradient(centerX - radius, 0, centerX + radius, height)
  stroke.addColorStop(0, '#9f7c5560')
  stroke.addColorStop(.5, '#e9d0a4')
  stroke.addColorStop(1, '#86674960')
  context.strokeStyle = stroke
  context.fillStyle = '#ecd4ad'

  for (let ring = 0; ring < 16; ring++) {
    const widthScale = .60 + ring * .024
    const angle = -.72 + ring * .093 + Math.sin(phase * .65) * .19
    const tilt = .37 + ring * .006
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    context.beginPath()
    for (let point = 0; point <= 80; point++) {
      const radians = TAU * point / 80
      const ripple = 1 + .088 * Math.sin(radians * 3 + phase - ring * .18)
      const x = Math.cos(radians) * radius * widthScale * ripple
      const y = Math.sin(radians) * radius * tilt * ripple
      const screenX = centerX + x * cos - y * sin
      const screenY = centerY + x * sin + y * cos
      if (point === 0) context.moveTo(screenX, screenY)
      else context.lineTo(screenX, screenY)
    }
    context.closePath()
    context.globalAlpha = .32 + ring * .019
    context.lineWidth = ring % 5 === 0 ? 1.3 : .82
    context.stroke()
  }

  context.globalAlpha = .85
  context.beginPath()
  context.arc(centerX + radius * .70 * Math.cos(phase * 1.08), centerY + radius * .36 * Math.sin(phase * 1.08), 2.3, 0, TAU)
  context.fill()
  context.globalAlpha = 1
}

export function initListeningArtwork() {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  for (const canvas of document.querySelectorAll('[data-listening-artwork]')) {
    const context = canvas.getContext('2d')
    if (!context) continue
    const draw = canvas.dataset.listeningArtwork === 'orbit' ? orbit : signal
    let visible = false
    let frameId = 0
    let phase = 0
    let start = 0
    let last = 0

    function render() {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (!width || !height) return
      const ratio = Math.min(devicePixelRatio || 1, 2)
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      draw(context, width, height, phase)
      canvas.dataset.artworkReady = ''
    }

    function stop() {
      cancelAnimationFrame(frameId)
      frameId = 0
    }

    function animate(now) {
      const age = now - start
      const ease = Math.min(1, (MOTION_LENGTH - age) / 950)
      phase += Math.min(50, now - last) * Math.max(0, ease) / 1110
      last = now
      render()
      if (age < MOTION_LENGTH) frameId = requestAnimationFrame(animate)
      else frameId = 0
    }

    function play() {
      if (!visible || reducedMotion.matches || frameId) return
      start = performance.now()
      last = start
      frameId = requestAnimationFrame(animate)
    }

    render()
    if ('ResizeObserver' in window) new ResizeObserver(render).observe(canvas)
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
        if (visible) play()
        else stop()
      }, { threshold: .25 }).observe(canvas)
    }
    canvas.closest('a').addEventListener('pointerenter', play)
    canvas.closest('a').addEventListener('focus', play)
    reducedMotion.addEventListener('change', () => {
      if (reducedMotion.matches) stop()
      else play()
    })
  }
}