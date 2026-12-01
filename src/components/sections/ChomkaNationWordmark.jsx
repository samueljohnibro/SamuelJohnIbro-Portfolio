import { useEffect, useRef, useState } from 'react'

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

/**
 * Compute tight content bounding box from RGBA pixel buffer,
 * ignoring near-black JPEG background noise.
 */
function findContentBounds(data, width, height) {
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x * 4
      const r = data[idx]
      const g = data[idx + 1]
      const b = data[idx + 2]
      const a = data[idx + 3]
      if (a > 24 && (r > 32 || g > 32 || b > 32)) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height }
  }

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  }
}

/**
 * Sample the loaded logo pixels into a regular halftone dot matrix
 * scaled to the current container width.
 */
function buildParticleGrid(source, containerWidth) {
  const { data, imgWidth, imgHeight, bounds } = source
  const padX = clamp(containerWidth * 0.012, 4, 16)
  const drawWidth = Math.max(200, containerWidth - padX * 2)
  const drawHeight = drawWidth * (bounds.height / bounds.width)

  // Extra transparent headroom above & below so scattered dots never clip at canvas edges.
  const padTop = clamp(drawHeight * 0.24, 22, 66)
  const padBottom = clamp(drawHeight * 0.16, 16, 42)
  const canvasWidth = containerWidth
  const canvasHeight = Math.ceil(drawHeight + padTop + padBottom)

  const step = clamp(drawWidth / 285, 1.65, 4.35)
  const cols = Math.max(40, Math.floor(drawWidth / step))
  const rows = Math.max(12, Math.floor(drawHeight / step))
  const cellW = bounds.width / cols
  const cellH = bounds.height / rows
  const offsetX = (canvasWidth - cols * step) * 0.5 + step * 0.5
  const offsetY = padTop + step * 0.5

  const particles = []

  for (let row = 0; row < rows; row += 1) {
    const sy0 = clamp(Math.floor(bounds.y + row * cellH), 0, imgHeight - 1)
    const sy1 = clamp(Math.ceil(bounds.y + (row + 1) * cellH), sy0 + 1, imgHeight)

    for (let col = 0; col < cols; col += 1) {
      const sx0 = clamp(Math.floor(bounds.x + col * cellW), 0, imgWidth - 1)
      const sx1 = clamp(Math.ceil(bounds.x + (col + 1) * cellW), sx0 + 1, imgWidth)

      let sumIntensity = 0
      let peakIntensity = 0
      let crimsonHits = 0
      let totalPixels = 0

      for (let py = sy0; py < sy1; py += 1) {
        const rowBase = py * imgWidth * 4
        for (let px = sx0; px < sx1; px += 1) {
          const idx = rowBase + px * 4
          const r = data[idx]
          const g = data[idx + 1]
          const b = data[idx + 2]
          const alpha = data[idx + 3] / 255
          if (alpha <= 0.05) {
            totalPixels += 1
            continue
          }

          // Detect crimson divider blade (high red, suppressed green/blue) vs white artwork.
          const isRedPixel = r > 58 && r > g * 2.1 && r > b * 1.55
          const intensity = isRedPixel
            ? r * 1.35 * alpha
            : Math.max(r, g, b) * alpha

          if (isRedPixel) {
            crimsonHits += 1
          }

          sumIntensity += intensity
          if (intensity > peakIntensity) {
            peakIntensity = intensity
          }
          totalPixels += 1
        }
      }

      if (totalPixels === 0) continue

      const avgIntensity = sumIntensity / totalPixels
      const blended = (avgIntensity * 0.68 + peakIntensity * 0.32) / 255
      const coverage = clamp(blended, 0, 1)

      if (coverage < 0.24) continue

      const ox = offsetX + col * step
      const oy = offsetY + row * step
      const isCrimson = crimsonHits > 0 && crimsonHits >= totalPixels * 0.18
      const baseRadius = clamp(
        step * 0.37 * (0.56 + 0.44 * coverage),
        0.66,
        1.95
      )

      // Deterministic slight organic variance per dot for natural fluid splashes on hover.
      const hash = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453
      const frac = hash - Math.floor(hash)

      particles.push({
        ox,
        oy,
        x: ox,
        y: oy,
        vx: 0,
        vy: 0,
        r: baseRadius,
        isCrimson,
        seed: 0.86 + frac * 0.32,
      })
    }
  }

  return {
    particles,
    canvasWidth,
    canvasHeight,
    drawWidth,
    drawHeight,
    padTop,
    padBottom,
  }
}

