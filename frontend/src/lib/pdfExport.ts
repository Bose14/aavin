function escapePdfText(input: string): string {
  const ascii = String(input ?? '')
    .replace(/\u20B9/g, 'Rs.')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export interface PdfHeaderGroup {
  label: string;
  span: number;
}

export interface PdfTableSection {
  title?: string;
  headers: string[];
  headerGroups?: PdfHeaderGroup[];
  colWidths?: number[];
  rows: (string | number | null | undefined)[][];
}

export interface PdfTableInput {
  title: string;
  subtitle?: string;
  headers: string[];
  headerGroups?: PdfHeaderGroup[];
  colWidths?: number[];
  rows: (string | number | null | undefined)[][];
  extraTables?: PdfTableSection[];
  /** Lines printed under the table on the last page (a note, signature titles). */
  footer?: string[];
  /** Column numbers (from 0) whose negative figures are printed in red. */
  redNegativeCols?: number[];
  /** True for any other figure to print in red; gets the row passed in `rows` and the column number. */
  isRed?: (row: (string | number | null | undefined)[], col: number) => boolean;
  filename: string;
  /** Centred heading lines printed above the table in place of the one-line title. */
  heading?: string[];
}

const isNumericCell = (v: string) => /^-?[\d,]+(\.\d+)?%?$/.test(v.trim());
const isTotalRow = (row: (string | number | null | undefined)[]) =>
  row.slice(0, 10).some((c) => /^(TOTAL|GRAND TOTAL)\b/i.test(String(c ?? '').trim()));
const isDateSeparatorRow = (row: (string | number | null | undefined)[]) =>
  /^\d{2}\/\d{2}\/\d{4}$/.test(String(row[0] ?? '').trim()) && row.slice(1).every((c) => c == null || String(c).trim() === '');

function wrapLines(text: string, maxChars: number, maxLines = 3): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur.slice(0, maxChars));
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur.slice(0, maxChars));
  return lines;
}

function approxWidth(text: string, size: number, bold: boolean): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '.' || ch === ',' || ch === ':' || ch === ' ' || ch === 'i' || ch === 'l') w += 0.28;
    else if (ch === '-' || ch === '/' || ch === '(' || ch === ')') w += 0.34;
    else if (ch >= '0' && ch <= '9') w += 0.556;
    else if (ch === '%') w += 0.889;
    else if (ch >= 'A' && ch <= 'Z') w += bold ? 0.72 : 0.67;
    else w += bold ? 0.56 : 0.52;
  }
  return w * size;
}

