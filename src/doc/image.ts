import { readExif } from '../core/exif'
import { burnIn, canvasBytes, suffix } from './pdf'
import type { LoadedDocument } from './types'

/**
 * Images are redacted by drawing them onto a canvas, painting the boxes, and re-encoding.
 * Re-encoding from raw pixels is also what strips EXIF: the output file contains pixels only,
 * no GPS position, camera serial, or timestamp.
 */
export async function loadImage(bytes: Uint8Array, name: string, type: string): Promise<LoadedDocument> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }), { imageOrientation: 'from-image' })
  const outType = type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const page = {
    index: 0,
    width: bitmap.width,
    height: bitmap.height,
    async render(canvas: HTMLCanvasElement, scale: number) {
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    },
    textRuns: async () => [],
  }

  return {
    kind: 'image',
    name,
    pages: [page],
    metadata: type === 'image/jpeg' ? readExif(bytes) : null,
    async exportRedacted(boxes, onProgress) {
      onProgress?.('Re-encoding image…')
      const canvas = document.createElement('canvas')
      await page.render(canvas, 1) // full resolution
      burnIn(canvas, boxes.get(0) ?? [])
      const out = await canvasBytes(canvas, outType, 0.92)
      return { blob: new Blob([out as BlobPart], { type: outType }), fileName: suffix(name, outType === 'image/jpeg' ? '.jpg' : '.png') }
    },
    destroy: () => bitmap.close(),
  }
}