export function ChomkaNationWordmark() {
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const sourceRef = useRef(null)
  const layoutRef = useRef({
    particles: [],
    canvasWidth: 0,
    canvasHeight: 0,
    drawWidth: 0,
    drawHeight: 0,
    padTop: 0,
    padBottom: 0,
  })
  const pointerRef = useRef({
    x: -9999,
    y: -9999,
    prevX: -9999,
    prevY: -9999,
    vx: 0,
    vy: 0,
    active: false,
    touchTimer: null,
  })
  const [imageFailed, setImageFailed] = useState(false)

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return undefined

    let ctx = null
    try {
      ctx = canvas.getContext('2d', { alpha: true })
    } catch {
      ctx = null
    }
    if (!ctx) return undefined

    let isDisposed = false
    let rafId = null
    let lastTime = 0

    const drawFrame = () => {
      const { particles, canvasWidth, canvasHeight } = layoutRef.current
      if (!canvasWidth || !canvasHeight) return

      ctx.clearRect(0, 0, canvasWidth, canvasHeight)
      if (particles.length === 0) return

      // Batch resting white particles into 1 fill call & resting crimson into 1 fill call
      // for effortless 120fps performance even across thousands of halftone dots.
      const moving = []

      ctx.beginPath()
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]
        const dx = p.x - p.ox
        const dy = p.y - p.oy
        const distSq = dx * dx + dy * dy
        if (distSq > 0.12) {
          moving.push(p)
        } else if (!p.isCrimson) {
          ctx.moveTo(p.x + p.r, p.y)
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        }
      }
      ctx.fillStyle = '#f5f5f5'
      ctx.fill()

      // Batch resting crimson divider dots
      ctx.beginPath()
      let hasRestingCrimson = false
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]
        if (!p.isCrimson) continue
        const dx = p.x - p.ox
        const dy = p.y - p.oy
        if (dx * dx + dy * dy <= 0.12) {
          hasRestingCrimson = true
          ctx.moveTo(p.x + p.r, p.y)
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        }
      }
      if (hasRestingCrimson) {
        ctx.fillStyle = '#b9223e'
        ctx.fill()
      }

      // Displaced particles smoothly tint from base color to luminous Solar Gold (#dfb765 -> #c89b3c)
      for (let i = 0; i < moving.length; i += 1) {
        const p = moving[i]
        const disp = Math.hypot(p.x - p.ox, p.y - p.oy)
        const t = Math.min(1, disp / 13)
        const smoothT = 1 - Math.pow(1 - t, 1.4)

        let cr
        let cg
        let cb
        if (p.isCrimson) {
          cr = Math.round(lerp(185, 232, smoothT))
          cg = Math.round(lerp(34, 152, smoothT))
          cb = Math.round(lerp(62, 92, smoothT))
        } else {
          // Crisp white -> Solar Gold (#dfb765 / #c89b3c) on scatter
          cr = Math.round(lerp(245, 223, smoothT))
          cg = Math.round(lerp(245, 180, smoothT))
          cb = Math.round(lerp(245, 92, smoothT))
        }

        const radius = p.r * (1 + smoothT * 0.14)
        ctx.fillStyle = `rgb(${cr}, ${cg}, ${cb})`
        ctx.beginPath()
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    const rebuild = () => {
      const source = sourceRef.current
      if (!source || isDisposed) return

      const width = Math.round(wrap.getBoundingClientRect().width)
      if (width <= 0) return

      const grid = buildParticleGrid(source, width)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)

      canvas.width = Math.round(grid.canvasWidth * dpr)
      canvas.height = Math.round(grid.canvasHeight * dpr)
      canvas.style.width = `${grid.canvasWidth}px`
      canvas.style.height = `${grid.canvasHeight}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      // Match CSS negative vertical margin so extra particle headroom doesn't create awkward gaps
      wrap.style.setProperty('--chomka-pad-top', `${grid.padTop}px`)
      wrap.style.setProperty('--chomka-pad-bottom', `${grid.padBottom}px`)

      layoutRef.current = grid
      drawFrame()
    }

    const stepPhysics = (now) => {
      if (isDisposed) {
        rafId = null
        return
      }

      const dtSec = lastTime ? clamp((now - lastTime) / 1000, 0.004, 0.05) : 1 / 60
      lastTime = now
      const dtScale = dtSec * 60

      const { particles, drawWidth } = layoutRef.current
      const ptr = pointerRef.current

      // Decay pointer velocity smoothly between frames
      ptr.vx *= Math.pow(0.75, dtScale)
      ptr.vy *= Math.pow(0.75, dtScale)

      // Tight, intimate parting radius closely hugging the cursor (~58px max on desktop)
      const hoverRadius = clamp(drawWidth * 0.048, 34, 60)
      const hoverRadiusSq = hoverRadius * hoverRadius
      const pushStrength = clamp(drawWidth * 0.0052, 3.0, 5.8)
      const spring = 0.078 * dtScale
      const damping = Math.pow(0.84, dtScale)

      let anyMoving = ptr.active

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]

        if (ptr.active) {
          const dx = p.x - ptr.x
          const dy = p.y - ptr.y
          const distSq = dx * dx + dy * dy

          if (distSq < hoverRadiusSq) {
            const dist = Math.sqrt(distSq) || 0.001
            const falloff = 1 - dist / hoverRadius
            const push = Math.pow(falloff, 1.75) * pushStrength * p.seed

            const nx = dx / dist
            const ny = dy / dist

            // Tight radial scatter + subtle curl + cursor-sweep wave wake
            p.vx +=
              (nx * push -
                ny * falloff * 0.7 * p.seed +
                ptr.vx * falloff * 0.24) *
              dtScale
            p.vy +=
              (ny * push +
                nx * falloff * 0.7 * p.seed +
                ptr.vy * falloff * 0.24) *
              dtScale
          }
        }

        // Elastic spring back to resting logo coordinates
        p.vx += (p.ox - p.x) * spring
        p.vy += (p.oy - p.y) * spring
        p.vx *= damping
        p.vy *= damping

        // Clamp peak velocity so rapid sweeps stay fluid
        p.vx = clamp(p.vx, -28, 28)
        p.vy = clamp(p.vy, -28, 28)

        p.x += p.vx * dtScale
        p.y += p.vy * dtScale

        if (
          !anyMoving &&
          (Math.abs(p.x - p.ox) > 0.06 ||
            Math.abs(p.y - p.oy) > 0.06 ||
            Math.abs(p.vx) > 0.06 ||
            Math.abs(p.vy) > 0.06)
        ) {
          anyMoving = true
        } else if (
          !ptr.active &&
          Math.abs(p.x - p.ox) <= 0.06 &&
          Math.abs(p.y - p.oy) <= 0.06 &&
          Math.abs(p.vx) <= 0.06 &&
          Math.abs(p.vy) <= 0.06
        ) {
          p.x = p.ox
          p.y = p.oy
          p.vx = 0
          p.vy = 0
        }
      }

      drawFrame()

      if (anyMoving) {
        rafId = window.requestAnimationFrame(stepPhysics)
      } else {
        rafId = null
        lastTime = 0
      }
    }

    const ensureLoop = () => {
      if (rafId === null && !isDisposed) {
        lastTime = 0
        rafId = window.requestAnimationFrame(stepPhysics)
      }
    }

    const updatePointer = (clientX, clientY, isTouch) => {
      const rect = canvas.getBoundingClientRect()
      const localX = clientX - rect.left
      const localY = clientY - rect.top
      const ptr = pointerRef.current

      if (ptr.active && ptr.prevX > -9000) {
        ptr.vx = clamp(localX - ptr.prevX, -32, 32)
        ptr.vy = clamp(localY - ptr.prevY, -32, 32)
      } else {
        ptr.vx = 0
        ptr.vy = 0
      }

      ptr.prevX = localX
      ptr.prevY = localY
      ptr.x = localX
      ptr.y = localY
      ptr.active = true

      if (isTouch) {
        if (ptr.touchTimer !== null) {
          window.clearTimeout(ptr.touchTimer)
        }
        ptr.touchTimer = window.setTimeout(() => {
          ptr.active = false
          ptr.prevX = -9999
          ptr.prevY = -9999
          ptr.touchTimer = null
        }, 520)
      }

      ensureLoop()
    }

    const deactivatePointer = () => {
      const ptr = pointerRef.current
      ptr.active = false
      ptr.prevX = -9999
      ptr.prevY = -9999
      if (ptr.touchTimer !== null) {
        window.clearTimeout(ptr.touchTimer)
        ptr.touchTimer = null
      }
    }

    const onPointerMove = (e) => {
      updatePointer(e.clientX, e.clientY, e.pointerType === 'touch')
    }
    const onPointerDown = (e) => {
      updatePointer(e.clientX, e.clientY, e.pointerType === 'touch')
    }

    canvas.addEventListener('pointermove', onPointerMove, { passive: true })
    canvas.addEventListener('pointerdown', onPointerDown, { passive: true })
    canvas.addEventListener('pointerleave', deactivatePointer)
    canvas.addEventListener('pointercancel', deactivatePointer)

    let resizeObserver = null
    let lastObservedWidth = 0
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        const nextWidth = Math.round(entries[0]?.contentRect?.width || 0)
        if (nextWidth > 0 && nextWidth !== lastObservedWidth) {
          lastObservedWidth = nextWidth
          rebuild()
        }
      })
      resizeObserver.observe(wrap)
    }
    window.addEventListener('resize', rebuild)

    const img = new window.Image()
    img.decoding = 'async'
    img.onload = () => {
      if (isDisposed) return
      const offscreen = document.createElement('canvas')
      offscreen.width = img.naturalWidth
      offscreen.height = img.naturalHeight
      const offCtx = offscreen.getContext('2d', { willReadFrequently: true })
      if (!offCtx) {
        setImageFailed(true)
        return
      }
      offCtx.drawImage(img, 0, 0)
      const imgData = offCtx.getImageData(
        0,
        0,
        img.naturalWidth,
        img.naturalHeight
      )
      sourceRef.current = {
        data: imgData.data,
        imgWidth: img.naturalWidth,
        imgHeight: img.naturalHeight,
        bounds: findContentBounds(
          imgData.data,
          img.naturalWidth,
          img.naturalHeight
        ),
      }
      lastObservedWidth = Math.round(wrap.getBoundingClientRect().width)
      rebuild()
    }
    img.onerror = () => {
      if (!isDisposed) setImageFailed(true)
    }
    img.src = '/assets/chomka-nation-logo.jpg'

    return () => {
      isDisposed = true
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
      deactivatePointer()
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointerleave', deactivatePointer)
      canvas.removeEventListener('pointercancel', deactivatePointer)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', rebuild)
    }
  }, [])

  return (
    <div
      ref={wrapRef}
      className="chomka-nation-showcase"
      role="img"
      aria-label="Chomka Nation"
    >
      {imageFailed ? (
        <img
          src="/assets/chomka-nation-logo.jpg"
          alt="Chomka Nation"
          className="chomka-nation-fallback"
        />
      ) : (
        <canvas
          ref={canvasRef}
          className="chomka-nation-canvas"
          aria-hidden="true"
        />
      )}
    </div>
  )
}
