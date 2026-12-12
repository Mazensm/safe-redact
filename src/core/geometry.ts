/**
 * Boxes are stored in normalized page coordinates (0..1 from the top-left), so they stay
 * correct at any zoom level and map exactly onto the full-resolution export.
 */
export interface Box {
  id: string
  x: number
  y: number
  w: number
  h: number
  source: 'manual' | 'auto'
  label?: string
}

let counter = 0
export const newId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n))
}

/** Box from two drag points (any direction), clamped to the page. */
export function boxFromPoints(ax: number, ay: number, bx: number, by: number): Omit<Box, 'id' | 'source'> {
  const x1 = clamp01(Math.min(ax, bx))
  const y1 = clamp01(Math.min(ay, by))
  const x2 = clamp01(Math.max(ax, bx))
  const y2 = clamp01(Math.max(ay, by))
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

export function toPixels(box: Pick<Box, 'x' | 'y' | 'w' | 'h'>, width: number, height: number) {
  // Round outward so a box never leaves a 1px sliver of the thing it's hiding.
  const x = Math.floor(box.x * width)
  const y = Math.floor(box.y * height)
  return { x, y, w: Math.ceil((box.x + box.w) * width) - x, h: Math.ceil((box.y + box.h) * height) - y }
}

export function pad(box: Pick<Box, 'x' | 'y' | 'w' | 'h'>, px: number, py: number) {
  return boxFromPoints(box.x - px, box.y - py, box.x + box.w + px, box.y + box.h + py)
}

/** A run of text on a page with its normalized bounding box (what PDF text extraction gives us). */
export interface TextRun {
  str: string
  x: number
  y: number
  w: number
  h: number
}

interface Line {
  runs: TextRun[]
  text: string
  /** start offset of each run within `text` */
  offsets: number[]
}

/** Groups runs that share a baseline into lines, left to right, so matches can span runs
 * (PDFs often split "555 0199" into separate pieces). */
export function buildLines(runs: TextRun[]): Line[] {
  const sorted = [...runs].filter((r) => r.str.length > 0).sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: TextRun[][] = []
  for (const run of sorted) {
    const last = lines[lines.length - 1]
    const ref = last?.[0]
    if (ref && Math.abs(ref.y + ref.h - (run.y + run.h)) < Math.max(ref.h, run.h) * 0.5) last.push(run)
    else lines.push([run])
  }
  return lines.map((lineRuns) => {
    lineRuns.sort((a, b) => a.x - b.x)
    let text = ''
    const offsets: number[] = []
    lineRuns.forEach((r, i) => {
      if (i > 0) {
        const prev = lineRuns[i - 1]
        const gap = r.x - (prev.x + prev.w)
        if (gap > r.h * 0.15 && !text.endsWith(' ') && !r.str.startsWith(' ')) text += ' '
      }
      offsets.push(text.length)
      text += r.str
    })
    return { runs: lineRuns, text, offsets }
  })
}

/** Measures the relative width of a string. Only ratios matter, so any font size works. */
export type Measure = (text: string) => number

const proportional: Measure = (text) => text.length

/**
 * Converts a character range in a line into boxes. pdf.js gives the width of each run but
 * not of each glyph, so the position inside a run comes from the ratio of measured prefix
 * widths (canvas `measureText` in the browser, character count as a fallback). Boxes are
 * then padded slightly so an estimate errs on the side of covering more.
 */
export function boxesForRange(line: Line, start: number, end: number, measure: Measure = proportional): Omit<Box, 'id' | 'source'>[] {
  const out: Omit<Box, 'id' | 'source'>[] = []
  line.runs.forEach((run, i) => {
    const runStart = line.offsets[i]
    const runEnd = runStart + run.str.length
    const s = Math.max(start, runStart)
    const e = Math.min(end, runEnd)
    if (s >= e) return
    const total = measure(run.str) || run.str.length
    const at = (n: number) => run.x + (run.w * measure(run.str.slice(0, n))) / total
    const x1 = at(s - runStart)
    const x2 = at(e - runStart)
    const avgChar = run.w / run.str.length
    out.push(pad({ x: x1, y: run.y, w: x2 - x1, h: run.h }, avgChar * 0.3, run.h * 0.12))
  })
  return out
}
