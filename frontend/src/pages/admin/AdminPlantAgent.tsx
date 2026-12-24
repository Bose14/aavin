import { cellName } from '../../lib/tankerCells';
import { useCallback, useEffect, useState } from 'react';
import api, { getApiErrorMessage } from '../../lib/api';
import { formatDateTimeDDMMYYYY, getLocalTodayIso, triggerBlobDownload } from '../../lib/format';
import { ConfirmDialog, ErrorBanner } from '../../components/UiPrimitives';
import { DataTable } from '../../components/DataTable';
import type { DataColumn } from '../../components/DataTable';
import { Field, FormBar } from '../../components/FormKit';
import { Page, PageHeader } from '../../components/PageLayout';

interface Agent { id: number; name: string; key_prefix: string; created_at: string; last_seen_at: string | null; agent_version: string | null; agent_host: string | null; pending_files: number | null; revoked_at: string | null; online: boolean }
interface AnalyzerResult { id: number; sample_number: string; dc_number: string | null; cell: string | null; trip_id: number | null; vehicle_number: string | null; analysed_at: string | null; is_ignored: boolean; is_rejected: boolean; is_control: boolean; results?: Array<{ name: string; warning: string }>; fat_pct: number | null; snf_pct: number | null; protein_pct: number | null; lactose_pct: number | null; solids_pct: number | null; acidity_pct: number | null; ph: number | null; density: number | null; freezing_point: number | null }
interface InboxFile { id: number; file_name: string; size_bytes: number; status: string; message: string | null; received_at: string; file_modified_at: string | null; content_deleted_at?: string | null }

const STATUS = [{ value: 'all', label: 'All' }, { value: 'received', label: 'Received (not mapped yet)' }, { value: 'mapped', label: 'Mapped' }, { value: 'unmatched', label: 'No match' }, { value: 'error', label: 'Error' }];
const KEY_PARAMS = ['Fat', 'Solid non fat', 'Protein', 'Lactose', 'Solids', 'Acidity', 'pH', 'Density', 'Freezing point depression']; // the machine's flag is shown only for the values in the table
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const bat = (s: string) => s.replace(/%/g, '%%');

/** The setup file for one PC: double-click it, say Yes to the Windows prompt, and the agent installs itself and starts with the PC. The key is inside, so it is made here and not kept. */
export function setupBat(o: { name: string; site: string; apiUrl: string; key: string; watch: string; filter: string; sinceDays: number }): string {
  const label = o.name.replace(/[^\w .-]/g, '');
  const ps = `[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $w = New-Object Net.WebClient; $w.Encoding = [Text.Encoding]::UTF8; & ([scriptblock]::Create($w.DownloadString(${q(`${o.site}/agent/install-aavin-agent.ps1`)}).TrimStart([char]0xFEFF))) -ApiUrl ${q(o.apiUrl)} -ApiKey ${q(o.key)} -SiteUrl ${q(o.site)} -Watch ${q(o.watch)} -Filter ${q(o.filter)} -SinceDays ${Math.max(0, Math.round(o.sinceDays))}`;
  return [
    '@echo off', 'title Aavin agent setup', 'net session >nul 2>&1', 'if errorlevel 1 goto elevate',
    `echo Setting up the Aavin agent "${label}" on this PC...`, 'echo.',
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "${bat(ps)}"`,
    'if errorlevel 1 goto failed', 'echo.', 'echo Setup finished. You can close this window and delete this file.', 'pause', 'goto :eof',
    ':failed', 'echo.', 'echo Setup did not finish. Read the message above, fix it and run this file again.', 'pause', 'goto :eof',
    ':elevate', 'echo Windows will ask for permission to install. Click Yes.', `powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"`, '',
  ].join('\r\n');
}

