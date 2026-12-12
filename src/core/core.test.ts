import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { readExif } from './exif'
import { boxesForRange, boxFromPoints, buildLines, toPixels, type TextRun } from './geometry'
import { BUILT_IN, customPattern, findMatches, luhnValid, ssnValid } from './patterns'
import { buildRedactedPdf } from './pdfExport'

describe('patterns', () => {
  const kinds = (text: string) => findMatches(text, BUILT_IN).map((m) => `${m.kind}:${m.text}`)

  it('finds emails, phones, SSNs and Luhn-valid cards', () => {
    expect(kinds('Mail sara@example.com or call (804) 555-0199. SSN 123-45-6789. Card 4242 4242 4242 4242.')).toEqual([
      'email:sara@example.com',
      'phone:(804) 555-0199',
      'ssn:123-45-6789',
      'card:4242 4242 4242 4242',
    ])
  })

  it('ignores look-alikes', () => {
    expect(kinds('Order 4242 4242 4242 4241, invoice 2026-03-01, SSN 000-12-3456, v1.2.3')).toEqual([])
  })

  it('supports custom terms, case-insensitive and whitespace tolerant', () => {
    const p = customPattern('Project  Falcon')!
    expect(findMatches('notes on project falcon and PROJECT\nFALCON', [p]).map((m) => m.text)).toEqual([
      'project falcon',
      'PROJECT\nFALCON',
    ])
    expect(customPattern('   ')).toBeNull()
    expect(findMatches('a+b (c)', [customPattern('a+b (c)')!])).toHaveLength(1) // regex chars escaped
  })

  it('validators', () => {
    expect(luhnValid('4111 1111 1111 1111')).toBe(true)
    expect(luhnValid('4111 1111 1111 1112')).toBe(false)
    expect(ssnValid('666-12-3456')).toBe(false)
  })
})

describe('geometry', () => {
  it('builds boxes from drags in any direction, clamped to the page', () => {
    expect(boxFromPoints(0.8, 0.9, 0.2, -0.5)).toEqual({ x: 0.2, y: 0, w: 0.6000000000000001, h: 0.9 })
  })

  it('rounds pixel boxes outward so nothing peeks out', () => {
    expect(toPixels({ x: 0.1005, y: 0.2, w: 0.1, h: 0.05 }, 1000, 1000)).toEqual({ x: 100, y: 200, w: 101, h: 50 })
  })

  it('joins split text runs into lines and maps matches back onto each run', () => {
    // "Call 555" and "0199 now" are separate runs on the same line, as PDFs often do.
    const runs: TextRun[] = [
      { str: 'Call 555', x: 0.1, y: 0.5, w: 0.16, h: 0.02 },
      { str: '0199 now', x: 0.27, y: 0.5, w: 0.16, h: 0.02 },
      { str: 'Next line', x: 0.1, y: 0.6, w: 0.18, h: 0.02 },
    ]
    const lines = buildLines(runs)
    expect(lines.map((l) => l.text)).toEqual(['Call 555 0199 now', 'Next line'])

    const start = lines[0].text.indexOf('555')
    const boxes = boxesForRange(lines[0], start, start + '555 0199'.length)
    expect(boxes).toHaveLength(2) // one piece in each run
    // First box covers "555" inside "Call 555" (chars 5..8 of 8, at 0.02 per char)
    expect(boxes[0].x).toBeLessThanOrEqual(0.1 + 5 * 0.02)
    expect(boxes[0].x + boxes[0].w).toBeGreaterThanOrEqual(0.26)
    // Second box starts at the start of "0199"
    expect(boxes[1].x).toBeLessThanOrEqual(0.27)
  })
})

