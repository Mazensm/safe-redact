import { PDFDocument } from 'pdf-lib'

export interface FlattenedPage {
  /** PNG of the page with redactions burned in. */
  png: Uint8Array
  /** Original page size in PDF points, so the output prints at the same size. */
  widthPt: number
  heightPt: number
}

/**
 * Builds the output PDF from flattened page images.
 *
 * This is what makes the redaction real: the output contains only pictures of the pages,
 * so the text, fonts, hidden layers, form fields, annotations, attachments and JavaScript of
 * the original are simply not there anymore. Document metadata is replaced too, since the
 * original's author, title and editing software can identify people.
 */
export async function buildRedactedPdf(pages: FlattenedPage[], now = new Date()): Promise<Uint8Array> {
  // updateMetadata: false stops pdf-lib from stamping its own producer and dates on save.
  const doc = await PDFDocument.create({ updateMetadata: false })
  for (const page of pages) {
    const image = await doc.embedPng(page.png)
    const p = doc.addPage([page.widthPt, page.heightPt])
    p.drawImage(image, { x: 0, y: 0, width: page.widthPt, height: page.heightPt })
  }
  doc.setTitle('Redacted document')
  doc.setAuthor('')
  doc.setSubject('')
  doc.setKeywords([])
  doc.setCreator('safe-redact')
  doc.setProducer('safe-redact')
  doc.setCreationDate(now)
  doc.setModificationDate(now)
  return doc.save()
}
