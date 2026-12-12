import './styles.css'
import { boxesForRange, boxFromPoints, buildLines, newId, type Box, type Measure } from './core/geometry'
import { BUILT_IN, customPattern, findMatches, type Pattern } from './core/patterns'
import { loadImage } from './doc/image'
import { loadPdf } from './doc/pdf'
import { makeSamplePdf } from './doc/sample'
import type { LoadedDocument } from './doc/types'
import { BoxStore } from './editor/store'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const els = {
  landing: $('landing'),
  workspace: $('workspace'),
  pages: $('pages'),
  fileInput: $<HTMLInputElement>('file-input'),
  dropzone: $('dropzone'),
  dragOverlay: $('drag-overlay'),
  fileName: $('file-name'),
  close: $('close'),
  sample: $('sample'),
  metadata: $('metadata'),
  metadataList: $('metadata-list'),
  find: $<HTMLButtonElement>('find'),
  findResult: $('find-result'),
  terms: $<HTMLInputElement>('terms'),
  undo: $<HTMLButtonElement>('undo'),
  clear: $<HTMLButtonElement>('clear'),
  exportButton: $<HTMLButtonElement>('export'),
  count: $('count'),
  status: $('status'),
}

const store = new BoxStore()
let doc: LoadedDocument | null = null
let selected: { page: number; id: string } | null = null

// ------------------------------------------------------------------ opening files

async function open(bytes: Uint8Array, name: string, type: string) {
  close()
  setStatus('')
  try {
    if (type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) doc = await loadPdf(bytes, name)
    else if (/^image\/(jpeg|png|webp)$/.test(type)) doc = await loadImage(bytes, name, type)
    else throw new Error('Unsupported file. Use a PDF, JPG, PNG or WebP.')
  } catch (err) {
    const message = (err as Error).name === 'PasswordException' ? 'Password-protected PDFs are not supported yet.' : (err as Error).message
    alertLanding(message)
    return
  }
  els.fileName.textContent = name
  els.landing.hidden = true
  els.workspace.hidden = false
  els.find.disabled = doc.kind === 'image'
  els.find.title = doc.kind === 'image' ? 'Auto-detect works on PDFs with real text. Draw boxes on photos.' : ''
  renderMetadata()
  await renderPages()
  refresh()
}

function close() {
  doc?.destroy()
  doc = null
  selected = null
  store.reset()
  els.pages.replaceChildren()
  els.workspace.hidden = true
  els.landing.hidden = false
  els.findResult.textContent = ''
}

function alertLanding(message: string) {
  let note = document.getElementById('landing-error')
  if (!note) {
    note = document.createElement('p')
    note.id = 'landing-error'
    note.className = 'error'
    note.setAttribute('role', 'alert')
    els.dropzone.after(note)
  }
  note.textContent = message
}

async function openFile(file: File) {
  await open(new Uint8Array(await file.arrayBuffer()), file.name, file.type)
}

els.fileInput.addEventListener('change', () => {
  const file = els.fileInput.files?.[0]
  if (file) void openFile(file)
  els.fileInput.value = ''
})
els.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    els.fileInput.click()
  }
})
els.sample.addEventListener('click', async () => open(await makeSamplePdf(), 'sample-bank-letter.pdf', 'application/pdf'))
els.close.addEventListener('click', close)

let dragDepth = 0
window.addEventListener('dragenter', (e) => {
  e.preventDefault()
  dragDepth++
  els.dragOverlay.hidden = false
})
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) els.dragOverlay.hidden = true
})
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  e.preventDefault()
  dragDepth = 0
  els.dragOverlay.hidden = true
  const file = e.dataTransfer?.files[0]
  if (file) void openFile(file)
})

// ------------------------------------------------------------------ rendering

async function renderPages() {
  if (!doc) return
  const available = Math.min(els.pages.clientWidth || 900, 900)
  for (const page of doc.pages) {
    const wrap = document.createElement('div')
    wrap.className = 'page'
    wrap.style.aspectRatio = `${page.width} / ${page.height}`
    wrap.dataset.page = String(page.index)
    wrap.setAttribute('aria-label', `Page ${page.index + 1} of ${doc.pages.length}`)

    const canvas = document.createElement('canvas')
    const scale = (available / page.width) * Math.min(window.devicePixelRatio || 1, 2)
    await page.render(canvas, scale)

    const overlay = document.createElement('div')
    overlay.className = 'overlay'
    attachDrawing(overlay, page.index)

    wrap.append(canvas, overlay)
    if (doc.pages.length > 1) {
      const label = document.createElement('span')
      label.className = 'page-number'
      label.textContent = `${page.index + 1}`
      wrap.append(label)
    }
    els.pages.append(wrap)
  }
}

