import { useState, type FormEvent } from 'react';
import { ddmmyyyy, getLocalTodayIso, formatNumber as n } from '../../../lib/format';
import { ConfirmDialog } from '../../../components/UiPrimitives';
import { DataTable, type DataColumn } from '../../../components/DataTable';
import { Field } from '../../../components/FormKit';
import { StatCard } from '../../../components/StatCard';
import { KIND_LABEL, byName, unitName, type Job, type JobKind, type JobLine, type Options } from './types';

interface Props { job: Job; options: Options; busy: boolean; send: (path: string, body: Record<string, unknown>, method?: 'post' | 'put') => Promise<boolean> }

/** One conversion: what is left, every entry, and the next entry this dairy can make. */
export function JobDetail({ job, options, busy, send }: Props) {
  const [kind, setKind] = useState<JobKind>(
    // start on the entry that is most likely next
    job.role === 'converter' ? (job.balance.received ? 'made' : 'received') : 'accepted');
  const [form, setForm] = useState({ entry_date: getLocalTodayIso(), qty: '', fat_pct: '', snf_pct: '', product_id: '', product_name: job.make_product, unit: job.lines.find((l) => l.kind === 'made')?.unit ?? 'kg', remarks: '' });
  const [cancel, setCancel] = useState<JobLine | null>(null);
  const b = job.balance;
  const made = job.lines.find((l) => l.kind === 'made' && !l.cancelled);
  const moves = kind === 'accepted';
  const productId = form.product_id || byName(options.products, made?.product_name ?? job.make_product);
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const input = (k: keyof typeof form, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <input className="field-input" value={form[k]} onChange={(e) => set(k, e.target.value)} {...more} />;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    // a dispatch with nothing entered yet has no job number: it is named by the dispatch
    const path = job.id ? `/mfg/jobs/${job.id}/entries` : '/mfg/jobs/dispatch-entries';
    if (await send(path, { ...form, kind, source: job.key, product_id: moves ? Number(productId) : null })) setForm((f) => ({ ...f, qty: '', fat_pct: '', snf_pct: '', remarks: '' }));
  };
  const columns: DataColumn<JobLine>[] = [
    { key: 'date', header: 'Date', render: (l) => ddmmyyyy(l.entry_date) },
    { key: 'kind', header: 'Entry', render: (l) => KIND_LABEL[l.kind] },
    { key: 'product', header: 'Product', render: (l) => l.product_name },
    { key: 'qty', header: 'Quantity', align: 'right', render: (l) => `${n(l.qty, 2)} ${unitName(l.unit)}` },
    { key: 'fat', header: 'Fat %', align: 'right', render: (l) => n(l.fat_pct, 2) },
    { key: 'snf', header: 'SNF %', align: 'right', render: (l) => n(l.snf_pct, 2) },
    { key: 'remarks', header: 'Remarks', render: (l) => l.remarks },
    { key: 'act', header: 'Action', render: (l) => (l.cancelled ? 'Cancelled' : l.mine && l.id && job.status === 'open' ? <button type="button" className="btn btn-secondary" onClick={() => setCancel(l)}>Cancel</button> : '') },
  ];
  const q = (v: number, u = job.unit) => `${n(v, 2)} ${unitName(u)}`;
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>{job.material}{job.make_product ? ` for ${job.make_product}` : ''}: {job.owner_name} → {job.converter_name}</h3>
        {job.id != null && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void send(`/mfg/jobs/${job.id}/status`, { status: job.status === 'open' ? 'closed' : 'open' }, 'put')}>{job.status === 'open' ? 'Close' : 'Reopen'}</button>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 12 }}>
        {job.converter_in_app ? (
          <>
            <StatCard label={'Material received'} value={q(b.received)} sub={b.on_the_way ? `${q(b.on_the_way)} not yet received` : undefined} />
            <StatCard label="Material left" value={q(b.material_left)} sub={`used ${q(b.used)}`} />
            <StatCard label="Product made" value={made ? q(b.made, made.unit) : '0'} />
            <StatCard label="Made, not sent back" value={made ? q(b.made_left, made.unit) : '0'} sub={b.back_on_the_way && made ? `${q(b.back_on_the_way, made.unit)} on the way back` : undefined} />
          </>
        ) : (
          <>
            <StatCard label="Material sent" value={q(b.sent)} />
            <StatCard label="Received back" value={job.lines.filter((l) => l.kind === 'accepted' && !l.cancelled).map((l) => `${l.product_name} ${q(l.qty, l.unit)}`).join(', ') || 'Nothing yet'} />
          </>
        )}
      </div>
      {job.status === 'open' && (
        <form onSubmit={(e) => void save(e)} className="card" style={{ padding: 16, marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {job.can.map((k) => <button key={k} type="button" className={`btn ${kind === k ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={kind === k} onClick={() => { setKind(k); setForm((f) => ({ ...f, product_id: '', qty: '' })); }}>{KIND_LABEL[k]}</button>)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, alignItems: 'end' }}>
            <Field label="Date">{input('entry_date', { type: 'date', max: getLocalTodayIso(), required: true })}</Field>
            {moves && (
              <Field label="Product">
                <select className="field-input" value={productId} required onChange={(e) => set('product_id', e.target.value)}>
                  <option value="">Choose</option>{options.products.map((p) => <option key={p.id} value={p.id}>{`${p.name} (${unitName(p.unit)})`}</option>)}
                </select>
              </Field>
            )}
            {(kind === 'made' || kind === 'returned') && <Field label="Product">{input('product_name', { list: 'job-products', required: true })}</Field>}
            <Field label={kind === 'received' || kind === 'used' ? `Quantity (${unitName(job.unit)})` : 'Quantity'}>{input('qty', { inputMode: 'decimal', required: true })}</Field>
            {(kind === 'made' || kind === 'returned') && (
              <Field label="Unit"><select className="field-input" value={form.unit} onChange={(e) => set('unit', e.target.value)}><option value="kg">KG</option><option value="L">Lit</option><option value="Nos">Nos</option></select></Field>
            )}
            <Field label="Fat %">{input('fat_pct', { inputMode: 'decimal' })}</Field>
            <Field label="SNF %">{input('snf_pct', { inputMode: 'decimal' })}</Field>
            <Field label="Remarks (optional)">{input('remarks')}</Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>Save</button>
          </div>
        </form>
      )}
      <DataTable rows={job.lines} columns={columns} getRowKey={(l) => String(l.id)} searchable={false} paginate={false} dense emptyMessage="No entries yet." />
      <ConfirmDialog open={!!cancel} title="Cancel entry" message={`Cancel "${cancel ? KIND_LABEL[cancel.kind] : ''}" of ${cancel?.qty ?? ''}?`} confirmLabel="Cancel entry" cancelLabel="Keep" danger
        onCancel={() => setCancel(null)} onConfirm={() => { const id = cancel!.id; setCancel(null); void send(`/mfg/jobs/${job.id}/entries/${id}/cancel`, {}); }} />
    </div>
  );
}
