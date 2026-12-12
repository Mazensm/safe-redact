import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Box, TextRun } from '../core/geometry'
import { toPixels } from '../core/geometry'
import { buildRedactedPdf, type FlattenedPage } from '../core/pdfExport'
import type { DocPage, LoadedDocument } from './types'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export async function loadPdf(bytes: Uint8Array, name: string): Promise<LoadedDocument> {
  // pdf.js takes ownership of the buffer, so hand it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() })
  const pdf = await task.promise
  const pages: DocPage[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const base = page.getViewport({ scale: 1 })
    pages.push({
      index: i - 1,
      width: base.width,
      height: base.height,
      async render(canvas, scale) {
        const viewport = page.getViewport({ scale })
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        await page.render({ canvas, viewport }).promise
      },
      async textRuns() {
        const content = await page.getTextContent()
        const runs: TextRun[] = []
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue
          const tx = pdfjs.Util.transform(base.transform, item.transform)
          const fontHeight = Math.hypot(tx[2], tx[3])
          const top = tx[5] - fontHeight
          runs.push({
            str: item.str,
            x: tx[4] / base.width,
            y: top / base.height,
            w: item.width / base.width,
            // A little extra below the baseline covers descenders (g, p, y).
            h: (fontHeight * 1.25) / base.height,
          })
        }
        return runs
      },
    })
  }

  return {
    kind: 'pdf',
    name,
    pages,
    async exportRedacted(boxes, onProgress) {
      const flattened: FlattenedPage[] = []
      for (const page of pages) {
        onProgress?.(`Flattening page ${page.index + 1} of ${pages.length}…`)
        // ~200 dpi: sharp enough to read and print, without huge files.
        const canvas = document.createElement('canvas')
        await page.render(canvas, 200 / 72)
        burnIn(canvas, boxes.get(page.index) ?? [])
        flattened.push({ png: await canvasBytes(canvas, 'image/png'), widthPt: page.width, heightPt: page.height })
        canvas.width = canvas.height = 0 // free memory right away on big documents
      }
      onProgress?.('Building PDF…')
      const out = await buildRedactedPdf(flattened)
      onProgress?.('Verifying…')
      const remainingText = await countTextCharacters(out)
      return { blob: new Blob([out as BlobPart], { type: 'application/pdf' }), fileName: suffix(name, '.pdf'), remainingText }
    },
    destroy: () => void task.destroy(),
  }
}

/** Re-opens the exported file and counts extractable characters. Should always be zero. */
export async function countTextCharacters(bytes: Uint8Array): Promise<number> {
  const task = pdfjs.getDocument({ data: bytes.slice() })
  const pdf = await task.promise
  let total = 0
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent()
    for (const item of content.items) if ('str' in item) total += item.str.trim().length
  }
  await task.destroy()
  return total
}

export function burnIn(canvas: HTMLCanvasElement, boxes: Box[]) {
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  for (const box of boxes) {
    const p = toPixels(box, canvas.width, canvas.height)
    ctx.fillRect(p.x, p.y, p.w, p.h)
  }
}

export function canvasBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      async (blob) => (blob ? resolve(new Uint8Array(await blob.arrayBuffer())) : reject(new Error('Export failed'))),
      type,
      quality,
    ),
  )
}

export function suffix(name: string, ext: string) {
  const base = name.replace(/\.[^.]+$/, '')
  return `${base}-redacted${ext}`
}
