# safe-redact

**Real redaction for PDFs and photos, entirely in your browser.** Live: https://mazensm.github.io/safe-redact/

Most "redacted" PDFs aren't. Drawing a black rectangle in a PDF editor leaves the original text in the file, so anyone can select it and copy it out. This keeps happening in court filings and government releases. safe-redact fixes it at the source: every page is flattened to pixels with the boxes burned in, the result is rebuilt as a new PDF with no text layer, fonts, or original metadata, and then the app **re-opens its own output to verify that zero characters of text remain** before telling you it's safe.

It also strips the hidden data from photos. A phone picture usually carries the GPS coordinates of where it was taken, which is a real problem for anyone sharing images of their home, kids, or an ID. safe-redact shows you what's leaking and re-encodes the image from raw pixels so none of it survives.

Nothing is uploaded. There's no server, a strict Content Security Policy blocks every outbound connection, and a service worker makes it work offline.

## Features

- **Auto-detect PII.** Emails, phone numbers, SSNs (with validity rules), and card numbers (Luhn-checked to avoid false positives), plus any custom words like names or addresses. Matches work across the separate text fragments PDFs split lines into.
- **Manual boxes.** Drag to draw, click to select, Delete to remove, Ctrl/Cmd+Z to undo. Hover a box to peek at what it covers.
- **Verified export.** About 200 dpi flattening, rebuilt with pdf-lib, then checked with pdf.js for any leftover text.
- **Photo metadata.** A built-in EXIF reader surfaces the GPS position, device, timestamp, and software before you share.
- **Accessible.** Keyboard operable, labelled controls, live status regions, and reduced-motion support.

## How it works

```
PDF ──pdf.js──► page canvas + positioned text runs
                    │                 │
                    │       buildLines → regex/Luhn/SSN match → glyph-measured boxes
                    ▼                 ▼
              user reviews / edits boxes (normalized 0..1 coordinates)
                    │
       render each page at 200 dpi → paint boxes (rounded outward) → PNG
                    │
       pdf-lib: new document, one image per page, blank metadata
                    │
       pdf.js re-opens the output → count text characters → must be 0
```

Boxes are stored in normalized page coordinates, so they stay correct at any zoom and map exactly onto the full-resolution export. Pixel conversion always rounds outward so a box can never leave a one-pixel sliver of what it hides.

## Stack

TypeScript (strict), Vite, pdf.js, pdf-lib, plain CSS, and no UI framework. Tested with Vitest for the core logic and Playwright for an end-to-end run that exports a real file and inspects its bytes.

```
src/core/     pure logic: patterns, geometry, EXIF parsing, PDF assembly (unit tested)
src/doc/      PDF and image loaders and exporters
src/editor/   box store with undo
src/main.ts   UI wiring
e2e/          Playwright test
```

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run e2e        # end-to-end (builds and serves the production bundle)
```

## Limitations

Scanned PDFs have no text layer, so auto-detect can't find anything in them and you'll need to draw boxes by hand (OCR is on the roadmap). The exported PDF is an image, so its text can't be selected, which is the point.

## License

MIT © Mazen Mohammed
