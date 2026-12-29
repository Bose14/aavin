import { supabase } from '../supabase';
import { MfgError, assertDayOpen, audit, getSettings } from './mfgStore';
import { stockEntry } from './mfgBatch';
import { keepInStock, ledgerProducts } from './productRegisterStore';
import { postingError } from './stockMessage';
import { DATE_RE, num, todayIst } from './common';
import { JOB_KINDS, entryProblem, jobBalance, kindsFor, type JobKind, type JobSides } from './jobWork';
import type { Row } from './json';

const text = (v: unknown, max = 80) => String(v ?? '').trim().slice(0, max);
const idOrNull = (v: unknown) => (v == null ? null : Number(v));
const sides = (j: Row): JobSides => ({ owner_unit_id: idOrNull(j.owner_unit_id), converter_unit_id: idOrNull(j.converter_unit_id) });

/** Jobs where this dairy is one of the two sides, newest first, with their entries and balance. No other dairy's job is read. */
export async function listJobs(unit: string) {
  const me = Number(unit);
  if (!Number.isInteger(me)) throw new MfgError('No dairy is chosen.');
  const { data: jobs, error } = await supabase.from('mfg_jobs').select('*').or(`owner_unit_id.eq.${me},converter_unit_id.eq.${me}`).order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  const ids = (jobs ?? []).map((j) => Number(j.id));
  const { data: lines, error: le } = ids.length
    ? await supabase.from('mfg_job_lines').select('id, job_id, unit_id, kind, entry_date, product_name, unit, qty, fat_pct, snf_pct, remarks, cancelled').in('job_id', ids).order('id').limit(5000)
    : { data: [] as Row[], error: null };
  if (le) throw new Error(le.message);
  return (jobs ?? []).map((j: Row) => {
    const own = (lines ?? []).filter((l: Row) => Number(l.job_id) === Number(j.id)).map((l: Row) => ({
      id: Number(l.id), kind: l.kind as JobKind, entry_date: String(l.entry_date), product_name: String(l.product_name), unit: String(l.unit),
      qty: num(l.qty), fat_pct: num(l.fat_pct), snf_pct: num(l.snf_pct), remarks: (l.remarks ?? '') as string, cancelled: Boolean(l.cancelled), mine: Number(l.unit_id) === me,
    }));
    const s = sides(j);
    return {
      id: Number(j.id), status: String(j.status), owner_name: String(j.owner_name), converter_name: String(j.converter_name), material: String(j.material), unit: String(j.unit),
      make_product: String(j.make_product), remarks: (j.remarks ?? '') as string, role: s.converter_unit_id === me ? 'converter' as const : 'owner' as const,
      converter_in_app: s.converter_unit_id != null, can: kindsFor(s, me), lines: own, balance: jobBalance(s, own),
    };
  });
}

/** What the forms offer: the other dairies of the app, this dairy's BMCs and its products. */
export async function jobOptions(unit: string) {
  const [units, bmcs, products] = await Promise.all([
    supabase.from('dairy_units').select('id, name').eq('is_active', true).order('name'),
    supabase.from('bmcs').select('name').eq('dairy_unit_id', unit).order('name'),
    ledgerProducts(unit),
  ]);
  if (units.error) throw new Error(units.error.message);
  if (bmcs.error) throw new Error(bmcs.error.message);
  return {
    units: (units.data ?? []).filter((u) => String(u.id) !== String(unit)).map((u) => ({ id: Number(u.id), name: String(u.name) })),
    bmcs: (bmcs.data ?? []).map((b) => String(b.name)),
    products: products.filter((p) => p.kind !== 'consumable').map((p) => ({ id: p.id, name: p.name, unit: p.unit, code: p.code })),
  };
}

/** The other side of a new job: a dairy of the app (by id) or an outside name. */
async function otherSide(unit: string, body: Row) {
  if (body.party_unit_id) {
    const { data, error } = await supabase.from('dairy_units').select('id, name').eq('id', Number(body.party_unit_id)).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || String(data.id) === String(unit)) throw new MfgError('Choose the other dairy.');
    return { id: Number(data.id), name: String(data.name) };
  }
  const name = text(body.party_name);
  if (!name) throw new MfgError('Choose who it is.');
  return { id: null, name };
}

