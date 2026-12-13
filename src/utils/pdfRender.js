export const PDF_WORKER_SRC = '/assets/pdf.worker.min.mjs?v=legacy6'
export const STANDARD_FONT_DATA_URL = '/assets/pdf-standard-fonts/'

const pdfRenderCache = new Map()
const inflightRenders = new Map()

export async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_SRC
  }
  return pdfjs
}

export function cloneUint8Array(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return new Uint8Array(arr)
}

export async function cleanupPdfTask(loadingTask, doc) {
  if (typeof loadingTask?.destroy === 'function') {
    await loadingTask.destroy().catch(() => {})
  } else if (typeof doc?.cleanup === 'function') {
    await doc.cleanup().catch(() => {})
  }
}

function encodeCanvasToDataUrl(canvas, preferredMime = 'image/webp', quality = 0.9) {
  try {
    const out = canvas.toDataURL(preferredMime, quality)
    if (out && out.startsWith(`data:${preferredMime}`)) {
      return out
    }
  } catch {
    // Fallback to PNG below
  }
  return canvas.toDataURL('image/png')
}

export function getCachedPdfPreview(url, maxWidth = 480) {
  if (!url) return null
  return pdfRenderCache.get(`${url}@${maxWidth}`) || null
}

export async function renderPdfBytesFirstPage(
  bytes,
  { maxWidth = 480, mimeType = 'image/webp', quality = 0.9 } = {}
) {
  if (typeof document === 'undefined' || !bytes) {
    throw new Error('PDF canvas rendering requires a browser DOM.')
  }

  const pdfjs = await loadPdfJs()
  const loadingTask = pdfjs.getDocument({
    data: cloneUint8Array(bytes),
    disableWorkerRendering: true,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  })

  let doc = null
  try {
    doc = await loadingTask.promise
    const firstPage = await doc.getPage(1)
    const baseViewport = firstPage.getViewport({ scale: 1 })
    const naturalWidth = Math.max(1, Math.round(baseViewport.width))
    const naturalHeight = Math.max(1, Math.round(baseViewport.height))

    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : 1
    const targetWidth = Math.min(
      Math.max(200, Math.round(maxWidth * dpr)),
      Math.max(naturalWidth, 960)
    )
    const renderScale = targetWidth / baseViewport.width
    const renderViewport = firstPage.getViewport({ scale: renderScale })

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(renderViewport.width))
    canvas.height = Math.max(1, Math.round(renderViewport.height))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for PDF render.')
    }

    // Crisp white paper background behind translucent PDF layers
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    await firstPage.render({
      canvas,
      canvasContext: ctx,
      viewport: renderViewport,
    }).promise

    return {
      dataUrl: encodeCanvasToDataUrl(canvas, mimeType, quality),
      width: canvas.width,
      height: canvas.height,
      naturalWidth,
      naturalHeight,
    }
  } finally {
    await cleanupPdfTask(loadingTask, doc)
  }
}

export async function renderPdfUrlFirstPage(url, { maxWidth = 480 } = {}) {
  if (!url) throw new Error('PDF URL is required.')
  const cacheKey = `${url}@${maxWidth}`
  const cached = pdfRenderCache.get(cacheKey)
  if (cached) return cached

  const existingPromise = inflightRenders.get(cacheKey)
  if (existingPromise) return existingPromise

  const job = (async () => {
    const res = await fetch(url, { cache: 'force-cache' })
    if (!res.ok) {
      throw new Error(`PDF fetch failed (${res.status})`)
    }
    const buf = await res.arrayBuffer()
    const rendered = await renderPdfBytesFirstPage(new Uint8Array(buf), {
      maxWidth,
    })
    pdfRenderCache.set(cacheKey, rendered)
    return rendered
  })()

  inflightRenders.set(cacheKey, job)
  try {
    return await job
  } finally {
    inflightRenders.delete(cacheKey)
  }
}

export async function extractPdfTextAndThumbnail(
  bytes,
  { renderThumb = true, maxWidth = 900 } = {}
) {
  let loadingTask = null
  let doc = null
  try {
    const pdfjs = await loadPdfJs()
    loadingTask = pdfjs.getDocument({
      data: cloneUint8Array(bytes),
      disableWorkerRendering: true,
      standardFontDataUrl: STANDARD_FONT_DATA_URL,
    })
    doc = await loadingTask.promise
    const pagesText = []
    const maxPages = Math.min(doc.numPages || 1, 8)
    for (let p = 1; p <= maxPages; p += 1) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const line = (content.items || [])
        .map((i) => i.str || '')
        .join(' ')
        .trim()
      if (line) pagesText.push(line)
    }

    let thumbnailBase64 = ''
    if (renderThumb && typeof document !== 'undefined') {
      try {
        const firstPage = await doc.getPage(1)
        const baseViewport = firstPage.getViewport({ scale: 1 })
        const targetWidth = Math.min(
          maxWidth,
          Math.max(240, Math.round(baseViewport.width))
        )
        const renderScale = targetWidth / baseViewport.width
        const renderViewport = firstPage.getViewport({ scale: renderScale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(renderViewport.width))
        canvas.height = Math.max(1, Math.round(renderViewport.height))
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          await firstPage.render({
            canvas,
            canvasContext: ctx,
            viewport: renderViewport,
          }).promise
          thumbnailBase64 = canvas.toDataURL('image/png')
        }
      } catch {
        // Optional thumbnail failure is non-fatal
      }
    }

    return {
      pageCount: doc.numPages || 1,
      extractedText: pagesText.join('\n\n'),
      thumbnailBase64,
    }
  } catch {
    return { pageCount: 0, extractedText: '', thumbnailBase64: '' }
  } finally {
    await cleanupPdfTask(loadingTask, doc)
  }
}