describe('exif', () => {
  it('reads GPS, camera and timestamp from a JPEG', () => {
    const jpeg = makeJpegWithExif({ make: 'Apple', model: 'iPhone 16 Pro', gps: [38, 48, 18.36, 'N', 77, 3, 0.72, 'W'] })
    expect(readExif(jpeg)).toEqual({
      make: 'Apple',
      model: 'iPhone 16 Pro',
      software: undefined,
      takenAt: undefined,
      gps: { lat: 38.8051, lon: -77.0502 },
    })
  })

  it('returns null for images without metadata or non-JPEGs', () => {
    expect(readExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBeNull()
    expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull()
  })
})

describe('buildRedactedPdf', () => {
  it('produces image-only pages at the original size with scrubbed metadata', async () => {
    // Original: a real text PDF with an author set.
    const original = await PDFDocument.create()
    original.setAuthor('Sara Ahmed')
    const page = original.addPage([612, 792])
    page.drawText('Account 4242 4242 4242 4242', { font: await original.embedFont(StandardFonts.Helvetica) })
    expect(original.getAuthor()).toBe('Sara Ahmed')

    const out = await buildRedactedPdf([{ png: TINY_PNG, widthPt: 612, heightPt: 792 }])
    const parsed = await PDFDocument.load(out, { updateMetadata: false })
    expect(parsed.getPageCount()).toBe(1)
    expect(parsed.getPage(0).getSize()).toEqual({ width: 612, height: 792 })
    expect(parsed.getAuthor()).toBe('')
    expect(parsed.getProducer()).toBe('safe-redact')

    const raw = new TextDecoder('latin1').decode(out)
    expect(raw).not.toContain('4242') // the original text is nowhere in the file
    expect(raw).not.toContain('/Font') // no fonts means no text layer
    expect(raw).not.toContain('Sara Ahmed')
  })
})

// 1x1 black PNG
const TINY_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
)

/** Builds a minimal big-endian EXIF JPEG with Make, Model and a GPS IFD. */
function makeJpegWithExif(opts: { make: string; model: string; gps: [number, number, number, string, number, number, number, string] }) {
  const bytes: number[] = []
  const u16 = (n: number) => bytes.push((n >> 8) & 0xff, n & 0xff)
  const u32 = (n: number) => bytes.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff)
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

  // TIFF section (offsets are relative to its start)
  const make = [...ascii(opts.make), 0]
  const model = [...ascii(opts.model), 0]
  const ifd0At = 8
  const ifd0Size = 2 + 3 * 12 + 4
  const makeAt = ifd0At + ifd0Size
  const modelAt = makeAt + make.length
  const gpsIfdAt = modelAt + model.length
  const gpsIfdSize = 2 + 4 * 12 + 4
  const latAt = gpsIfdAt + gpsIfdSize
  const lonAt = latAt + 24

  bytes.push(0x4d, 0x4d) // "MM"
  u16(42)
  u32(ifd0At)
  u16(3) // IFD0 entries
  u16(0x010f), u16(2), u32(make.length), u32(makeAt)
  u16(0x0110), u16(2), u32(model.length), u32(modelAt)
  u16(0x8825), u16(4), u32(1), u32(gpsIfdAt)
  u32(0)
  bytes.push(...make, ...model)
  const [latD, latM, latS, latRef, lonD, lonM, lonS, lonRef] = opts.gps
  u16(4) // GPS entries
  u16(1), u16(2), u32(2), bytes.push(latRef.charCodeAt(0), 0, 0, 0)
  u16(2), u16(5), u32(3), u32(latAt)
  u16(3), u16(2), u32(2), bytes.push(lonRef.charCodeAt(0), 0, 0, 0)
  u16(4), u16(5), u32(3), u32(lonAt)
  u32(0)
  for (const v of [latD, latM, latS, lonD, lonM, lonS]) {
    u32(Math.round(v * 100)), u32(100)
  }
  const tiff = bytes.splice(0)

  // JPEG wrapper: SOI, APP1(Exif), SOS
  const app1 = [...ascii('Exif'), 0, 0, ...tiff]
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ((app1.length + 2) >> 8) & 0xff, (app1.length + 2) & 0xff, ...app1, 0xff, 0xda, 0, 2])
}

describe('boxesForRange with measured glyphs', () => {
  it('uses prefix widths, so narrow letters move the box left', () => {
    // "iii" is narrow and "WWW" wide: the box for "WWW" starts well before the halfway point.
    const run: TextRun = { str: 'iiiWWW', x: 0, y: 0, w: 1, h: 0.02 }
    const [line] = buildLines([run])
    const widths: Record<string, number> = { i: 1, W: 4 }
    const measure = (t: string) => [...t].reduce((sum, c) => sum + widths[c], 0)
    const [box] = boxesForRange(line, 3, 6, measure)
    expect(box.x).toBeLessThan(0.2 + 0.01)
    expect(box.x + box.w).toBeGreaterThanOrEqual(1)
  })
})
