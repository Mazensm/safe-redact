/**
 * Minimal EXIF reader for JPEGs, so we can tell people what their photo is leaking
 * (GPS location, phone model, timestamp) before we strip it.
 *
 * JPEG -> APP1 "Exif\0\0" segment -> TIFF header (byte order) -> IFD0 -> Exif / GPS sub-IFDs.
 */

export interface ExifSummary {
  make?: string
  model?: string
  takenAt?: string
  software?: string
  gps?: { lat: number; lon: number }
}

const TAG = {
  make: 0x010f,
  model: 0x0110,
  software: 0x0131,
  dateTime: 0x0132,
  exifIfd: 0x8769,
  gpsIfd: 0x8825,
  dateTimeOriginal: 0x9003,
  gpsLatRef: 0x0001,
  gpsLat: 0x0002,
  gpsLonRef: 0x0003,
  gpsLon: 0x0004,
} as const

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

export function readExif(bytes: Uint8Array): ExifSummary | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null // not a JPEG

  let offset = 2
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return null
    const marker = view.getUint8(offset + 1)
    const length = view.getUint16(offset + 2)
    if (marker === 0xda) return null // start of scan: no more metadata
    if (marker === 0xe1 && readAscii(view, offset + 4, 4) === 'Exif') {
      return parseTiff(view, offset + 10)
    }
    offset += 2 + length
  }
  return null
}

function parseTiff(view: DataView, tiff: number): ExifSummary | null {
  const order = view.getUint16(tiff)
  const le = order === 0x4949 // "II" little endian, "MM" big endian
  if (!le && order !== 0x4d4d) return null
  const u16 = (o: number) => view.getUint16(o, le)
  const u32 = (o: number) => view.getUint32(o, le)

  const readIfd = (ifdOffset: number) => {
    const entries = new Map<number, { type: number; count: number; valueOffset: number }>()
    const start = tiff + ifdOffset
    if (start + 2 > view.byteLength) return entries
    const n = u16(start)
    for (let i = 0; i < n; i++) {
      const e = start + 2 + i * 12
      if (e + 12 > view.byteLength) break
      const type = u16(e + 2)
      const count = u32(e + 4)
      const size = (TYPE_SIZE[type] ?? 1) * count
      // Values of 4 bytes or less are stored inline; larger ones live at an offset.
      const valueOffset = size <= 4 ? e + 8 : tiff + u32(e + 8)
      entries.set(u16(e), { type, count, valueOffset })
    }
    return entries
  }

  const str = (entry?: { count: number; valueOffset: number }) =>
    entry ? readAscii(view, entry.valueOffset, entry.count).replace(/\0+$/, '').trim() || undefined : undefined
  const rationals = (entry?: { count: number; valueOffset: number }) =>
    entry
      ? Array.from({ length: entry.count }, (_, i) => {
          const den = u32(entry.valueOffset + i * 8 + 4)
          return den === 0 ? 0 : u32(entry.valueOffset + i * 8) / den
        })
      : undefined

  const ifd0 = readIfd(u32(tiff + 4))
  const summary: ExifSummary = {
    make: str(ifd0.get(TAG.make)),
    model: str(ifd0.get(TAG.model)),
    software: str(ifd0.get(TAG.software)),
    takenAt: str(ifd0.get(TAG.dateTime)),
  }

  const exifPtr = ifd0.get(TAG.exifIfd)
  if (exifPtr) {
    const exif = readIfd(u32(exifPtr.valueOffset))
    summary.takenAt = str(exif.get(TAG.dateTimeOriginal)) ?? summary.takenAt
  }

  const gpsPtr = ifd0.get(TAG.gpsIfd)
  if (gpsPtr) {
    const gps = readIfd(u32(gpsPtr.valueOffset))
    const lat = rationals(gps.get(TAG.gpsLat))
    const lon = rationals(gps.get(TAG.gpsLon))
    if (lat?.length === 3 && lon?.length === 3) {
      const toDeg = ([d, m, s]: number[]) => d + m / 60 + s / 3600
      const latSign = str(gps.get(TAG.gpsLatRef)) === 'S' ? -1 : 1
      const lonSign = str(gps.get(TAG.gpsLonRef)) === 'W' ? -1 : 1
      summary.gps = { lat: round(latSign * toDeg(lat)), lon: round(lonSign * toDeg(lon)) }
    }
  }

  const hasAnything = Object.values(summary).some((v) => v !== undefined)
  return hasAnything ? summary : null
}

function readAscii(view: DataView, offset: number, length: number): string {
  let s = ''
  for (let i = 0; i < length && offset + i < view.byteLength; i++) s += String.fromCharCode(view.getUint8(offset + i))
  return s
}

const round = (n: number) => Math.round(n * 1e5) / 1e5