/** Plant agents: the small program on a plant PC (for example the QC PC) that sends the files its machine software writes to a folder. */
export default function AdminPlantAgent() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [files, setFiles] = useState<InboxFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [watch, setWatch] = useState('');
  const [filter, setFilter] = useState('*.xml');
  const [sinceDays, setSinceDays] = useState('3');
  const [results, setResults] = useState<AnalyzerResult[]>([]);
  const [rFrom, setRFrom] = useState('');
  const [rTo, setRTo] = useState('');
  const [revoke, setRevoke] = useState<Agent | null>(null);
  const [dropFile, setDropFile] = useState<InboxFile | null>(null);
  const [status, setStatus] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, f, r] = await Promise.all([api.get<Agent[]>('/plant-agent/agents'), api.get<InboxFile[]>('/plant-agent/files', { params: { status, from, to } }), api.get<AnalyzerResult[]>('/plant-agent/results', { params: { from: rFrom, to: rTo } })]);
      setAgents(a.data); setFiles(f.data); setResults(r.data); setError('');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not load.')); } finally { setLoading(false); }
  }, [status, from, to, rFrom, rTo]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30000); return () => clearInterval(t); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    try { const r = await api.post<{ key: string }>('/plant-agent/agents', { name }); setMade({ name: name.trim(), key: r.data.key }); setName(''); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not make the key.')); }
  };
  const doRevoke = async () => {
    if (!revoke) return;
    try { await api.delete(`/plant-agent/agents/${revoke.id}`); setRevoke(null); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not switch it off.')); setRevoke(null); }
  };
  const doDropFile = async () => {
    if (!dropFile) return;
    try { await api.delete(`/plant-agent/files/${dropFile.id}`); setDropFile(null); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not delete the file.')); setDropFile(null); }
  };
  const remap = async (id?: number) => {
    try { await api.post(id ? `/plant-agent/files/${id}/remap` : '/plant-agent/files/remap-all'); void load(); } catch (err) { setError(getApiErrorMessage(err, 'Could not map again.')); }
  };

  const site = window.location.origin;
  const apiUrl = String(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
  const download = () => {
    if (!made || !watch.trim()) return;
    const text = setupBat({ name: made.name, site, apiUrl, key: made.key, watch: watch.trim(), filter: filter.trim() || '*.xml', sinceDays: Number(sinceDays) || 0 });
    const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
    const a = document.createElement('a'); a.href = url; a.download = 'AavinAgent-Setup.bat'; a.click(); URL.revokeObjectURL(url);
  };

  const agentCols: DataColumn<Agent>[] = [
    { key: 'name', header: 'Agent', render: (a) => a.name, sortValue: (a) => a.name },
    { key: 'state', header: 'Status', render: (a) => (a.revoked_at ? 'Switched off' : a.online ? 'Online' : a.last_seen_at ? 'Offline' : 'Never connected'), sortValue: (a) => (a.online ? 0 : 1) },
    { key: 'seen', header: 'Last seen', render: (a) => (a.last_seen_at ? formatDateTimeDDMMYYYY(a.last_seen_at) : '-'), sortValue: (a) => a.last_seen_at ?? '' },
    { key: 'pc', header: 'PC', render: (a) => `${a.agent_host ?? '-'}${a.agent_version ? ` (v${a.agent_version})` : ''}` },
    { key: 'pending', header: 'Waiting in folder', align: 'right', render: (a) => (a.pending_files ?? '-') },
    { key: 'key', header: 'Key', render: (a) => `${a.key_prefix}...` },
    { key: 'act', header: '', render: (a) => (a.revoked_at ? null : <button className="btn btn-secondary btn-sm" onClick={() => setRevoke(a)}>Switch off</button>) },
  ];
  const dec = (n: number | null) => (n == null ? '-' : String(n));
  const resultCols: DataColumn<AnalyzerResult>[] = [
    { key: 'at', header: 'Analysed', render: (r) => (r.analysed_at ? formatDateTimeDDMMYYYY(r.analysed_at) : '-'), sortValue: (r) => r.analysed_at ?? '' },
    { key: 'no', header: 'Sample no', render: (r) => r.sample_number, sortValue: (r) => r.sample_number, searchValue: (r) => r.sample_number },
    { key: 'tanker', header: 'Tanker', render: (r) => (r.dc_number ? `DC ${r.dc_number} ${cellName(r.cell)} - ${r.trip_id ? (r.vehicle_number || 'trip found') : 'no trip with this DC'}` : ''), sortValue: (r) => r.dc_number ?? '', searchValue: (r) => `${r.dc_number ?? ''} ${r.vehicle_number ?? ''}` },
    { key: 'fat', header: 'Fat %', align: 'right', render: (r) => dec(r.fat_pct), sortValue: (r) => r.fat_pct ?? -1 },
    { key: 'snf', header: 'SNF %', align: 'right', render: (r) => dec(r.snf_pct), sortValue: (r) => r.snf_pct ?? -1 },
    { key: 'protein', header: 'Protein %', align: 'right', render: (r) => dec(r.protein_pct) },
    { key: 'lactose', header: 'Lactose %', align: 'right', render: (r) => dec(r.lactose_pct) },
    { key: 'solids', header: 'Solids %', align: 'right', render: (r) => dec(r.solids_pct) },
    { key: 'acidity', header: 'Acidity %', align: 'right', render: (r) => dec(r.acidity_pct) },
    { key: 'ph', header: 'pH', align: 'right', render: (r) => dec(r.ph) },
    { key: 'density', header: 'Density', align: 'right', render: (r) => dec(r.density) },
    { key: 'fpd', header: 'FPD (m°C)', align: 'right', render: (r) => dec(r.freezing_point) },
    { key: 'note', header: 'Note', render: (r) => [r.is_rejected ? 'Rejected' : '', r.is_ignored ? 'Ignored' : '', r.is_control ? 'Control' : '', ...(r.results ?? []).filter((v) => v.warning && KEY_PARAMS.includes(v.name)).map((v) => `${v.name}: ${v.warning}`)].filter(Boolean).join(', ') },
  ];
  const fileCols: DataColumn<InboxFile>[] = [
    { key: 'at', header: 'Received', render: (r) => formatDateTimeDDMMYYYY(r.received_at), sortValue: (r) => r.received_at },
    { key: 'name', header: 'File', render: (r) => r.file_name, sortValue: (r) => r.file_name, searchValue: (r) => r.file_name },
    { key: 'size', header: 'Size (KB)', align: 'right', render: (r) => (r.size_bytes / 1024).toFixed(1), sortValue: (r) => r.size_bytes },
    { key: 'status', header: 'Status', render: (r) => STATUS.find((s) => s.value === r.status)?.label ?? r.status, sortValue: (r) => r.status },
    { key: 'msg', header: 'Note', render: (r) => r.message ?? '' },
    { key: 'act', header: '', render: (r) => r.content_deleted_at ? <span title={`Deleted ${formatDateTimeDDMMYYYY(r.content_deleted_at)}: the tanker has left. The values are kept in the QC entry and the analyzer samples.`}>File deleted (tanker left)</span> : (<span style={{ display: 'flex', gap: 6 }}>
      <button className="btn btn-secondary btn-sm" onClick={() => void triggerBlobDownload(`/plant-agent/files/${r.id}/download`, {}, r.file_name).catch((err) => setError(getApiErrorMessage(err, 'Could not download.')))}>Download</button>
      <button className="btn btn-secondary btn-sm" onClick={() => setDropFile(r)}>Delete</button>
      {r.status !== 'mapped' && <button className="btn btn-secondary btn-sm" onClick={() => void remap(r.id)}>Map again</button>}
    </span>) },
  ];

  return (
    <Page>
      <PageHeader title="Plant Agent" subtitle="A small program on the QC PC sends the analyzer software's sample files here by itself. QC staff only use ResultsPlus." />
      <ErrorBanner message={error} />
      <h2 style={{ fontSize: '1rem', margin: '8px 0' }}>Agents</h2>
      <DataTable loading={loading} rows={agents} columns={agentCols} getRowKey={(a) => String(a.id)} paginate={false} dense emptyMessage="No agent yet. Add one below, then set it up on the PC." />
      <FormBar onSubmit={(e) => void create(e)}>
        <Field label="New agent (PC or section name)" size="grow"><input className="field-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="QC PC" /></Field>
        <button className="btn btn-primary" type="submit" disabled={!name.trim()}>Add agent</button>
      </FormBar>
      {made && (
        <div className="card" style={{ padding: 12, margin: '8px 0' }}>
          <strong>Set up “{made.name}” on its PC</strong>
          <p style={{ margin: '6px 0' }}>The key is put inside the setup file and shown nowhere else. Type the folder where the analyzer software (ResultsPlus) saves its XML files on that PC, download the file, and run it there once.</p>
          <div className="form-bar" style={{ boxShadow: 'none', padding: 0 }}>
            <Field label="Folder the analyzer software saves files in" size="grow"><input className="field-input" value={watch} onChange={(e) => setWatch(e.target.value)} placeholder="C:\Users\QC\Documents\ResultsPlus" /></Field>
            <Field label="File type"><input className="field-input" value={filter} onChange={(e) => setFilter(e.target.value)} /></Field>
            <Field label="Also send files of the last (days)"><input className="field-input" inputMode="numeric" value={sinceDays} onChange={(e) => setSinceDays(e.target.value.replace(/\D/g, ''))} /></Field>
          </div>
          <ol style={{ margin: '10px 0 8px 18px', padding: 0, fontSize: '0.9rem' }}>
            <li>Click <strong>Download setup file</strong> (Chrome / Edge may ask to keep the file: choose Keep).</li>
            <li>On the QC PC, double-click <strong>AavinAgent-Setup.bat</strong> and click Yes when Windows asks for permission.</li>
            <li>Wait for “Setup finished”. After that it runs by itself, also after the PC restarts. Nobody needs to open Aavin there. Delete the setup file afterwards.</li>
          </ol>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-primary" disabled={!watch.trim()} onClick={download}>Download setup file</button>
            <button className="btn btn-secondary" onClick={() => setMade(null)}>Done</button>
          </div>
        </div>
      )}
      <h2 style={{ fontSize: '1rem', margin: '16px 0 8px' }}>Analyzer samples</h2>
      <DataTable
        filters={[
          { key: 'rfrom', label: 'From', type: 'date', value: rFrom, onChange: setRFrom, max: getLocalTodayIso() },
          { key: 'rto', label: 'To', type: 'date', value: rTo, onChange: setRTo, max: getLocalTodayIso() },
        ]}
        onClearFilters={() => { setRFrom(''); setRTo(''); }}
        filtersActive={rFrom !== '' || rTo !== ''}
        loading={loading} rows={results} columns={resultCols} getRowKey={(r) => String(r.id)} paginate={false} dense searchPlaceholder="Search sample number" emptyMessage="No analyzer sample received yet." />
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
      <button className="btn btn-secondary" style={{ marginTop: 8 }} onClick={() => void remap()}>Map all unmapped files again</button>
      <ConfirmDialog open={dropFile != null} title="Delete file" message={`Delete the file “${dropFile?.file_name ?? ''}”? Only the file is deleted. Its values stay in the analyzer samples and in the QC entry. The file cannot be downloaded or mapped again.`} confirmLabel="Yes, delete the file" danger onConfirm={() => void doDropFile()} onCancel={() => setDropFile(null)} />
      <ConfirmDialog open={revoke != null} title="Switch off agent" message={`Switch off “${revoke?.name ?? ''}”? That PC stops sending files until a new agent is installed.`} confirmLabel="Yes, switch off" danger onConfirm={() => void doRevoke()} onCancel={() => setRevoke(null)} />
    </Page>
  );
}