interface Entry { kind: JobKind; date: string; qty: number; fat: number; snf: number; remarks: string }
function readEntry(body: Row): Entry {
  const kind = String(body.kind ?? '') as JobKind;
  if (!JOB_KINDS.includes(kind)) throw new MfgError('Choose what the entry is.');
  const date = String(body.entry_date ?? '');
  if (!DATE_RE.test(date) || date > todayIst()) throw new MfgError('Choose the date (not in the future).');
  const qty = num(body.qty);
  if (!(qty > 0)) throw new MfgError('Enter the quantity.');
  const fat = num(body.fat_pct); const snf = num(body.snf_pct);
  if (!(fat >= 0 && snf >= 0 && fat + snf <= 100.0001)) throw new MfgError('Fat and SNF must be between 0 and 100 together.');
  return { kind, date, qty, fat, snf, remarks: text(body.remarks, 200) };
}

/**
 * Saves one entry. Only the owner's stock moves: out when the material is sent, in when the product is taken back.
 * Whole Milk is counted from the tanker acknowledgements, so a job never posts it a second time.
 */
async function post(unit: string, userId: string, userName: string, jobId: number | null, job: Row, e: Entry, productName: string, unitName: string, productId: unknown) {
  await assertDayOpen(unit, e.date);
  const moves = e.kind === 'sent' || e.kind === 'accepted';
  const product = moves ? (await ledgerProducts(unit)).find((p) => p.id === Number(productId)) : undefined;
  if (moves && !product) throw new MfgError('Choose the product.');
  const line = { kind: e.kind, entry_date: e.date, product_name: product?.name ?? productName, unit: product?.unit ?? unitName, qty: e.qty, fat_pct: e.fat, snf_pct: e.snf, remarks: e.remarks || null };
  let ledger: Row | null = null;
  if (product && product.code !== 'WHOLE_MILK') {
    const out = e.kind === 'sent';
    const u = product.unit.toLowerCase();
    if (u === 'nos' && e.qty !== Math.round(e.qty)) throw new MfgError('Enter a whole number of Nos.');
    const q = u === 'nos'
      ? { qty_kg: 0, kg_fat: 0, kg_snf: 0, qty_l: null, qty_nos: out ? -e.qty : e.qty }
      : { ...stockEntry(u === 'l' ? 'L' : 'kg', e.qty, e.fat, e.snf, out ? 'out' : 'in', await getSettings(unit)), qty_nos: 0 };
    ledger = { ...q, product_id: product.id, movement_type: out ? 'CREAM_CONVERSION' : 'RECEIPT', note: `Job work: ${String(job.converter_name)}` };
  }
  const send = async () => {
    const { data, error } = await supabase.rpc('mfg_job_post', { p: { unit_id: Number(unit), user_id: Number(userId), user_name: userName, job_id: jobId, job: jobId ? null : job, line, ledger } });
    if (error) throw await postingError(unit, error, ledger ? [ledger as unknown as { product_id: number }] : []);
    return Number(data);
  };
  const id = product && ledger ? await keepInStock(unit, product, send) : await send();
  await audit(unit, 'job_work', id, e.kind, null, null, userId, userName, { product: line.product_name, qty: e.qty });
  return { id };
}

/** A new job with its first entry: what we sent out, or what we received to convert. */
export async function createJob(unit: string, userId: string, userName: string, body: Row) {
  const weConvert = body.direction === 'in';
  const other = await otherSide(unit, body);
  const { data: mine, error } = await supabase.from('dairy_units').select('name').eq('id', unit).maybeSingle();
  if (error) throw new Error(error.message);
  const me = { id: Number(unit), name: String(mine?.name ?? '') };
  const owner = weConvert ? other : me; const converter = weConvert ? me : other;
  const e = readEntry({ ...body, kind: weConvert ? 'received' : 'sent' });
  const make = text(body.make_product);
  if (!make) throw new MfgError('Enter what is to be made.');
  let material = text(body.material); let unitName = text(body.unit, 10) || 'L';
  if (!weConvert) {
    const p = (await ledgerProducts(unit)).find((x) => x.id === Number(body.product_id));
    if (!p) throw new MfgError('Choose the product.');
    material = p.name; unitName = p.unit;
  }
  if (!material) throw new MfgError('Enter the material.');
  const job = { owner_unit_id: owner.id, owner_name: owner.name, converter_unit_id: converter.id, converter_name: converter.name, material, unit: unitName, make_product: make, remarks: e.remarks || null };
  return post(unit, userId, userName, null, job, e, material, unitName, body.product_id);
}

