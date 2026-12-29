/** Prints a whole HTML page from a hidden frame (the browser's print box also saves it as a PDF). */
export function printHtml(html: string): void {
  document.getElementById('print-frame')?.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'print-frame';
  iframe.setAttribute('style', 'position:fixed;visibility:hidden;height:0;width:0;left:-9999px;border:none;');
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch { window.print(); } finally { setTimeout(() => iframe.remove(), 2000); }
  }, 200);
}
