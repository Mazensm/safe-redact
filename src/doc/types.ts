import type { ExifSummary } from '../core/exif'
import type { Box, TextRun } from '../core/geometry'

export interface DocPage {
  index: number
  /** Natural size (PDF points, or image pixels). */
  width: number
  height: number
  render(canvas: HTMLCanvasElement, scale: number): Promise<void>
  /** Positioned text, for auto-detect. Images have none. */
  textRuns(): Promise<TextRun[]>
}

export interface ExportResult {
  blob: Blob
  fileName: string
  /** Characters of extractable text left in the output (PDF only). */
  remainingText?: number
}

export interface LoadedDocument {
  kind: 'pdf' | 'image'
  name: string
  pages: DocPage[]
  metadata?: ExifSummary | null
  exportRedacted(boxes: Map<number, Box[]>, onProgress?: (message: string) => void): Promise<ExportResult>
  destroy(): void
}
