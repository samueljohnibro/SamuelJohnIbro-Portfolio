import {
  STANDARD_FONT_DATA_URL,
  cleanupPdfTask,
  cloneUint8Array,
  loadPdfJs,
} from './pdfRender.js'

const COMPRESSIBLE_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/avif',
  'image/bmp',
])

const MIN_PDF_BYTES_TO_COMPRESS = 55 * 1024
const MAX_PDF_PAGES_TO_COMPRESS = 12
const PDF_MIN_SAVINGS_RATIO = 0.88 // Replace PDF only if >= 12% smaller

export function computeTargetDimensions(width, height, maxEdge) {
  const w = Math.max(1, Math.round(Number(width) || 1))
  const h = Math.max(1, Math.round(Number(height) || 1))
  const limit = Math.max(16, Math.round(Number(maxEdge) || Math.max(w, h)))
  const longest = Math.max(w, h)
  if (longest <= limit) {
    return { width: w, height: h, scale: 1 }
  }
  const scale = limit / longest
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  }
}

export function computePdfRenderWidth(baseWidth, baseHeight, maxEdge = 1440) {
  const w = Math.max(1, Number(baseWidth) || 1)
  const h = Math.max(1, Number(baseHeight) || 1)
  const longest = Math.max(w, h)
  // Standard 72-pt PDFs (Letter 792pt / A4 842pt) benefit from 2x rasterization for razor-sharp text.
  // Already high-coordinate raster PDFs (>= 950pt) keep native resolution capped at maxEdge.
  const targetLongest =
    longest < 950 ? Math.min(maxEdge, Math.round(longest * 2)) : Math.min(maxEdge, Math.round(longest))
  const scale = targetLongest / longest
  return {
    scale,
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  }
}

export function replaceFilenameExtension(filename = 'file', nextExt = 'webp') {
  const cleanName = String(filename || 'file').trim() || 'file'
  const cleanExt = String(nextExt || '').replace(/^\./, '').toLowerCase()
  if (!cleanExt) return cleanName
  if (/\.[a-z0-9]{1,6}$/i.test(cleanName)) {
    return cleanName.replace(/\.[a-z0-9]{1,6}$/i, `.${cleanExt}`)
  }
  return `${cleanName}.${cleanExt}`
}

export function mimeToExtension(mimeType = '') {
  const mime = String(mimeType || '').toLowerCase().trim()
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/avif') return 'avif'
  if (mime === 'application/pdf') return 'pdf'
  return ''
}

