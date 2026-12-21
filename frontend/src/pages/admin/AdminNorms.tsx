import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { getLocalTodayIso, ddmmyyyy } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Norm { id: number; effective_from: string; kg_per_tanker: number; pct: number }


export default function AdminNorms() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  const [norms, setNorms] = useState<Norm[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState(today);
  const [kg, setKg] = useState('30');
  const [pct, setPct] = useState('0.032');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ norms: Norm[] }>('/receipts/norms');
      setNorms(res.data.norms);
      const latest = res.data.norms[0];
      if (latest) { setKg(String(latest.kg_per_tanker)); setPct(String(latest.pct)); }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the norms.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await api.post<{ norms: Norm[] }>('/receipts/norms', { effective_from: from, kg_per_tanker: Number(kg), pct: Number(pct) });
      setNorms(res.data.norms);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not save the norms.'));
    } finally {
      setSaving(false);
    }
  };

  const [removing, setRemoving] = useState<Norm | null>(null);
  const remove = async (n: Norm) => {
    setRemoving(null);
    setError('');
    try {
      const res = await api.delete<{ norms: Norm[] }>(`/receipts/norms/${n.id}`);
      setNorms(res.data.norms);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not remove the norms.'));
    }
  };

  const columns: DataColumn<Norm>[] = [
    { key: 'from', header: ta ? 'நடைமுறைத் தேதி' : 'Effective from', sortValue: (n) => n.effective_from, render: (n) => (n.effective_from <= '2000-01-01' ? (ta ? 'தொடக்கம் (இயல்புநிலை)' : 'Start (default)') : ddmmyyyy(n.effective_from)) },
    { key: 'kg', header: ta ? 'டேங்கருக்கு கி.கி' : 'Kg per tanker', align: 'right', render: (n) => n.kg_per_tanker },
    { key: 'pct', header: ta ? 'சதவீதம் (%)' : 'Percentage (%)', align: 'right', render: (n) => n.pct },
    { key: 'actions', header: '', render: (n) => (norms.length > 1 ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRemoving(n)}>{ta ? 'நீக்கு' : 'Remove'}</button> : null) },
  ];
  const valid = Boolean(from) && kg !== '' && pct !== '' && Number(kg) >= 0 && Number(pct) >= 0;

  return (
    <Page>
      <PageHeader
        title={ta ? 'தர விதிமுறைகள்' : 'Norms'}
        subtitle={ta
          ? 'பால் ஒப்புகை மற்றும் பி.எம்.சி DMR இழப்பு அறிக்கைகளில் பயன்படுத்தப்படும் அனுமதிக்கப்பட்ட போக்குவரத்து இழப்பு: டேங்கருக்கு கி.கி பால் மற்றும் அனுப்பப்பட்ட லிட்டரில் சதவீதம்.'
          : 'Allowed transit loss used by the Milk Ack and BMC DMR Loss reports: kg of milk per tanker (shared by litres) plus a percentage of the litres sent.'}
      />
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <FormBar onSubmit={(e) => { e.preventDefault(); if (valid) void save(); }}>
        <Field label={ta ? 'நடைமுறைக்கு வரும் தேதி' : 'Effective from'}>
          <input type="date" className="field-input" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={ta ? 'டேங்கருக்கு கி.கி' : 'Kg per tanker'} size="sm">
          <input type="number" min={0} step="0.1" className="field-input" value={kg} onChange={(e) => setKg(e.target.value)} />
        </Field>
        <Field label={ta ? 'அனுப்பப்பட்ட லிட்டரில் சதவீதம் (%)' : 'Percentage of litres sent (%)'}>
          <input type="number" min={0} step="0.001" className="field-input" value={pct} onChange={(e) => setPct(e.target.value)} />
        </Field>
        <button className="btn btn-primary" disabled={saving || !valid}>{saving ? (ta ? 'சேமிக்கிறது…' : 'Saving…') : (ta ? 'விதிமுறைகளைச் சேமி' : 'Save norms')}</button>
      </FormBar>
      <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: '0 0 12px' }}>
        {ta
          ? 'புதிய விதிமுறைகள் நடைமுறைத் தேதியிலிருந்து அறிக்கைகளுக்குப் பொருந்தும்; முந்தைய தேதிகள் பழைய விதிமுறைகளைத் தக்கவைக்கும்.'
          : 'New norms apply to reports from the effective date onwards; earlier dates keep the norms they had. Saving on a date that already has norms replaces them.'}
      </p>

      <DataTable
        loading={loading}
        rows={norms}
        columns={columns}
        getRowKey={(n) => String(n.id)}
        searchable={false}
      />
      <ConfirmDialog
        open={removing != null}
        title="Remove norms"
        message={removing ? `Remove the norms effective from ${ddmmyyyy(removing.effective_from)}?` : ''}
        confirmLabel="Yes, remove"
        danger
        onConfirm={() => { if (removing) void remove(removing); }}
        onCancel={() => setRemoving(null)}
      />
    </Page>
  );
}
