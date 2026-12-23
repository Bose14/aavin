import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import { requireRole } from '../middleware/requireRole';
import { numericParams } from '../middleware/idParams';
import { rateLimit } from '../middleware/rateLimit';
import { MfgError } from '../lib/mfgStore';
import { createAgentKey, listAgents, revokeAgentKey, touchAgent, verifyAgentKey } from '../lib/agentKeys';
import type { AgentWho } from '../lib/agentKeys';
import { MAX_FILE_BYTES, deleteFileContent, getFile, listAnalyzerResults, listFiles, receiveFile, remapFile, remapUnmapped } from '../lib/inboxStore';
import { fail as sendFail } from '../lib/http';

const fail = (res: Response, req: Request, err: unknown) => sendFail(res, req, err, MfgError);

/**
 * The plant agent's own calls: it proves itself with its key ("Authorization: Bearer avk_..."), not with a person's login.
 * A key only ever reaches its own dairy unit, and only these two calls.
 */
export const agentRouter = Router();
agentRouter.use(rateLimit({ max: 300 }));
async function agentAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const who = await verifyAgentKey(req.header('authorization'));
    if (!who) { res.status(401).json({ error: 'This agent key is not valid (or has been switched off).' }); return; }
    (req as Request & { agent: AgentWho }).agent = who;
    next();
  } catch (err) { fail(res, req, err); }
}
const agentOf = (req: Request) => (req as Request & { agent: AgentWho }).agent;

agentRouter.post('/heartbeat', agentAuth, express.json({ limit: '10kb' }), async (req, res) => {
  try { await touchAgent(agentOf(req).id, req.body ?? {}); res.json({ ok: true }); } catch (err) { fail(res, req, err); }
});
// The file is the request body as it is (application/octet-stream); its name and time come in headers.
agentRouter.post('/files', agentAuth, express.raw({ type: 'application/octet-stream', limit: MAX_FILE_BYTES }), async (req, res) => {
  try {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.json(await receiveFile(agentOf(req), String(req.header('x-file-name') ?? ''), body, req.header('x-file-modified') ?? undefined));
  } catch (err) { fail(res, req, err); }
});

/** What admin sees and manages: the agents (keys) and the files received. */
export const agentAdminRouter = Router();
numericParams(agentAdminRouter, 'id');
agentAdminRouter.use(authMiddleware);
const staff = requireRole('admin', 'qc');
const admin = requireRole('admin');
const unit = (req: Request) => req.profile.dairy_unit_id as string;

agentAdminRouter.get('/agents', staff, async (req, res) => { try { res.json(await listAgents(unit(req))); } catch (err) { fail(res, req, err); } });
agentAdminRouter.post('/agents', admin, async (req, res) => {
  try { res.json(await createAgentKey(unit(req), String(req.body?.name ?? ''), String(req.profile.full_name ?? req.user.email ?? 'Admin'))); } catch (err) { fail(res, req, err); }
});
agentAdminRouter.delete('/agents/:id', admin, async (req, res) => {
  try { await revokeAgentKey(unit(req), Number(req.params.id)); res.json({ ok: true }); } catch (err) { fail(res, req, err); }
});
agentAdminRouter.get('/files', staff, async (req, res) => {
  try { res.json(await listFiles(unit(req), { status: String(req.query.status ?? ''), from: String(req.query.from ?? ''), to: String(req.query.to ?? '') })); } catch (err) { fail(res, req, err); }
});
agentAdminRouter.get('/results', staff, async (req, res) => {
  try { res.json(await listAnalyzerResults(unit(req), { from: String(req.query.from ?? ''), to: String(req.query.to ?? ''), q: String(req.query.q ?? '') })); } catch (err) { fail(res, req, err); }
});
agentAdminRouter.get('/files/:id/download', staff, async (req, res) => {
  try {
    const f = await getFile(unit(req), Number(req.params.id));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`);
    res.send(f.bytes);
  } catch (err) { fail(res, req, err); }
});
agentAdminRouter.delete('/files/:id', admin, async (req, res) => { try { res.json(await deleteFileContent(unit(req), Number(req.params.id))); } catch (err) { fail(res, req, err); } });
agentAdminRouter.post('/files/:id/remap', admin, async (req, res) => { try { res.json(await remapFile(unit(req), Number(req.params.id))); } catch (err) { fail(res, req, err); } });
agentAdminRouter.post('/files/remap-all', admin, async (req, res) => { try { res.json({ files: await remapUnmapped(unit(req)) }); } catch (err) { fail(res, req, err); } });