function drawBoxes() {
  for (const overlay of els.pages.querySelectorAll<HTMLElement>('.overlay')) {
    const pageIndex = Number(overlay.parentElement!.dataset.page)
    overlay.querySelectorAll('.box:not(.drafting)').forEach((n) => n.remove())
    store.get(pageIndex).forEach((box, i) => overlay.append(boxElement(box, pageIndex, i)))
  }
}

function boxElement(box: Box, page: number, i: number): HTMLElement {
  const el = document.createElement('div')
  el.className = `box ${box.source}`
  if (selected?.id === box.id) el.classList.add('selected')
  Object.assign(el.style, pct(box))
  el.tabIndex = 0
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', `Redaction ${i + 1} on page ${page + 1}${box.label ? `, ${box.label}` : ''}. Press Delete to remove.`)
  if (box.label) el.title = box.label

  const remove = document.createElement('button')
  remove.className = 'box-remove'
  remove.type = 'button'
  remove.textContent = '✕'
  remove.setAttribute('aria-label', 'Remove this redaction')
  remove.addEventListener('pointerdown', (e) => e.stopPropagation())
  remove.addEventListener('click', (e) => {
    e.stopPropagation()
    store.remove(page, box.id)
  })
  el.append(remove)

  el.addEventListener('pointerdown', (e) => e.stopPropagation())
  el.addEventListener('click', () => select(page, box.id))
  el.addEventListener('focus', () => select(page, box.id, false))
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      store.remove(page, box.id)
    }
  })
  return el
}

function select(page: number, id: string, redraw = true) {
  selected = { page, id }
  if (redraw) drawBoxes()
}

const pct = (b: Pick<Box, 'x' | 'y' | 'w' | 'h'>) => ({
  left: `${b.x * 100}%`,
  top: `${b.y * 100}%`,
  width: `${b.w * 100}%`,
  height: `${b.h * 100}%`,
})

function attachDrawing(overlay: HTMLElement, page: number) {
  let start: { x: number; y: number } | null = null
  let draft: HTMLElement | null = null

  const point = (e: PointerEvent) => {
    const r = overlay.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  overlay.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    selected = null
    overlay.setPointerCapture(e.pointerId)
    start = point(e)
    draft = document.createElement('div')
    draft.className = 'box manual drafting'
    overlay.append(draft)
  })
  overlay.addEventListener('pointermove', (e) => {
    if (!start || !draft) return
    const p = point(e)
    Object.assign(draft.style, pct(boxFromPoints(start.x, start.y, p.x, p.y)))
  })
  const finish = (e: PointerEvent) => {
    if (!start || !draft) return
    const p = point(e)
    const box = boxFromPoints(start.x, start.y, p.x, p.y)
    draft.remove()
    draft = null
    start = null
    // Ignore accidental clicks; real boxes are at least a few pixels.
    if (box.w > 0.004 && box.h > 0.004) {
      const id = newId()
      store.add(page, { ...box, id, source: 'manual' })
      selected = { page, id }
      drawBoxes()
    } else {
      drawBoxes()
    }
  }
  overlay.addEventListener('pointerup', finish)
  overlay.addEventListener('pointercancel', finish)
}

// ------------------------------------------------------------------ auto-detect

/** Glyph widths from a metric-compatible sans font, so boxes line up with words mid-line. */
const measure: Measure = (() => {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.font = '100px Helvetica, Arial, "Liberation Sans", sans-serif'
  return (text) => ctx.measureText(text).width
})()