/** Build a multi-page Landscape PDF table styled like an Excel sheet and trigger browser download. */
export function buildTablePdfBuffer(input: Omit<PdfTableInput, 'filename'>): Uint8Array {
  const sections: PdfTableSection[] = [
    { headers: input.headers, headerGroups: input.headerGroups, colWidths: input.colWidths, rows: input.rows },
    ...(input.extraTables ?? []),
  ];
  const maxCols = Math.max(1, ...sections.map((s) => s.headers.length));
  const PAGE_W = maxCols > 32 ? 1680 : maxCols > 22 ? 1220 : maxCols > 15 ? 980 : 842;
  const PAGE_H = maxCols > 32 ? 740 : 595;
  const MARGIN_X = 20;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const ROW_H = 16;
  const ROWS_PER_PAGE = Math.max(20, Math.floor((PAGE_H - 135) / ROW_H)) - (input.footer ? input.footer.length + 1 : 0) - (input.heading?.length ?? 0);

  const pageSpecs: Array<{ section: PdfTableSection; slice: (string | number | null | undefined)[][] }> = [];
  for (const rawSection of sections) {
    const cleanRows = rawSection.rows.filter((r) => !isDateSeparatorRow(r));
    const section = { ...rawSection, rows: cleanRows };
    const totalSecPages = Math.max(1, Math.ceil(section.rows.length / ROWS_PER_PAGE));
    for (let p = 0; p < totalSecPages; p++) {
      pageSpecs.push({ section, slice: section.rows.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE) });
    }
  }
  const totalPages = pageSpecs.length;
  const contentStreams: string[] = [];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const { section, slice } = pageSpecs[pageIdx];
    const colCount = Math.max(1, section.headers.length);
    const fontSize = colCount > 32 ? 6.2 : colCount > 22 ? 6.8 : colCount > 15 ? 7.2 : 8;
    const charW = fontSize * 0.56;
    const maxLens = section.colWidths && section.colWidths.length === colCount
      ? section.colWidths
      : section.headers.map((h, i) => {
          let max = Math.max(5, Math.min(String(h).length, 16));
          for (const r of section.rows) {
            const len = String(r[i] ?? '').length;
            if (len > max) max = len;
          }
          return Math.min(max, 26);
        });
    const totalLen = maxLens.reduce((s, v) => s + v, 0) || colCount;
    const colWidths = maxLens.map((l) => (l / totalLen) * CONTENT_W);
    const colLefts: number[] = [];
    let accX = MARGIN_X;
    for (let c = 0; c < colCount; c++) {
      colLefts.push(accX);
      accX += colWidths[c];
    }

    const cmds: string[] = [];
    const drawText = (x: number, y: number, size: number, bold: boolean, text: string) => {
      const font = bold ? '/F2' : '/F1';
      cmds.push(`BT ${font} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(text)}) Tj ET`);
    };
    const drawLine = (x1: number, y1: number, x2: number, y2: number) => {
      cmds.push(`${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S`);
    };

    // Excel-style clean bold sheet title row (no page counter or footer chrome)
    const titleText = section.title ? `${input.title} - ${section.title}` : input.title;
    cmds.push('0.06 0.09 0.16 rg');
    let y = PAGE_H - 48;
    if (input.heading?.length) {
      input.heading.forEach((line, i) => drawText((PAGE_W - approxWidth(line, 12.5, true)) / 2, PAGE_H - 32 - i * 17, 12.5, true, line));
      y -= input.heading.length * 17 - 8;
    } else {
      drawText(MARGIN_X, PAGE_H - 32, 11.5, true, titleText);
    }
    if (input.subtitle) {
      cmds.push('0.25 0.28 0.35 rg');
      drawText(MARGIN_X, y, 8.5, false, input.subtitle.slice(0, 180));
      y -= 14;
    }

    const HEAD_H = 34;
    cmds.push('0.55 w 0.65 0.70 0.76 RG');

    // Optional grouped header row (matches Excel merged top header)
    if (section.headerGroups && section.headerGroups.length > 0) {
      const grpH = 18;
      cmds.push('0.88 0.92 0.96 rg');
      cmds.push(`${MARGIN_X} ${y - 4} ${CONTENT_W} ${grpH} re f`);
      cmds.push('0.08 0.12 0.20 rg');
      let colCursor = 0;
      for (const grp of section.headerGroups) {
        if (colCursor >= colCount) break;
        const span = Math.min(grp.span, colCount - colCursor);
        let spanW = 0;
        for (let k = 0; k < span; k++) spanW += colWidths[colCursor + k];
        const gx = colLefts[colCursor];
        if (grp.label) {
          const lbl = grp.label.slice(0, Math.max(3, Math.floor((spanW - 6) / charW)));
          const tw = approxWidth(lbl, fontSize, true);
          drawText(gx + Math.max(3, (spanW - tw) / 2), y + 1, fontSize, true, lbl);
        }
        drawLine(gx, y - 4, gx, y - 4 + grpH);
        colCursor += span;
      }
      drawLine(MARGIN_X + CONTENT_W, y - 4, MARGIN_X + CONTENT_W, y - 4 + grpH);
      drawLine(MARGIN_X, y - 4 + grpH, MARGIN_X + CONTENT_W, y - 4 + grpH);
      drawLine(MARGIN_X, y - 4, MARGIN_X + CONTENT_W, y - 4);
      y -= grpH;
    }

    // Column header row (centered, up to 3-line wrap matching Excel)
    const headerBottom = y - 20;
    cmds.push('0.94 0.96 0.98 rg');
    cmds.push(`${MARGIN_X} ${headerBottom} ${CONTENT_W} ${HEAD_H} re f`);
    cmds.push('0.08 0.12 0.20 rg');
    for (let c = 0; c < colCount; c++) {
      const maxChars = Math.max(3, Math.floor((colWidths[c] - 4) / charW));
      const lines = wrapLines(String(section.headers[c] ?? ''), maxChars, 3);
      const lineStep = fontSize + 2;
      const startY = headerBottom + (HEAD_H + (lines.length - 1) * lineStep) / 2 - fontSize * 0.35;
      lines.forEach((ln, idx) => {
        const tw = approxWidth(ln, fontSize, true);
        const cx = colLefts[c] + Math.max(2, (colWidths[c] - tw) / 2);
        drawText(cx, startY - idx * lineStep, fontSize, true, ln);
      });
    }
    drawLine(MARGIN_X, headerBottom + HEAD_H, MARGIN_X + CONTENT_W, headerBottom + HEAD_H);
    drawLine(MARGIN_X, headerBottom, MARGIN_X + CONTENT_W, headerBottom);
    y = headerBottom - ROW_H;

    if (slice.length === 0) {
      cmds.push('0.4 0.45 0.52 rg');
      drawText(MARGIN_X + 6, y + 5, 9, false, 'No records found for the selected period.');
      drawLine(MARGIN_X, y, MARGIN_X + CONTENT_W, y);
      drawLine(MARGIN_X, headerBottom, MARGIN_X, y);
      drawLine(MARGIN_X + CONTENT_W, headerBottom, MARGIN_X + CONTENT_W, y);
    } else {
      for (let r = 0; r < slice.length; r++) {
        const row = slice[r];
        const total = isTotalRow(row);
        const dateRow = isDateSeparatorRow(row);
        if (total) {
          // Exact Excel #E8F4FC highlight fill on TOTAL rows
          cmds.push('0.910 0.957 0.988 rg');
          cmds.push(`${MARGIN_X} ${y} ${CONTENT_W} ${ROW_H} re f`);
        }
        const bold = total || dateRow;
        cmds.push(bold ? '0.05 0.08 0.14 rg' : '0.10 0.13 0.18 rg');
        for (let c = 0; c < colCount; c++) {
          const raw = row[c];
          const str = raw == null || raw === '' ? '' : String(raw);
          const maxChars = Math.max(3, Math.floor((colWidths[c] - 4) / charW));
          const val = str.slice(0, maxChars);
          if (val) {
            if (!dateRow && isNumericCell(val)) {
              const tw = approxWidth(val, fontSize, bold);
              const rx = Math.max(colLefts[c] + 2, colLefts[c] + colWidths[c] - 2 - tw);
              const red = (val.startsWith('-') && input.redNegativeCols?.includes(c)) || input.isRed?.(row, c);
              if (red) cmds.push('0.75 0.05 0.05 rg');
              drawText(rx, y + 5, fontSize, bold, val);
              if (red) cmds.push('0.10 0.13 0.18 rg');
            } else {
              drawText(colLefts[c] + 2, y + 5, fontSize, bold, val);
            }
          }
        }
        drawLine(MARGIN_X, y, MARGIN_X + CONTENT_W, y);
        y -= ROW_H;
      }
      const gridBottom = y + ROW_H;
      const gridTop = headerBottom + HEAD_H;
      for (let c = 0; c < colCount; c++) drawLine(colLefts[c], gridTop, colLefts[c], gridBottom);
      drawLine(MARGIN_X + CONTENT_W, gridTop, MARGIN_X + CONTENT_W, gridBottom);
    }

    if (pageIdx === totalPages - 1) {
      cmds.push('0.10 0.13 0.18 rg');
      (input.footer ?? []).forEach((line, i) => drawText(MARGIN_X, y - 4 - i * 14, 7.5, false, line));
    }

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
