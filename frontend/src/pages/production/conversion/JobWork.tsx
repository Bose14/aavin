import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../../lib/api';
import { ddmmyyyy, formatNumber as n } from '../../../lib/format';
import { ErrorBanner, StatusBadge } from '../../../components/UiPrimitives';
import { PageLoader } from '../../../components/LoadingSpinner';
import { DataTable, type DataColumn } from '../../../components/DataTable';
import { NewJob } from './NewJob';
import { JobDetail } from './JobDetail';
import { unitName, type Job, type Options } from './types';

/** The conversions of one direction: a new one, the list, and the chosen one's entries. */
export function JobWork({ direction }: { direction: 'in' | 'out' }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const weConvert = direction === 'in';
  const load = useCallback(async () => {
    const [j, o] = await Promise.all([api.get<Job[]>('/mfg/jobs'), api.get<Options>('/mfg/jobs/options')]);
    setJobs(j.data); setOptions(o.data);
  }, []);
  useEffect(() => { load().catch((err) => setError(getApiErrorMessage(err, 'Could not load the conversions.'))); }, [load]);
  const send = async (path: string, body: Record<string, unknown>, method: 'post' | 'put' = 'post') => {
    setBusy(true); setError('');
    try {
      const r = await api[method]<{ id?: number }>(path, body);
      if (path === '/mfg/jobs' && r.data.id) setOpenId(r.data.id);
      await load(); return true;
    } catch (err) { setError(getApiErrorMessage(err, 'Could not save.')); return false; } finally { setBusy(false); }
  };
  if (!jobs || !options) return error ? <ErrorBanner message={error} /> : <PageLoader />;
  const rows = jobs.filter((j) => j.role === (weConvert ? 'converter' : 'owner'));
  const open = rows.find((j) => j.id === openId);
  const qty = (v: number, u: string) => `${n(v, 2)} ${unitName(u)}`;
  const madeUnit = (j: Job) => j.lines.find((l) => l.kind === 'made')?.unit ?? 'kg';
  const columns: DataColumn<Job>[] = [
    { key: 'date', header: 'Date', render: (j) => ddmmyyyy(j.lines[0]?.entry_date) },
    { key: 'party', header: weConvert ? 'From' : 'To', render: (j) => (weConvert ? j.owner_name : j.converter_name) },
    { key: 'material', header: 'Material', render: (j) => j.material },
    { key: 'qty', header: 'Quantity', align: 'right', render: (j) => qty(j.converter_in_app && j.balance.received ? j.balance.received : j.balance.sent, j.unit) },
    { key: 'make', header: 'To be made', render: (j) => j.make_product },
    { key: 'left', header: 'Material left', align: 'right', render: (j) => qty(j.balance.material_left, j.unit) },
    { key: 'made', header: 'Made', align: 'right', render: (j) => qty(j.balance.made, madeUnit(j)) },
    { key: 'back', header: 'Sent back', align: 'right', render: (j) => qty(Math.max(j.balance.returned, j.balance.accepted), madeUnit(j)) },
    { key: 'status', header: 'Status', render: (j) => (j.status === 'closed' ? <StatusBadge tone="green">closed</StatusBadge> : weConvert && j.balance.on_the_way > 0 ? <StatusBadge tone="amber">to receive</StatusBadge>
      : !weConvert && j.balance.back_on_the_way > 0 ? <StatusBadge tone="amber">coming back</StatusBadge> : <StatusBadge tone="amber">open</StatusBadge>) },
  ];
  return (
    <>
      {error && <ErrorBanner message={error} />}
      <NewJob direction={direction} options={options} busy={busy} onSave={(body) => send('/mfg/jobs', body)} />
      <DataTable rows={rows} columns={columns} getRowKey={(j) => String(j.id)} onRowClick={(j) => setOpenId(j.id)} dense emptyMessage="Nothing yet." />
      {open && <JobDetail key={open.id} job={open} options={options} busy={busy} send={send} />}
    </>
  );
}
