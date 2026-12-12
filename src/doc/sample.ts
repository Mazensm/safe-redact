import { PDFDocument, rgb, StandardFonts } from 'pdf-lib'

/** A fake two-page bank letter full of (made up) personal data, for trying the app. */
export async function makeSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setAuthor('Jordan Lee')
  doc.setTitle('Account verification letter')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const page1 = doc.addPage([612, 792])
  let y = 720
  const line = (page: typeof page1, text: string, opts: { size?: number; f?: typeof font; gap?: number } = {}) => {
    page.drawText(text, { x: 64, y, size: opts.size ?? 11, font: opts.f ?? font, color: rgb(0.1, 0.1, 0.12) })
    y -= opts.gap ?? 18
  }
  line(page1, 'Northbridge Community Bank', { size: 18, f: bold, gap: 28 })
  line(page1, 'Account verification letter', { size: 13, f: bold, gap: 30 })
  line(page1, 'Jordan Lee')
  line(page1, '1427 Maple Grove Ave, Alexandria, VA 22301')
  line(page1, 'jordan.lee@example.com   (703) 555-0148', { gap: 30 })
  line(page1, 'To whom it may concern,', { gap: 24 })
  line(page1, 'This letter confirms that Jordan Lee holds a checking account in good standing')
  line(page1, 'with Northbridge Community Bank. The applicant was verified using SSN 123-45-6789.', { gap: 24 })
  line(page1, 'Debit card on file: 4242 4242 4242 4242 (expires 08/29).')
  line(page1, 'Monthly direct deposit: $4,850.00 from Acme Logistics Inc.', { gap: 30 })
  line(page1, 'Please contact our verification team at verify@northbridge.example or')
  line(page1, '+1 (571) 555-0110 with any questions.', { gap: 40 })
  line(page1, 'Sincerely,')
  line(page1, 'Priya Raman, Branch Manager')

  const page2 = doc.addPage([612, 792])
  y = 720
  line(page2, 'Recent transactions', { size: 13, f: bold, gap: 26 })
  for (const t of [
    '11/02  Payroll deposit, Acme Logistics          +$2,425.00',
    '11/04  Rent payment, Maple Grove Apartments     -$1,650.00',
    '11/09  Transfer to savings ending 8821          -$300.00',
    '11/16  Payroll deposit, Acme Logistics          +$2,425.00',
    '11/21  Pharmacy, card 4242 4242 4242 4242        -$38.12',
  ]) {
    line(page2, t)
  }
  return doc.save()
}