els.find.addEventListener('click', async () => {
  if (!doc) return
  const kinds = new Set([...document.querySelectorAll<HTMLInputElement>('input[name=kind]:checked')].map((i) => i.value))
  const patterns: Pattern[] = BUILT_IN.filter((p) => kinds.has(p.kind))
  for (const term of els.terms.value.split(',')) {
    const p = customPattern(term)
    if (p) patterns.push(p)
  }
  if (patterns.length === 0) {
    els.findResult.textContent = 'Pick at least one thing to find.'
    return
  }

  els.find.disabled = true
  const counts = new Map<string, number>()
  let added = 0
  let pagesWithText = 0
  for (const page of doc.pages) {
    const runs = await page.textRuns()
    if (runs.length) pagesWithText++
    const existing = store.get(page.index)
    const boxes: Box[] = []
    for (const line of buildLines(runs)) {
      for (const match of findMatches(line.text, patterns)) {
        for (const b of boxesForRange(line, match.start, match.end, measure)) {
          // Skip boxes that are already covered (running Find twice shouldn't duplicate).
          const dup = [...existing, ...boxes].some((o) => Math.abs(o.x - b.x) < 0.002 && Math.abs(o.y - b.y) < 0.002)
          if (dup) continue
          boxes.push({ ...b, id: newId(), source: 'auto', label: match.kind })
          added++
        }
        counts.set(match.kind, (counts.get(match.kind) ?? 0) + 1)
      }
    }
    store.add(page.index, ...boxes)
  }
  els.find.disabled = false

  if (pagesWithText === 0) {
    els.findResult.textContent = 'This PDF has no selectable text (it may be a scan). Draw boxes manually.'
  } else if (counts.size === 0) {
    els.findResult.textContent = 'Nothing found. Review the pages anyway: names and addresses need manual boxes.'
  } else {
    const labels: Record<string, string> = { email: 'email', phone: 'phone', ssn: 'SSN', card: 'card', custom: 'match' }
    const parts = [...counts].map(([k, n]) => `${n} ${labels[k]}${n === 1 ? '' : k === 'custom' ? 'es' : 's'}`)
    els.findResult.textContent = `Marked ${parts.join(', ')}${added === 0 ? ' (already marked)' : ''}. Review before exporting.`
  }
})

// ------------------------------------------------------------------ toolbar + export

els.undo.addEventListener('click', () => store.undo())
els.clear.addEventListener('click', () => store.clear())
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !els.workspace.hidden) {
    e.preventDefault()
    store.undo()
  }
  if (e.key === 'Escape' && selected) {
    selected = null
    drawBoxes()
  }
})

els.exportButton.addEventListener('click', async () => {
  if (!doc) return
  els.exportButton.disabled = true
  try {
    const result = await doc.exportRedacted(store.all(), (m) => setStatus(m))
    download(result.blob, result.fileName)
    if (doc.kind === 'pdf') {
      setStatus(
        result.remainingText === 0
          ? '✓ Verified: the exported PDF contains no text layer, fonts or original metadata.'
          : `Warning: ${result.remainingText} characters of text remain.`,
        result.remainingText === 0 ? 'ok' : 'error',
      )
    } else {
      setStatus('✓ Exported. Location, camera and other metadata were removed.', 'ok')
    }
  } catch (err) {
    setStatus(`Export failed: ${(err as Error).message}`, 'error')
  } finally {
    els.exportButton.disabled = false
  }
})

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

function setStatus(message: string, tone: 'ok' | 'error' | '' = '') {
  els.status.textContent = message
  els.status.dataset.tone = tone
}

function renderMetadata() {
  const meta = doc?.metadata
  els.metadata.hidden = !meta
  if (!meta) return
  const rows: [string, string][] = []
  if (meta.gps) rows.push(['Location', `${meta.gps.lat}, ${meta.gps.lon}`])
  if (meta.make || meta.model) rows.push(['Device', [meta.make, meta.model].filter(Boolean).join(' ')])
  if (meta.takenAt) rows.push(['Taken', meta.takenAt])
  if (meta.software) rows.push(['Software', meta.software])
  els.metadataList.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = v
      return [dt, dd]
    }),
  )
}

function refresh() {
  const n = store.count()
  els.count.textContent = String(n)
  els.undo.disabled = !store.canUndo()
  els.clear.disabled = n === 0
  // Images can be exported with zero boxes just to strip their metadata.
  els.exportButton.disabled = !doc || (doc.kind === 'pdf' && n === 0)
  els.exportButton.textContent = doc?.kind === 'image' && n === 0 ? 'Export without metadata' : 'Export redacted file'
  drawBoxes()
}
store.subscribe(refresh)

// ------------------------------------------------------------------ offline support

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js'))
}
