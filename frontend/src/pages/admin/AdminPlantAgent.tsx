import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY, getLocalTodayIso, triggerBlobDownload, viewPdfInTab } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Agent { id: number; name: string; key_prefix: string; created_at: string; last_seen_at: string | null; agent_version: string | null; agent_host: string | null; pending_files: number | null; revoked_at: string | null; online: boolean }
interface InboxFile { id: number; file_name: string; size_bytes: number; status: string; message: string | null; received_at: string; file_modified_at: string | null }

const STATUS = [{ value: 'all', label: 'All' }, { value: 'received', label: 'Received (not mapped yet)' }, { value: 'mapped', label: 'Mapped' }, { value: 'unmatched', label: 'No match' }, { value: 'error', label: 'Error' }];
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Plant agents: the small program on a plant PC (for example the QC PC) that sends the files its machine software writes to a folder. */
export default function AdminPlantAgent() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [files, setFiles] = useState<InboxFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [watch, setWatch] = useState('');
  const [archive, setArchive] = useState('');
  const [errors, setErrors] = useState('');
  const [revoke, setRevoke] = useState<Agent | null>(null);
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, f] = await Promise.all([api.get<Agent[]>('/plant-agent/agents'), api.get<InboxFile[]>('/plant-agent/files', { params: { status, from, to } })]);
      setAgents(a.data); setFiles(f.data); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load.')); } finally { setLoading(false); }
  }, [status, from, to]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    try { const r = await api.post<{ key: string }>('/plant-agent/agents', { name }); setMade({ name: name.trim(), key: r.data.key }); setName(''); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not make the key.')); }
  };
  const doRevoke = async () => {
    if (!revoke) return;
    try { await api.delete(`/plant-agent/agents/${revoke.id}`); setRevoke(null); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not switch it off.')); setRevoke(null); }
  };
  const remap = async (id?: number) => {
    try { await api.post(id ? `/plant-agent/files/${id}/remap` : '/plant-agent/files/remap-all'); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not map again.')); }
  };

  // PDFs open in a new tab; CSV and text files are shown here as plain text
  const [viewing, setViewing] = useState<{ name: string; text: string } | null>(null);
  const view = async (r: InboxFile) => {
    const url = `/plant-agent/files/${r.id}/download`;
    if (/\.pdf$/i.test(r.file_name)) { await viewPdfInTab(url); return; }
    const res = await api.get<Blob>(url, { responseType: 'blob' });
    setViewing({ name: r.file_name, text: await res.data.text() });
  };

  const site = window.location.origin;
  const apiUrl = String(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
  const command = made && watch.trim()
    ? `[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; & ([scriptblock]::Create((Invoke-WebRequest ${q(`${site}/agent/install-aavin-agent.ps1`)} -UseBasicParsing).Content)) -ApiUrl ${q(apiUrl)} -ApiKey ${q(made.key)} -SiteUrl ${q(site)} -Watch ${q(watch.trim())}${archive.trim() ? ` -Archive ${q(archive.trim())}` : ''}${errors.trim() ? ` -Errors ${q(errors.trim())}` : ''}`
    : '';

  const agentCols: DataColumn<Agent>[] = [
    { key: 'name', header: 'Agent', render: (a) => a.name, sortValue: (a) => a.name },
    { key: 'state', header: 'Status', render: (a) => (a.revoked_at ? 'Switched off' : a.online ? 'Online' : a.last_seen_at ? 'Offline' : 'Never connected'), sortValue: (a) => (a.online ? 0 : 1) },
    { key: 'seen', header: 'Last seen', render: (a) => (a.last_seen_at ? formatDateTimeDDMMYYYY(a.last_seen_at) : '-'), sortValue: (a) => a.last_seen_at ?? '' },
    { key: 'pc', header: 'PC', render: (a) => `${a.agent_host ?? '-'}${a.agent_version ? ` (v${a.agent_version})` : ''}` },
    { key: 'pending', header: 'Waiting in folder', align: 'right', render: (a) => (a.pending_files ?? '-') },
    { key: 'key', header: 'Key', render: (a) => `${a.key_prefix}...` },
    { key: 'act', header: '', render: (a) => (a.revoked_at ? null : <button className="btn btn-secondary btn-sm" onClick={() => setRevoke(a)}>Switch off</button>) },
  ];
  const fileCols: DataColumn<InboxFile>[] = [
    { key: 'at', header: 'Received', render: (r) => formatDateTimeDDMMYYYY(r.received_at), sortValue: (r) => r.received_at },
    { key: 'name', header: 'File', render: (r) => r.file_name, sortValue: (r) => r.file_name, searchValue: (r) => r.file_name },
    { key: 'size', header: 'Size (KB)', align: 'right', render: (r) => (r.size_bytes / 1024).toFixed(1), sortValue: (r) => r.size_bytes },
    { key: 'status', header: 'Status', render: (r) => STATUS.find((s) => s.value === r.status)?.label ?? r.status, sortValue: (r) => r.status },
    { key: 'msg', header: 'Note', render: (r) => r.message ?? '' },
    { key: 'act', header: '', render: (r) => (<span style={{ display: 'flex', gap: 6 }}>
      {/\.(pdf|csv|txt)$/i.test(r.file_name) && <button className="btn btn-secondary btn-sm" onClick={() => void view(r).catch((err) => setError(getApiErrorMessage(err, 'Could not open the file.')))}>View</button>}
      <button className="btn btn-secondary btn-sm" onClick={() => void triggerBlobDownload(`/plant-agent/files/${r.id}/download`, {}, r.file_name).catch((err) => setError(getApiErrorMessage(err, 'Could not download.')))}>Download</button>
      {r.status !== 'mapped' && <button className="btn btn-secondary btn-sm" onClick={() => void remap(r.id)}>Map again</button>}
    </span>) },
  ];

  return (
    <Page>
      <PageHeader title="Plant Agent" subtitle="Files from a plant PC (for example the QC machine reports) arrive here by themselves." />
      <ErrorBanner message={error} />
      <h2 style={{ fontSize: '1rem', margin: '8px 0' }}>Agents</h2>
      <DataTable loading={loading} rows={agents} columns={agentCols} getRowKey={(a) => String(a.id)} paginate={false} dense emptyMessage="No agent yet. Add one below, then install it on the PC." />
      <FormBar onSubmit={(e) => void create(e)}>
        <Field label="New agent (PC or section name)" size="grow"><input className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="QC PC" /></Field>
        <button className="btn btn-primary" type="submit" disabled={!name.trim()}>Add agent</button>
      </FormBar>
      {made && (
        <div className="card" style={{ padding: 12, margin: '8px 0' }}>
          <strong>Install “{made.name}” on its PC</strong>
          <p style={{ margin: '6px 0' }}>This key is shown only now. Fill the folders as they are on that PC, then copy the command and paste it in PowerShell opened with “Run as administrator”.</p>
          <div className="form-bar" style={{ boxShadow: 'none', padding: 0 }}>
            <Field label="Folder the machine software writes to (watch)" size="grow"><input className="field-input" value={watch} onChange={(e) => setWatch(e.target.value)} placeholder="C:\Users\QC\Documents\Aavin" /></Field>
            <Field label="Archive folder (optional)" size="grow"><input className="field-input" value={archive} onChange={(e) => setArchive(e.target.value)} placeholder="beside the watch folder: Archive" /></Field>
            <Field label="Refused files folder (optional)" size="grow"><input className="field-input" value={errors} onChange={(e) => setErrors(e.target.value)} placeholder="beside the watch folder: Errors" /></Field>
          </div>
          <textarea className="field-input" readOnly rows={5} value={command || 'Type the watch folder to get the command.'} style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.8rem', marginTop: 8 }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-primary" disabled={!command} onClick={() => { void navigator.clipboard.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? 'Copied' : 'Copy command'}</button>
            <button className="btn btn-secondary" onClick={() => setMade(null)}>Done</button>
          </div>
        </div>
      )}
      <h2 style={{ fontSize: '1rem', margin: '16px 0 8px' }}>Files received</h2>
      <DataTable
        filters={[
          { key: 'from', label: 'From', type: 'date', value: from, onChange: setFrom, max: getLocalTodayIso() },
          { key: 'to', label: 'To', type: 'date', value: to, onChange: setTo, max: getLocalTodayIso() },
          { key: 'status', label: 'Show', type: 'select', value: status, onChange: setStatus, options: STATUS },
        ]}
        onClearFilters={() => { setFrom(''); setTo(''); setStatus('all'); }}
        filtersActive={from !== '' || to !== '' || status !== 'all'}
        loading={loading} rows={files} columns={fileCols} getRowKey={(r) => String(r.id)} paginate={false} dense searchPlaceholder="Search file name" emptyMessage="No file received yet." />
      {viewing && (
        <div className="card" style={{ padding: 12, margin: '8px 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><strong>{viewing.name}</strong><button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewing(null)}>Close</button></div>
          <pre style={{ maxHeight: 420, overflow: 'auto', fontSize: '0.8rem', marginTop: 8 }}>{viewing.text}</pre>
        </div>
      )}
      <button className="btn btn-secondary" style={{ marginTop: 8 }} onClick={() => void remap()}>Map all unmapped files again</button>
      <ConfirmDialog open={revoke != null} title="Switch off agent" message={`Switch off “${revoke?.name ?? ''}”? That PC stops sending files until a new agent is installed.`} confirmLabel="Yes, switch off" danger onConfirm={() => void doRevoke()} onCancel={() => setRevoke(null)} />
    </Page>
  );
}
