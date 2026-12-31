# pdfkit: Universal PDF's engine, as used by Universal Business

Scan, compare, redact and lock are Universal PDF's own code, copied from
`Universal_PDF/src/lib` so the two apps do these things the same way. Each file
names the commit it came from.

- Fix a bug in Universal PDF first, then copy the file again.
- Two things differ here: imports (no `.ts` endings; `words.ts` stands in for
  Universal PDF's translator and hands back the key), and `scan.ts` has no HEIC
  decoder.
- The tests beside these files (`pdfkit.test.ts`) check what matters to this
  app: a locked file opens only with its password, and a blacked-out page
  leaves none of its words behind.