export async function sha256HexBuffer(bytesOrBuffer) {
  const arr =
    bytesOrBuffer instanceof Uint8Array
      ? bytesOrBuffer
      : new Uint8Array(bytesOrBuffer)
  const digest = await crypto.subtle.digest('SHA-256', arr)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function base64DataUrlToBytes(dataUrl = '') {
  const raw = String(dataUrl || '')
  const commaIdx = raw.indexOf(',')
  const b64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function concatUint8Arrays(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/**
 * Assemble a minimal, spec-compliant PDF 1.4 document from baseline JPEG page images (/DCTDecode).
 * Preserves exact original MediaBox page dimensions in points and validates JPEG headers.
 */
export function buildCompressedPdfFromJpegPages(pages = []) {
  if (!Array.isArray(pages) || pages.length === 0) {
    throw new Error('At least one JPEG page is required to build a compressed PDF.')
  }

  const encoder = new TextEncoder()
  const parts = []
  let byteOffset = 0
  const appendBytes = (arr) => {
    parts.push(arr)
    byteOffset += arr.byteLength
  }
  const appendAscii = (str) => {
    appendBytes(encoder.encode(str))
  }

  // Standard PDF 1.4 header + binary comment marker
  appendBytes(
    new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, // %PDF-1.4\n
      0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a, // binary hint comment
    ])
  )

  const totalObjects = 2 + pages.length * 3
  const offsets = new Array(totalObjects + 1).fill(0)

  const pageRefs = pages.map((_, idx) => `${3 + idx * 3} 0 R`).join(' ')

  // Object 1: Catalog
  offsets[1] = byteOffset
  appendAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  // Object 2: Pages tree
  offsets[2] = byteOffset
  appendAscii(`2 0 obj\n<< /Type /Pages /Kids [${pageRefs}] /Count ${pages.length} >>\nendobj\n`)

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]
    const jpegBytes =
      page?.jpegBytes instanceof Uint8Array
        ? page.jpegBytes
        : new Uint8Array(page?.jpegBytes || [])
    if (jpegBytes.byteLength < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
      throw new Error(`Invalid JPEG stream on page ${i + 1}.`)
    }
    const imgW = Math.max(1, Math.round(Number(page.imgWidth) || 1))
    const imgH = Math.max(1, Math.round(Number(page.imgHeight) || 1))
    const pageW = Number(Number(page.pageWidthPt || imgW).toFixed(2))
    const pageH = Number(Number(page.pageHeightPt || imgH).toFixed(2))

    const pageObjId = 3 + i * 3
    const imgObjId = pageObjId + 1
    const contentObjId = pageObjId + 2

    // Page object
    offsets[pageObjId] = byteOffset
    appendAscii(
      `${pageObjId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\n` +
        `endobj\n`
    )

    // Image XObject (/DCTDecode)
    offsets[imgObjId] = byteOffset
    appendAscii(
      `${imgObjId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\n` +
        `stream\n`
    )
    appendBytes(jpegBytes)
    appendAscii('\nendstream\nendobj\n')

    // Content stream drawing the image cleanly to fill the page MediaBox
    const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`
    const contentBytes = encoder.encode(contentStream)
    offsets[contentObjId] = byteOffset
    appendAscii(
      `${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`
    )
    appendBytes(contentBytes)
    appendAscii('endstream\nendobj\n')
  }

  const xrefOffset = byteOffset
  appendAscii(`xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`)
  for (let id = 1; id <= totalObjects; id += 1) {
    appendAscii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  }
  appendAscii(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  )

  return concatUint8Arrays(parts)
}

function canvasHasTransparency(canvas) {
  try {
    const sampleSize = Math.min(64, Math.max(16, Math.min(canvas.width, canvas.height)))
    const probe = document.createElement('canvas')
    probe.width = sampleSize
    probe.height = sampleSize
    const pctx = probe.getContext('2d', { willReadFrequently: true })
    if (!pctx) return false
    pctx.clearRect(0, 0, sampleSize, sampleSize)
    pctx.drawImage(canvas, 0, 0, sampleSize, sampleSize)
    const { data } = pctx.getImageData(0, 0, sampleSize, sampleSize)
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 245) return true
    }
    return false
  } catch {
    return false
  }
}

function canvasToBlobAsync(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => resolve(blob || null),
        mimeType,
        quality
      )
      return
    }
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality)
      const bytes = base64DataUrlToBytes(dataUrl)
      const actualMime = dataUrl.match(/^data:([^;]+);/)?.[1] || mimeType
      resolve(new Blob([bytes], { type: actualMime }))
    } catch {
      resolve(null)
    }
  })
}

async function encodeCanvasAdaptively(
  canvas,
  {
    preferredMime = 'image/webp',
    fallbackMime = 'image/jpeg',
    initialQuality = 0.84,
    minQuality = 0.68,
    qualityStep = 0.05,
    maxBytes = 150 * 1024,
  } = {}
) {
  let targetMime = preferredMime
  let quality = initialQuality
  let bestBlob = null

  while (quality >= minQuality - 0.001) {
    const q = Math.max(minQuality, Number(quality.toFixed(2)))
    let blob = await canvasToBlobAsync(canvas, targetMime, q)
    if (!blob || (targetMime === 'image/webp' && blob.type && blob.type !== 'image/webp')) {
      targetMime = fallbackMime
      blob = await canvasToBlobAsync(canvas, targetMime, q)
    }
    if (!blob) break
    bestBlob = blob
    if (targetMime === 'image/png' || blob.size <= maxBytes || q <= minQuality) {
      break
    }
    quality -= qualityStep
  }

  return bestBlob
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return `data:${blob.type || 'image/webp'};base64,${bytesToBase64(bytes)}`
}

async function decodeImageFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      }
    } catch {
      // Fall back to HTMLImageElement
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not decode image file.'))
      el.src = objectUrl
    })
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

function drawScaledCanvas(source, width, height, { fillWhite = false } = {}) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  if (fillWhite) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  } else {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

/**
 * Automatically compress any raster image to the smallest clearest WebP/JPEG/PNG form.
 * Preserves alpha transparency for badges/logos and never replaces an already smaller file.
 */
export async function compressImageFile(
  file,
  {
    maxDimension = 1600,
    maxBytes = 180 * 1024,
    initialQuality = 0.84,
    minQuality = 0.68,
    forceCompress = false,
  } = {}
) {
  const mime = String(file?.type || '').toLowerCase().trim()
  if (typeof document === 'undefined' || !file || !COMPRESSIBLE_IMAGE_MIMES.has(mime)) {
    return {
      file,
      compressed: false,
      originalBytes: Number(file?.size || 0),
      compressedBytes: Number(file?.size || 0),
      savedBytes: 0,
      savedPercent: 0,
      width: 0,
      height: 0,
      hasTransparency: false,
      mimeType: mime,
    }
  }

  let decoded = null
  try {
    decoded = await decodeImageFile(file)
    const { width, height } = computeTargetDimensions(
      decoded.width,
      decoded.height,
      maxDimension
    )
    const resized = width < decoded.width || height < decoded.height
    const canvas = drawScaledCanvas(decoded.source, width, height, { fillWhite: false })
    const hasTransparency = canvasHasTransparency(canvas)
    const fallbackMime = hasTransparency ? 'image/png' : 'image/jpeg'

    const blob = await encodeCanvasAdaptively(canvas, {
      preferredMime: 'image/webp',
      fallbackMime,
      initialQuality: hasTransparency ? Math.max(initialQuality, 0.86) : initialQuality,
      minQuality: hasTransparency ? Math.max(minQuality, 0.72) : minQuality,
      maxBytes,
    })

    if (!blob) {
      return {
        file,
        compressed: false,
        originalBytes: file.size,
        compressedBytes: file.size,
        savedBytes: 0,
        savedPercent: 0,
        width: decoded.width,
        height: decoded.height,
        hasTransparency,
        mimeType: mime,
      }
    }

    const shouldAdopt =
      forceCompress ||
      blob.size < file.size * 0.96 ||
      (resized && blob.size < file.size)

    if (!shouldAdopt) {
      return {
        file,
        compressed: false,
        originalBytes: file.size,
        compressedBytes: file.size,
        savedBytes: 0,
        savedPercent: 0,
        width: decoded.width,
        height: decoded.height,
        hasTransparency,
        mimeType: mime,
      }
    }

    const outMime = blob.type || 'image/webp'
    const nextExt = mimeToExtension(outMime) || 'webp'
    const nextName = replaceFilenameExtension(file.name, nextExt)
    const outFile = new File([blob], nextName, {
      type: outMime,
      lastModified: file.lastModified || Date.now(),
    })
    const savedBytes = Math.max(0, file.size - outFile.size)
    return {
      file: outFile,
      compressed: outFile.size < file.size,
      originalBytes: file.size,
      compressedBytes: outFile.size,
      savedBytes,
      savedPercent: file.size > 0 ? Math.round((savedBytes / file.size) * 100) : 0,
      width,
      height,
      hasTransparency,
      mimeType: outMime,
    }
  } catch {
    return {
      file,
      compressed: false,
      originalBytes: Number(file?.size || 0),
      compressedBytes: Number(file?.size || 0),
      savedBytes: 0,
      savedPercent: 0,
      width: 0,
      height: 0,
      hasTransparency: false,
      mimeType: mime,
    }
  } finally {
    decoded?.cleanup?.()
  }
}

/**
 * Generate BOTH a high-clarity compressed visual AND an ultra-small fast thumbnail
 * for any credential image (badge, logo, or certificate scan/photo).
 */
export async function generateProgressiveImageTiers(
  file,
  {
    highMaxDimension = 1440,
    highMaxBytes = 140 * 1024,
    thumbMaxDimension = 320,
    thumbMaxBytes = 10 * 1024,
  } = {}
) {
  const highResult = await compressImageFile(file, {
    maxDimension: highMaxDimension,
    maxBytes: highMaxBytes,
    initialQuality: 0.84,
    minQuality: 0.7,
  })

  const mime = String(file?.type || '').toLowerCase().trim()
  if (typeof document === 'undefined' || !COMPRESSIBLE_IMAGE_MIMES.has(mime)) {
    return {
      ...highResult,
      previewFile: highResult.file,
      thumbnailFile: null,
      thumbnailBytes: 0,
    }
  }

  let decoded = null
  try {
    decoded = await decodeImageFile(highResult.file)
    const thumbDims = computeTargetDimensions(
      decoded.width,
      decoded.height,
      thumbMaxDimension
    )
    const thumbCanvas = drawScaledCanvas(
      decoded.source,
      thumbDims.width,
      thumbDims.height,
      { fillWhite: false }
    )
    const hasTransparency = canvasHasTransparency(thumbCanvas)
    const thumbBlob = await encodeCanvasAdaptively(thumbCanvas, {
      preferredMime: 'image/webp',
      fallbackMime: hasTransparency ? 'image/png' : 'image/jpeg',
      initialQuality: 0.56,
      minQuality: 0.42,
      qualityStep: 0.05,
      maxBytes: thumbMaxBytes,
    })

    if (thumbBlob && thumbBlob.size < highResult.file.size * 0.8) {
      const thumbMime = thumbBlob.type || 'image/webp'
      const thumbExt = mimeToExtension(thumbMime) || 'webp'
      const baseNoExt = String(highResult.file.name || 'visual').replace(/\.[a-z0-9]{1,6}$/i, '')
      const thumbnailFile = new File([thumbBlob], `${baseNoExt}-thumb.${thumbExt}`, {
        type: thumbMime,
      })
      return {
        ...highResult,
        previewFile: highResult.file,
        thumbnailFile,
        thumbnailBytes: thumbnailFile.size,
      }
    }
  } catch {
    // Non-fatal: fall back to high-clarity image alone
  } finally {
    decoded?.cleanup?.()
  }

  return {
    ...highResult,
    previewFile: highResult.file,
    thumbnailFile: null,
    thumbnailBytes: 0,
  }
}

async function renderPdfPageToCanvas(page, targetScale) {
  const viewport = page.getViewport({ scale: targetScale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for PDF render.')
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise
  return canvas
}

/**
 * Full automatic certificate PDF optimization pipeline:
 * 1. Computes original SHA-256 (for reliable deduplication).
 * 2. Extracts full readable text from the original PDF before any compression.
 * 3. Generates TWO progressive WebP visual tiers for Page 1:
 *    - thumbnailBase64: ultra-small fast preview (~3-8 KB, 320px WebP) for instant first paint
 *    - previewImageBase64: crisp high-clarity visual (~25-60 KB, up to 1440px WebP)
 * 4. Compresses the PDF binary itself into the smallest clearest JPEG-backed PDF when >= 12% smaller.
 */
export async function optimizeCertificatePdf(
  fileOrBytes,
  {
    filename = 'certificate.pdf',
    compressPdf = true,
    generatePreviews = true,
    extractText = true,
    previewMaxEdge = 1440,
    thumbMaxEdge = 320,
    pdfMaxEdge = 1600,
  } = {}
) {
  const resolvedName =
    typeof fileOrBytes?.name === 'string' && fileOrBytes.name
      ? fileOrBytes.name
      : filename
  const rawBytes =
    fileOrBytes instanceof Uint8Array
      ? fileOrBytes
      : typeof fileOrBytes?.arrayBuffer === 'function'
        ? new Uint8Array(await fileOrBytes.arrayBuffer())
        : new Uint8Array(fileOrBytes)

  const originalBytes = rawBytes.byteLength
  const originalSha256 = await sha256HexBuffer(rawBytes)

  const fallbackResult = {
    filename: resolvedName,
    pdfBytes: rawBytes,
    originalBytes,
    compressedBytes: originalBytes,
    savedBytes: 0,
    savedPercent: 0,
    pdfCompressed: false,
    originalSha256,
    pageCount: 0,
    extractedText: '',
    previewImageBase64: '',
    previewByteSize: 0,
    thumbnailBase64: '',
    thumbnailByteSize: 0,
    naturalWidth: 0,
    naturalHeight: 0,
  }

  let loadingTask = null
  let doc = null
  try {
    const pdfjs = await loadPdfJs()
    loadingTask = pdfjs.getDocument({
      data: cloneUint8Array(rawBytes),
      disableWorkerRendering: true,
      standardFontDataUrl: STANDARD_FONT_DATA_URL,
    })
    doc = await loadingTask.promise
    const pageCount = doc.numPages || 1

    let extractedText = ''
    if (extractText) {
      const pagesText = []
      const textPagesLimit = Math.min(pageCount, 8)
      for (let p = 1; p <= textPagesLimit; p += 1) {
        const page = await doc.getPage(p)
        const content = await page.getTextContent()
        const line = (content.items || [])
          .map((item) => item.str || '')
          .join(' ')
          .trim()
        if (line) pagesText.push(line)
      }
      extractedText = pagesText.join('\n\n')
    }

    if (typeof document === 'undefined') {
      return {
        ...fallbackResult,
        pageCount,
        extractedText,
      }
    }

    const firstPage = await doc.getPage(1)
    const firstBaseVp = firstPage.getViewport({ scale: 1 })
    const naturalWidth = Math.max(1, Math.round(firstBaseVp.width))
    const naturalHeight = Math.max(1, Math.round(firstBaseVp.height))

    let previewImageBase64 = ''
    let previewByteSize = 0
    let thumbnailBase64 = ''
    let thumbnailByteSize = 0
    let firstPageCanvas = null
    let firstPageRenderScale = 0

    if (generatePreviews) {
      const previewDims = computePdfRenderWidth(
        firstBaseVp.width,
        firstBaseVp.height,
        previewMaxEdge
      )
      firstPageRenderScale = previewDims.scale
      firstPageCanvas = await renderPdfPageToCanvas(firstPage, previewDims.scale)

      const previewBlob = await encodeCanvasAdaptively(firstPageCanvas, {
        preferredMime: 'image/webp',
        fallbackMime: 'image/jpeg',
        initialQuality: 0.84,
        minQuality: 0.7,
        qualityStep: 0.05,
        maxBytes: 120 * 1024,
      })
      if (previewBlob) {
        previewByteSize = previewBlob.size
        previewImageBase64 = await blobToDataUrl(previewBlob)
      }

      // Ultra-small fast preview tier (~3-8 KB WebP) downscaled cleanly from page 1 canvas
      const thumbDims = computeTargetDimensions(
        firstPageCanvas.width,
        firstPageCanvas.height,
        thumbMaxEdge
      )
      const thumbCanvas = drawScaledCanvas(
        firstPageCanvas,
        thumbDims.width,
        thumbDims.height,
        { fillWhite: true }
      )
      const thumbBlob = await encodeCanvasAdaptively(thumbCanvas, {
        preferredMime: 'image/webp',
        fallbackMime: 'image/jpeg',
        initialQuality: 0.56,
        minQuality: 0.42,
        qualityStep: 0.05,
        maxBytes: 9 * 1024,
      })
      if (thumbBlob) {
        thumbnailByteSize = thumbBlob.size
        thumbnailBase64 = await blobToDataUrl(thumbBlob)
      }
    }

    let finalPdfBytes = rawBytes
    let pdfCompressed = false

    if (
      compressPdf &&
      originalBytes > MIN_PDF_BYTES_TO_COMPRESS &&
      pageCount >= 1 &&
      pageCount <= MAX_PDF_PAGES_TO_COMPRESS
    ) {
      try {
        const jpegPages = []
        for (let p = 1; p <= pageCount; p += 1) {
          const page = p === 1 ? firstPage : await doc.getPage(p)
          const baseVp = p === 1 ? firstBaseVp : page.getViewport({ scale: 1 })
          const pdfDims = computePdfRenderWidth(baseVp.width, baseVp.height, pdfMaxEdge)

          let pageCanvas
          if (
            p === 1 &&
            firstPageCanvas &&
            Math.abs(firstPageRenderScale - pdfDims.scale) < 0.05
          ) {
            pageCanvas = firstPageCanvas
          } else {
            pageCanvas = await renderPdfPageToCanvas(page, pdfDims.scale)
          }

          const jpegBlob = await encodeCanvasAdaptively(pageCanvas, {
            preferredMime: 'image/jpeg',
            fallbackMime: 'image/jpeg',
            initialQuality: 0.82,
            minQuality: 0.68,
            qualityStep: 0.05,
            maxBytes: 150 * 1024,
          })
          if (!jpegBlob) {
            throw new Error('Could not encode JPEG page stream.')
          }
          const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer())
          jpegPages.push({
            jpegBytes,
            imgWidth: pageCanvas.width,
            imgHeight: pageCanvas.height,
            pageWidthPt: baseVp.width,
            pageHeightPt: baseVp.height,
          })
        }

        const candidatePdf = buildCompressedPdfFromJpegPages(jpegPages)
        if (candidatePdf.byteLength < originalBytes * PDF_MIN_SAVINGS_RATIO) {
          finalPdfBytes = candidatePdf
          pdfCompressed = true
        }
      } catch {
        // Non-fatal: preserve original valid PDF bytes if page rasterization fails
      }
    }

    const savedBytes = Math.max(0, originalBytes - finalPdfBytes.byteLength)
    return {
      filename: resolvedName,
      pdfBytes: finalPdfBytes,
      originalBytes,
      compressedBytes: finalPdfBytes.byteLength,
      savedBytes,
      savedPercent:
        originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 100) : 0,
      pdfCompressed,
      originalSha256,
      pageCount,
      extractedText,
      previewImageBase64,
      previewByteSize,
      thumbnailBase64,
      thumbnailByteSize,
      naturalWidth,
      naturalHeight,
    }
  } catch {
    return fallbackResult
  } finally {
    await cleanupPdfTask(loadingTask, doc)
  }
}

/**
 * Universal automatic upload compressor for MediaField, Media Vault, and general admin uploads.
 * Automatically compresses high-sized images and certificate PDFs to their smallest clearest form.
 */
export async function compressUploadedFile(file, options = {}) {
  if (!file || typeof document === 'undefined') {
    return {
      file,
      compressed: false,
      originalBytes: Number(file?.size || 0),
      compressedBytes: Number(file?.size || 0),
      savedBytes: 0,
      savedPercent: 0,
    }
  }

  const mime = String(file.type || '').toLowerCase().trim()
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(file.name || '')

  if (isPdf) {
    const result = await optimizeCertificatePdf(file, {
      filename: file.name,
      compressPdf: true,
      generatePreviews: false,
      extractText: false,
      ...options,
    })
    if (result.pdfCompressed && result.pdfBytes.byteLength < file.size) {
      const nextFile = new File([result.pdfBytes], file.name, {
        type: 'application/pdf',
        lastModified: file.lastModified || Date.now(),
      })
      return {
        file: nextFile,
        compressed: true,
        originalBytes: result.originalBytes,
        compressedBytes: nextFile.size,
        savedBytes: result.savedBytes,
        savedPercent: result.savedPercent,
      }
    }
    return {
      file,
      compressed: false,
      originalBytes: file.size,
      compressedBytes: file.size,
      savedBytes: 0,
      savedPercent: 0,
    }
  }

  if (COMPRESSIBLE_IMAGE_MIMES.has(mime)) {
    return compressImageFile(file, options)
  }

  return {
    file,
    compressed: false,
    originalBytes: file.size,
    compressedBytes: file.size,
    savedBytes: 0,
    savedPercent: 0,
  }
}
