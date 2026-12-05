// src/components/print/sheetImage.ts
//
// The print sheet as a JPG for photo services that do not take PDFs (photo
// kiosks, drugstore poster prints). The sheet is drawn again at print
// resolution, so text and the tree stay sharp: 300 dpi where the device can draw
// a canvas that large (at most 40 megapixels; 40 × 50 cm needs 28), otherwise
// smaller, down to the 16 megapixels Safari on iPhone and iPad allows.
//
// The copy behind a QR code (webVersion) is for looking at on a phone and has to
// fit through the server's upload limit: at most 16 megapixels and 4 MB.

import { domToCanvas } from 'modern-screenshot'
import type { PosterSettings } from '@/storage/posterSettings'

const TARGET_DPI = 300
const MAX_PIXELS = 40_000_000
/** Below this the image would be blurry on a poster; also the floor on iPhone and iPad */
const MIN_PIXELS = 16_000_000
const QUALITY = 0.95
const WEB_PIXELS = 16_000_000
const WEB_BYTES = 4_000_000

export type SheetImage = { blob: Blob; width: number; height: number; dpi: number }

export async function renderSheetImage(sheet: HTMLElement, widthMm: number): Promise<SheetImage> {
  await document.fonts?.ready
  const w = sheet.offsetWidth
  const h = sheet.offsetHeight
  let scale = Math.min(TARGET_DPI / 96, Math.sqrt(MAX_PIXELS / (w * h)))
  const floor = Math.min(scale, Math.sqrt(MIN_PIXELS / (w * h)))
  let lastError: unknown = null
  // If the device cannot draw that large, try smaller
  for (let attempt = 0; attempt < 6; attempt++) {
    const width = Math.round(w * scale)
    const height = Math.round(h * scale)
    try {
      if (!canvasWorks(width, height)) throw new Error('canvas too large')
      const canvas = await domToCanvas(sheet, {
        scale,
        width: w,
        height: h,
        backgroundColor: '#ffffff',
        // Only the sheet: no preview shadow
        style: { boxShadow: 'none', margin: '0' },
        fetch: { requestInit: { credentials: 'same-origin' } },
      })
      if (!looksDrawn(canvas)) throw new Error('empty image')
      const blob = await toJpeg(canvas, QUALITY)
      const dpi = Math.round(canvas.width / (widthMm / 25.4))
      canvas.width = canvas.height = 0
      return { blob: await withDpi(blob, dpi), width, height, dpi }
    } catch (e) {
      lastError = e
      if (scale <= floor * 0.76) break
      // Step down, but try the 16-megapixel floor before going below it
      scale = scale > floor ? Math.max(scale * 0.8, floor) : scale * 0.8
    }
  }
  throw lastError instanceof Error ? lastError : new Error('image failed')
}

/**
 * A copy for looking at on a phone, small enough to upload: at most 16 megapixels
 * and 4 MB. The image itself when it already is.
 */
export async function webVersion(image: SheetImage): Promise<{ blob: Blob; width: number; height: number }> {
  if (image.width * image.height <= WEB_PIXELS && image.blob.size <= WEB_BYTES) return image
  const f = Math.min(1, Math.sqrt(WEB_PIXELS / (image.width * image.height)))
  const width = Math.round(image.width * f)
  const height = Math.round(image.height * f)
  const bitmap = await createImageBitmap(image.blob)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  let quality = 0.92
  let blob = await toJpeg(canvas, quality)
  while (blob.size > WEB_BYTES && quality > 0.6) {
    quality -= 0.08
    blob = await toJpeg(canvas, quality)
  }
  canvas.width = canvas.height = 0
  if (blob.size > WEB_BYTES) throw new Error('image too large to upload')
  return { blob, width, height }
}

const toJpeg = async (canvas: HTMLCanvasElement, quality: number) => {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('no image')
  return blob
}

/** Whether the device can draw a canvas this large (Safari quietly gives an empty one) */
function canvasWorks(width: number, height: number): boolean {
  try {
    const c = document.createElement('canvas')
    c.width = width
    c.height = height
    const ctx = c.getContext('2d')
    if (!ctx) return false
    ctx.fillStyle = '#010203'
    ctx.fillRect(width - 1, height - 1, 1, 1)
    const ok = ctx.getImageData(width - 1, height - 1, 1, 1).data[2] === 3
    c.width = c.height = 0
    return ok
  } catch {
    return false
  }
}

/** Whether anything got drawn: a sheet always has a frame and text */
function looksDrawn(canvas: HTMLCanvasElement): boolean {
  const s = document.createElement('canvas')
  s.width = 200
  s.height = Math.max(1, Math.round((canvas.height / canvas.width) * 200))
  const ctx = s.getContext('2d')
  if (!ctx) return true
  ctx.drawImage(canvas, 0, 0, s.width, s.height)
  const d = ctx.getImageData(0, 0, s.width, s.height).data
  for (let i = 0; i < d.length; i += 4) if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) return true
  return false
}

/** Writes the resolution into the JFIF header, so programs show the right print size */
async function withDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const jfif = bytes[2] === 0xff && bytes[3] === 0xe0 && String.fromCharCode(...bytes.slice(6, 11)) === 'JFIF\0'
  if (!jfif) return blob
  bytes[13] = 1 // dots per inch
  bytes[14] = dpi >> 8
  bytes[15] = dpi & 0xff
  bytes[16] = dpi >> 8
  bytes[17] = dpi & 0xff
  return new Blob([bytes], { type: 'image/jpeg' })
}

/** A file name with letters, digits, spaces and . _ - only */
export function imageFileName(title: string, paperLabel: string): string {
  const clean = (s: string) =>
    s
      .replace(/×/g, 'x')
      .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  return `${clean(title) || 'Stammbaum'} ${clean(paperLabel)}.jpg`
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** A new token for a poster's QR code: 128 random bits, URL-safe, 22 characters */
export function newPosterToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** A small preview for the gallery of QR posters */
export async function thumbnail(blob: Blob, width = 480): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round((bitmap.height / bitmap.width) * width)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!out) throw new Error('no preview')
  return out
}

/** Stores a QR poster (image, preview, settings); throws if that fails */
export async function uploadQrPoster(
  treeId: string,
  meta: { token: string; title: string; settings: PosterSettings; width: number; height: number },
  image: Blob,
  thumb: Blob,
): Promise<void> {
  const form = new FormData()
  form.append('token', meta.token)
  form.append('title', meta.title)
  form.append('settings', JSON.stringify(meta.settings))
  form.append('width', String(meta.width))
  form.append('height', String(meta.height))
  form.append('image', image, 'poster.jpg')
  form.append('thumb', thumb, 'poster.thumb.jpg')
  const res = await fetch(`/api/trees/${encodeURIComponent(treeId)}/posters`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(`poster upload: ${res.status}`)
}