async function oneJob(unit: string, jobId: number) {
  const job = (await listJobs(unit)).find((j) => j.id === jobId);
  if (!job) throw new MfgError('Job not found', 404);
  return job;
}

export async function addJobEntry(unit: string, userId: string, userName: string, jobId: number, body: Row) {
  const job = await oneJob(unit, jobId);
  const e = readEntry(body);
  const { data: row, error } = await supabase.from('mfg_jobs').select('owner_unit_id, converter_unit_id, converter_name').eq('id', jobId).maybeSingle();
  if (error) throw new Error(error.message);
  const problem = entryProblem(sides(row as Row), Number(unit), e.kind, e.qty, job.balance);
  if (problem) throw new MfgError(problem);
  // material entries are the job's material; the rest are what is being made
  const material = e.kind === 'sent' || e.kind === 'received' || e.kind === 'used';
  const name = material ? job.material : text(body.product_name) || job.make_product;
  const unitName = material ? job.unit : text(body.unit, 10) || job.lines.find((l) => l.kind === 'made')?.unit || 'KG';
  return post(unit, userId, userName, jobId, row as Row, e, name, unitName, body.product_id);
}

export async function cancelJobEntry(unit: string, userId: string, userName: string, jobId: number, lineId: number) {
  const job = await oneJob(unit, jobId);
  const line = job.lines.find((l) => l.id === lineId);
  if (!line || !line.mine) throw new MfgError('Only the dairy that made the entry can cancel it.', 404);
  if (job.status !== 'open') throw new MfgError('This job is closed. Reopen it first.');
  await assertDayOpen(unit, line.entry_date);
  // what was already used or sent back on the strength of this entry must still add up
  const s = { owner_unit_id: job.role === 'owner' ? Number(unit) : null, converter_unit_id: job.converter_in_app ? (job.role === 'converter' ? Number(unit) : -1) : null };
  const after = jobBalance(s, job.lines.map((l) => (l.id === lineId ? { ...l, cancelled: true } : l)));
  if ((line.kind === 'received' || line.kind === 'sent') && after.material_left < -0.0005) throw new MfgError('It cannot be cancelled: the material has already been used.');
  if (line.kind === 'made' && after.made_left < -0.0005) throw new MfgError('It cannot be cancelled: it has already been sent back.');
  if (line.kind === 'sent' && job.converter_in_app && after.sent < after.received - 0.0005) throw new MfgError('It cannot be cancelled: the other side has already received it.');
  if (line.kind === 'returned' && after.returned < after.accepted - 0.0005) throw new MfgError('It cannot be cancelled: the other side has already taken it back.');
  const { error } = await supabase.rpc('mfg_job_cancel', { p: { unit_id: Number(unit), line_id: lineId, user_id: Number(userId) } });
  if (error) throw await postingError(unit, error, []);
  await audit(unit, 'job_work', jobId, 'cancelled', null, 'cancelled', userId, userName, { line: lineId });
  return { ok: true };
}

/** Closing a job only stops new entries; either side can reopen it. */
export async function setJobStatus(unit: string, userId: string, userName: string, jobId: number, status: unknown) {
  const next = status === 'open' ? 'open' : 'closed';
  const job = await oneJob(unit, jobId);
  const { error } = await supabase.from('mfg_jobs').update({ status: next }).eq('id', jobId);
  if (error) throw new Error(error.message);
  await audit(unit, 'job_work', jobId, next === 'open' ? 'reopened' : 'closed', job.status, next, userId, userName);
  return { ok: true };
}
