import { escapeHtml } from './format';

/** The copies printed together on one A4 side, top to bottom. */
export const GATE_PASS_COPIES = ['GATE COPY', 'OFFICE COPY', 'DRIVER COPY'];

/** Print page for a gate pass: the same voucher three times on one A4 sheet, to be cut along the dashed lines. */
export function gatePassHtml(passData: any, depts: readonly string[], aavinLogo: string, gatePassWatermark: string): string {
  const serialDigits = (String(passData.gate_pass_no || '000001').replace(/\D/g, '') || '1')
    .padStart(6, '0')
    .slice(-6)
    .split('');

  const selectedDept = passData.issued_by || 'Lab';
  const deptsHtml = depts
    .map((d) => (d.toLowerCase() === selectedDept.toLowerCase() ? `<u style="font-weight:900;border-bottom:2px solid #000;padding-bottom:1px;">${escapeHtml(d)}</u>` : escapeHtml(d)))
    .join(' / ');

  // one item line (tanker) or several (a vehicle carrying more than one product: passData.rows)
  const lines: Array<{ item: string; quantity: string; purpose: string; whether_returnable: string }> = Array.isArray(passData.rows) && passData.rows.length > 0
    ? passData.rows
    : [{ item: passData.item || 'EMPTY TANKER', quantity: passData.quantity || '1', purpose: passData.purpose || 'BMC ROUTE', whether_returnable: passData.whether_returnable || 'Returnable' }];
  const itemRows = lines
    .map((l, i) => `<tr>
          <td style="text-align: center;">${escapeHtml(lines.length === 1 ? passData.sl_no || '1)' : `${i + 1})`)}</td>
          <td>${escapeHtml(l.item)}</td>
          <td style="text-align: center;">${escapeHtml(l.quantity)}</td>
          <td>${escapeHtml(l.purpose)}</td>
          <td style="text-align: center;">${escapeHtml(l.whether_returnable)}</td>
        </tr>`)
    .join('\n        ');

  const voucher = (copy: string) => `<div class="slot">
  <div class="voucher">
    <div class="voucher-watermark">
      <img src="${escapeHtml(gatePassWatermark)}" alt="" />
    </div>
    <div class="voucher-body">
    <div class="header">
      <img src="${escapeHtml(aavinLogo)}" class="logo" alt="Aavin" />
      <div class="title-block">
        <div class="title-main">Namakkal District Co-operative Milk Producers' Union Limited,</div>
        <div class="title-sub">NAMAKKAL MILK UNION</div>
        <div class="title-gatepass">GATE PASS</div>
      </div>
      <div class="serial-container">
        <span class="serial-no">№</span>
        ${serialDigits.map((d) => `<span class="digit-box">${escapeHtml(d)}</span>`).join('')}
      </div>
    </div>

    <div class="meta-row">
      <div>Time: <span class="meta-val">${escapeHtml(passData.time || '—')}</span></div>
      <div class="copy-name">${copy}</div>
      <div>Date: <span class="meta-val">${escapeHtml(passData.date || '—')}</span></div>
    </div>

    <table class="voucher-table">
      <thead>
        <tr>
          <th style="width: 10%;">Sl. No.</th>
          <th style="width: 40%;">Item</th>
          <th style="width: 12%;">Qty.</th>
          <th style="width: 22%;">Purpose</th>
          <th style="width: 16%;">Whether returnable</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
      </tbody>
    </table>

    <div class="fields-list">
      <div>
        <span class="label">To whom issued :</span>
        <span class="val-blue">${escapeHtml(passData.to_whom_issued || '—')}</span>
      </div>
      <div>
        <span class="label">Issued by :</span>
        <span>(${deptsHtml})</span>
      </div>
      <div>
        <span class="label">Vehicle No. if any :</span>
        <span class="val-amber">${escapeHtml(passData.vehicle_no || '—')}</span>
      </div>
    </div>

    <div class="signatures">
      <div>
        <div class="sig-title">Issuing Officer.</div>
        <div class="sig-name">${escapeHtml(passData.issuing_officer || 'P. Nathiya (Lab Incharge)')}</div>
      </div>
      <div>
        <div class="sig-title">Received.</div>
        <div class="sig-name">${escapeHtml(passData.received_by || passData.to_whom_issued || 'Driver')}</div>
      </div>
      <div>
        <div class="sig-title">Security.</div>
        <div class="sig-name">${escapeHtml(passData.security_officer || 'Security Staff')}</div>
      </div>
    </div>
    </div>
  </div>
  </div>`;

  return `<!DOCTYPE html>
<html>
<head>
  <title>Gate Pass № ${escapeHtml(passData.gate_pass_no || '000001')}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 6mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      background: #ffffff;
      color: #0f172a;
    }
    .slot {
      height: 94mm;
      overflow: hidden;
      padding: 1.5mm 0;
      break-inside: avoid;
    }
    .slot + .slot {
      border-top: 1px dashed #64748b;
    }
    .copy-name {
      font-weight: 900;
      letter-spacing: 1px;
    }
    .voucher {
      height: 100%;
      position: relative;
      overflow: hidden;
      max-width: 195mm;
      margin: 0 auto;
      background: #ffffff !important;
      border: 2px solid #0f172a;
      border-radius: 6px;
      padding: 7px 16px 6px 16px;
    }
    .voucher-watermark {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 0;
    }
    .voucher-watermark img {
      width: 68%;
      max-width: 480px;
      height: auto;
      opacity: 0.14;
      mix-blend-mode: multiply;
      -webkit-mask-image: radial-gradient(ellipse at center, black 55%, transparent 92%);
      mask-image: radial-gradient(ellipse at center, black 55%, transparent 92%);
      object-fit: contain;
    }
    .voucher-body {
      position: relative;
      z-index: 1;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 4px;
      margin-bottom: 5px;
    }
    .logo {
      height: 40px;
      width: auto;
      object-fit: contain;
    }
    .title-block {
      text-align: center;
      flex: 1;
      padding: 0 10px;
    }
    .title-main {
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
      line-height: 1.2;
    }
    .title-sub {
      font-size: 12px;
      font-weight: 800;
      color: #1e293b;
      margin-top: 2px;
    }
    .title-gatepass {
      font-size: 16px;
      font-weight: 900;
      text-decoration: underline;
      letter-spacing: 1px;
      color: #0f172a;
      margin-top: 3px;
    }
    .serial-container {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .serial-no {
      font-size: 16px;
      font-weight: 900;
      color: #991b1b !important;
      margin-right: 2px;
    }
    .digit-box {
      display: inline-block;
      width: 18px;
      height: 24px;
      line-height: 22px;
      border: 1.5px solid #991b1b;
      background: #ffffff !important;
      color: #991b1b !important;
      font-family: monospace;
      font-size: 13px;
      font-weight: 900;
      text-align: center;
      border-radius: 2px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 5px;
      color: #0f172a;
    }
    .meta-val {
      border-bottom: 1.5px dashed #334155;
      padding: 0 4px;
    }
    .voucher-table {
      width: 100%;
      border-collapse: collapse;
      border: 1.5px solid #0f172a;
      margin-bottom: 6px;
      font-size: 12px;
    }
    .voucher-table th {
      background: #ffffff !important;
      border: 1.5px solid #0f172a;
      padding: 3px 6px;
      font-weight: 800;
      text-align: center;
      color: #0f172a;
    }
    .voucher-table td {
      border: 1.5px solid #0f172a;
      background: #ffffff !important;
      padding: 4px 8px;
      font-weight: 700;
      color: #0f172a;
    }
    .fields-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 12px;
      margin-bottom: 6px;
    }
    .fields-list > div {
      display: flex;
      align-items: center;
    }
    .label {
      width: 140px;
      font-weight: 800;
      color: #0f172a;
    }
    .val-blue {
      font-weight: 800;
      color: #1b74b5 !important;
    }
    .val-amber {
      font-weight: 800;
      color: #b45309 !important;
    }
    .signatures {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      border-top: 1.5px dashed #334155;
      padding-top: 5px;
      font-size: 11px;
    }
    .sig-title {
      font-weight: 800;
      color: #0f172a;
      margin-bottom: 30px;
    }
    .sig-name {
      color: #1b74b5;
      font-weight: 700;
      border-top: 1px dotted #94a3b8;
      padding-top: 3px;
    }
  </style>
</head>
<body>
  ${GATE_PASS_COPIES.map(voucher).join('\n  ')}
</body>
</html>`;
}
