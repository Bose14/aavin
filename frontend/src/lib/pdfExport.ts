function escapePdfText(input: string): string {
  const ascii = String(input ?? '')
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export interface PdfTableInput {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: (string | number | null | undefined)[][];
  filename: string;
}

/** Build a multi-page A4 Landscape PDF table and trigger browser download. */
export function buildTablePdfBuffer(input: Omit<PdfTableInput, 'filename'>): Uint8Array {
  const PAGE_W = 842;
  const PAGE_H = 595;
  const MARGIN_X = 28;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const ROWS_PER_PAGE = 24;

  const colCount = Math.max(1, input.headers.length);
  const maxLens = input.headers.map((h, i) => {
    let max = Math.max(4, String(h).length);
    for (const r of input.rows) {
      const len = String(r[i] ?? '').length;
      if (len > max) max = len;
    }
    return Math.min(max, 28);
  });
  const totalLen = maxLens.reduce((s, v) => s + v, 0) || colCount;
  const colWidths = maxLens.map((l) => (l / totalLen) * CONTENT_W);

  const totalPages = Math.max(1, Math.ceil(input.rows.length / ROWS_PER_PAGE));
  const contentStreams: string[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const cmds: string[] = [];
    const drawText = (x: number, y: number, size: number, bold: boolean, text: string) => {
      const font = bold ? '/F2' : '/F1';
      cmds.push(`BT ${font} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(text)}) Tj ET`);
    };

    // Aavin primary blue header bar (#258bd6)
    cmds.push('0.145 0.545 0.839 rg');
    cmds.push(`${MARGIN_X} ${PAGE_H - 58} ${CONTENT_W} 32 re f`);
    cmds.push('1 1 1 rg');
    drawText(MARGIN_X + 12, PAGE_H - 39, 13, true, input.title);
    drawText(PAGE_W - 115, PAGE_H - 39, 9, false, `Page ${pageIdx + 1} of ${totalPages}`);

    let y = PAGE_H - 76;
    if (input.subtitle) {
      cmds.push('0.25 0.28 0.35 rg');
      drawText(MARGIN_X, y, 9.5, false, input.subtitle.slice(0, 140));
      y -= 18;
    }

    // Table header
    cmds.push('0.93 0.95 0.98 rg');
    cmds.push(`${MARGIN_X} ${y - 5} ${CONTENT_W} 19 re f`);
    cmds.push('0.12 0.16 0.24 rg');
    let cx = MARGIN_X + 4;
    for (let c = 0; c < colCount; c++) {
      const maxChars = Math.max(3, Math.floor((colWidths[c] - 6) / 4.8));
      const label = String(input.headers[c] ?? '').slice(0, maxChars);
      drawText(cx, y, 8, true, label);
      cx += colWidths[c];
    }
    y -= 20;

    const slice = input.rows.slice(pageIdx * ROWS_PER_PAGE, (pageIdx + 1) * ROWS_PER_PAGE);
    if (slice.length === 0) {
      cmds.push('0.4 0.45 0.52 rg');
      drawText(MARGIN_X + 6, y - 6, 9.5, false, 'No records found for the selected period.');
    } else {
      for (let r = 0; r < slice.length; r++) {
        const row = slice[r];
        if (r % 2 === 1) {
          cmds.push('0.97 0.98 0.99 rg');
          cmds.push(`${MARGIN_X} ${y - 4} ${CONTENT_W} 17 re f`);
        }
        cmds.push('0.1 0.12 0.18 rg');
        cx = MARGIN_X + 4;
        for (let c = 0; c < colCount; c++) {
          const maxChars = Math.max(3, Math.floor((colWidths[c] - 6) / 4.6));
          const val = String(row[c] ?? '—').slice(0, maxChars);
          drawText(cx, y, 8, false, val);
          cx += colWidths[c];
        }
        y -= 17;
      }
    }

    // Footer
    cmds.push('0.45 0.5 0.56 rg');
    drawText(MARGIN_X, 18, 7.5, false, 'Aavin Milk Operations - Generated PDF Report');

    contentStreams.push(cmds.join('\n'));
  }

  const objects: string[] = [];
  const pageObjIds: number[] = [];
  let nextObjId = 4;
  const f1Id = nextObjId++;
  const f2Id = nextObjId++;

  for (const stream of contentStreams) {
    const contentId = nextObjId++;
    const pageId = nextObjId++;
    pageObjIds.push(pageId);
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`;
  }

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjIds.length} >>`;
  objects[f1Id] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[f2Id] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  const totalObjs = nextObjId - 1;
  for (let i = 1; i <= totalObjs; i++) {
    offsets[i] = pdf.length;
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= totalObjs; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}

export function downloadTableAsPdf(input: PdfTableInput): void {
  const bytes = buildTablePdfBuffer(input);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = input.filename.endsWith('.pdf') ? input.filename : `${input.filename}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
