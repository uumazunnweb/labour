'use strict';
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const jwt = require('jsonwebtoken');

// ---------------------------------------------------------------- database
function cleanUrl(u) { try { const x = new URL(u); ['sslmode', 'uselibpqcompat', 'sslrootcert', 'ssl', 'schema'].forEach(k => x.searchParams.delete(k)); return x.toString(); } catch { return u; } }
const ssl = process.env.DB_SSL === 'false' ? undefined : { rejectUnauthorized: process.env.DB_SSL_STRICT === 'true' };
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: cleanUrl(process.env.DATABASE_URL || ''), ssl, max: Number(process.env.DB_POOL || 5) }) });

const JWT_SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET || 'development-only-secret-change-me-please-123456';
if (process.env.NODE_ENV === 'production' && JWT_SECRET.length < 32) throw new Error('Set JWT_SECRET (or SESSION_SECRET) to at least 32 characters');
const fail = (status, message) => Object.assign(new Error(message), { status });
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------------------------------------------------------------- settings
const cache = { settings: null, at: 0, switches: null, swAt: 0 };
async function settings() { if (!cache.settings || Date.now() - cache.at > 15000) { const rows = await prisma.setting.findMany(); cache.settings = Object.fromEntries(rows.map(r => [r.key, r.value])); cache.at = Date.now(); } return cache.settings; }
const DEFAULTS = { orgName: process.env.ORG_NAME || 'Labour Congress', orgCode: process.env.ORG_CODE || 'KLC', motto: 'Unity, Solidarity, Justice|Hadin kai, Hakuri, Adalci', perCapitaPercent: '10', primaryColor: '#7a1f1f', accentColor: '#c8962b', defaultLang: 'en' };
async function getSetting(k) { const s = await settings(); return s[k] ?? DEFAULTS[k]; }
async function setSetting(k, v) { await prisma.setting.upsert({ where: { key: k }, update: { value: String(v) }, create: { key: k, value: String(v) } }); cache.settings = null; }
async function switches() { if (!cache.switches || Date.now() - cache.swAt > 15000) { const rows = await prisma.moduleSwitch.findMany(); cache.switches = Object.fromEntries(rows.map(r => [r.key, r.enabled])); cache.swAt = Date.now(); } return cache.switches; }
const bust = () => { cache.settings = null; cache.switches = null; };

// ---------------------------------------------------------------- numbering: ORG/PREFIX/YEAR/000001, one atomic counter per prefix and year
async function nextNumber(prefix, client) {
  const c = client || prisma; const year = new Date().getFullYear(); const key = `${prefix}-${year}`;
  const r = await c.$queryRaw`INSERT INTO "Counter"("key","last") VALUES (${key},1) ON CONFLICT("key") DO UPDATE SET "last"="Counter"."last"+1 RETURNING "last"`;
  const org = String(await getSetting('orgCode')).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ORG';
  return `${org}/${prefix}/${year}/${String(r[0].last).padStart(6, '0')}`;
}

// ---------------------------------------------------------------- roles and access (from the plan)
const ROLES = {
  PRS: { name: 'President', ha: 'Shugaba', unit: 'Congress Secretariat', extra: ['Office / Unit|Ofis / Sashe'] },
  GSE: { name: 'General Secretary', ha: 'Babban Sakatare', unit: 'Congress Secretariat', extra: ['Office / Unit|Ofis / Sashe'] },
  FNS: { name: 'Financial Secretary / Treasurer', ha: 'Mai Kudi', unit: 'Finance', extra: ['Qualification|Takardar karatu', 'Grade Level|Mataki'] },
  RCB: { name: 'Research & Collective Bargaining Head', ha: 'Shugaban Bincike da Tattaunawa', unit: 'Research & Bargaining', extra: ['Qualification|Takardar karatu', 'Specialty|Fannin aiki'] },
  LGL: { name: 'Legal Officer', ha: 'Jami\u2019in Shari\u2019a', unit: 'Legal', extra: ['Qualification|Takardar karatu', 'Call-to-Bar No.|Lambar kira zuwa Bar'] },
  ORG: { name: 'Organising & Mobilisation Secretary', ha: 'Sakataren Tsari da Wayar da Kai', unit: 'Organising', extra: ['Department / Unit|Sashe'] },
  EDW: { name: 'Education & Welfare Secretary', ha: 'Sakataren Ilimi da Walwala', unit: 'Education & Welfare', extra: ['Qualification|Takardar karatu'] },
  ICT: { name: 'Head of ICT', ha: 'Shugaban ICT', unit: 'ICT Unit', extra: ['Qualification|Takardar karatu', 'Office|Ofis'] },
  MBR: { name: 'Membership & Registry Officer', ha: 'Jami\u2019in Rajista da Mambobi', unit: 'Registry', extra: ['Office / Unit|Ofis / Sashe'] },
  AUD: { name: 'Internal Auditor', ha: 'Mai Duba Asusu', unit: 'Audit', extra: ['Qualification|Takardar karatu', 'Registration No.|Lambar rajista'] },
  AFA: { name: 'Affiliate Union Administrator', ha: 'Admin na Kungiya', unit: 'Affiliate union', extra: ['Office held|Mukamin da yake rike'], scoped: 'union' },
  BRO: { name: 'Branch Officer', ha: 'Jami\u2019in Reshe', unit: 'Branch', extra: ['Office held|Mukamin da yake rike'], scoped: 'branch' },
  STF: { name: 'Other Authorised Staff', ha: 'Sauran Ma\u2019aikata Masu Izini', unit: 'Any unit', extra: ['Department / Unit|Sashe'] },
  MEM: { name: 'Member', ha: 'Mamba', unit: 'Member', extra: [], portal: true },
};
const A = (...x) => x;
const CONGRESS = A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'ICT', 'MBR', 'AUD');
// module: { r: roles who can read, w: roles who can write }
const ACCESS = {
  unions: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'MBR', 'AUD', 'ICT', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'MBR') },
  branches: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'ORG', 'EDW', 'MBR', 'AUD', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'ORG', 'MBR', 'AFA') },
  employers: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'MBR', 'AUD', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'RCB', 'ORG', 'MBR', 'AFA') },
  members: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'MBR', 'AUD', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'ORG', 'MBR', 'AFA', 'BRO') },
  dues: { r: A('PRS', 'GSE', 'FNS', 'AUD', 'MBR', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'FNS', 'AFA', 'BRO') },
  remittances: { r: A('PRS', 'GSE', 'FNS', 'AUD', 'AFA'), w: A('PRS', 'GSE', 'FNS', 'AFA') },
  transactions: { r: A('PRS', 'GSE', 'FNS', 'AUD'), w: A('PRS', 'GSE', 'FNS') },
  disputes: { r: A('PRS', 'GSE', 'RCB', 'LGL', 'EDW', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'RCB', 'LGL', 'AFA', 'BRO') },
  negotiations: { r: A('PRS', 'GSE', 'RCB', 'LGL', 'AFA'), w: A('PRS', 'GSE', 'RCB') },
  actions: { r: A('PRS', 'GSE', 'RCB', 'LGL', 'ORG', 'AFA'), w: A('PRS', 'GSE', 'RCB', 'ORG') },
  welfare: { r: A('PRS', 'GSE', 'FNS', 'EDW', 'LGL', 'AFA'), w: A('PRS', 'GSE', 'EDW', 'FNS', 'AFA') },
  meetings: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'ICT', 'MBR', 'AUD', 'AFA'), w: A('PRS', 'GSE') },
  activities: { r: A('PRS', 'GSE', 'RCB', 'ORG', 'EDW', 'MBR', 'AFA', 'BRO'), w: A('PRS', 'GSE', 'ORG', 'EDW', 'AFA', 'BRO') },
  circulars: { r: A(...CONGRESS, 'AFA', 'BRO'), w: A('PRS', 'GSE', 'ORG', 'ICT', 'AFA') },
  documents: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'ICT', 'MBR', 'AUD', 'AFA'), w: A('PRS', 'GSE', 'RCB', 'LGL', 'ICT', 'MBR', 'AFA') },
  reports: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'ICT', 'MBR', 'AUD', 'AFA'), w: [] },
  staff: { r: A('PRS', 'GSE', 'FNS', 'RCB', 'LGL', 'ORG', 'EDW', 'ICT', 'MBR', 'AUD'), w: A('PRS', 'GSE', 'ICT') },
  audit: { r: A('PRS', 'GSE', 'ICT', 'AUD'), w: [] },
  settings: { r: A('PRS', 'GSE', 'ICT'), w: A('PRS', 'ICT') },
  backup: { r: A('PRS', 'ICT'), w: A('PRS', 'ICT') },
  access: { r: A('PRS', 'GSE', 'ICT'), w: A('PRS', 'GSE', 'ICT') },
  api: { r: A('PRS', 'ICT'), w: A('PRS', 'ICT') },
  edc: { r: A('PRS'), w: A('PRS') },
  modules: { r: A('PRS'), w: A('PRS') },
};
const ALWAYS_ON = new Set(['modules', 'edc', 'access', 'settings']);
const GRANTABLE = Object.keys(ACCESS).filter(k => !['edc', 'modules', 'access', 'api', 'backup', 'settings', 'audit'].includes(k));
// Roles that may open confidential disputes (whistle-blower / victimisation) and confidential documents
const CONFIDENTIAL_ROLES = A('PRS', 'GSE', 'LGL');

async function can(user, module, level = 'r') {
  const a = ACCESS[module]; if (!a) return false;
  if (!ALWAYS_ON.has(module)) { const sw = await switches(); if (sw[module] === false) return false; }
  if (a[level].includes(user.roleKey)) return true;
  if (user.roleKey === 'STF') { const g = user.grants[module]; if (g === 'w') return true; if (g === 'r' && level === 'r') return true; }
  return false;
}
const need = (module, level = 'r') => wrap(async (req, res, next) => { if (!(await can(req.user, module, level))) throw fail(403, 'You do not have permission for this section.'); next(); });
async function accessMap(user) { const m = {}; for (const k of Object.keys(ACCESS)) { if (await can(user, k, 'w')) m[k] = 'w'; else if (await can(user, k, 'r')) m[k] = 'r'; } return m; }

// ---------------------------------------------------------------- auth middleware
function sign(u) { return jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h', issuer: 'labour-congress' }); }
const auth = wrap(async (req, res, next) => {
  const h = req.headers.authorization || ''; const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!t) throw fail(401, 'Please sign in.');
  let p; try { p = jwt.verify(t, JWT_SECRET, { issuer: 'labour-congress' }); } catch { throw fail(401, 'Your session has expired. Please sign in again.'); }
  const u = await prisma.user.findUnique({ where: { id: p.id }, include: { grants: true } });
  if (!u || u.status !== 'active') throw fail(401, 'This account is not active.');
  req.user = { id: u.id, displayId: u.displayId, fullName: u.fullName, roleKey: u.roleKey, unionId: u.unionId, branchId: u.branchId, memberId: u.memberId, mustChangePw: u.mustChangePw, grants: Object.fromEntries(u.grants.map(g => [g.module, g.level === 'write' ? 'w' : 'r'])) };
  if (req.user.mustChangePw && !/^\/api\/auth\/(change-password|me)(\?|$)/.test(req.originalUrl)) throw Object.assign(fail(403, 'You must change your password first.'), { code: 'MUST_CHANGE_PASSWORD' });
  next();
});
const staffOnly = wrap(async (req, res, next) => { if (req.user.roleKey === 'MEM') throw fail(403, 'Staff only.'); next(); });
const memberOnly = wrap(async (req, res, next) => { if (req.user.roleKey !== 'MEM' || !req.user.memberId) throw fail(403, 'Members only.'); next(); });
const roleIn = (...roles) => wrap(async (req, res, next) => { if (!roles.includes(req.user.roleKey)) throw fail(403, 'You do not have permission for this action.'); next(); });

async function audit(req, action, entity, entityId, detail) {
  try { await prisma.auditLog.create({ data: { userId: req?.user?.id || null, action, entity: entity || null, entityId: entityId || null, detail: detail || undefined, ip: req?.ip || null } }); } catch (e) { console.error('audit failed:', e.message); }
}
async function notify(userId, title, body) { try { if (userId) await prisma.notification.create({ data: { userId, title, body } }); } catch (e) { console.error('notify', e.message); } }
async function notifyRoles(roleKeys, title, body) { try { const us = await prisma.user.findMany({ where: { roleKey: { in: roleKeys }, status: 'active' }, select: { id: true } }); if (us.length) await prisma.notification.createMany({ data: us.map(u => ({ userId: u.id, title, body })) }); } catch (e) { console.error('notify', e.message); } }

// ---------------------------------------------------------------- reference lookups (labels for ids)
const REFS = {
  unions: { model: 'union', label: r => r.shortName ? `${r.name} (${r.shortName})` : r.name, search: ['name', 'shortName', 'regNo'], order: { name: 'asc' } },
  branches: { model: 'branch', label: r => `${r.name}`, search: ['name', 'regNo'], order: { name: 'asc' } },
  employers: { model: 'employer', label: r => r.name, search: ['name', 'regNo'], order: { name: 'asc' } },
  members: { model: 'member', label: r => `${r.fullName} (${r.regNo})`, search: ['fullName', 'regNo', 'staffNo'], order: { fullName: 'asc' } },
  users: { model: 'user', label: r => `${r.fullName} (${r.roleKey})`, search: ['fullName', 'displayId'], order: { fullName: 'asc' } },
  disputes: { model: 'dispute', label: r => `${r.regNo} \u2013 ${r.title}`, search: ['regNo', 'title'], order: { openedAt: 'desc' } },
};
async function labelsFor(refKey, ids) {
  const r = REFS[refKey]; ids = [...new Set(ids.filter(Boolean))]; if (!ids.length) return {};
  const rows = await prisma[r.model].findMany({ where: { id: { in: ids } } });
  return Object.fromEntries(rows.map(x => [x.id, r.label(x)]));
}

// ---------------------------------------------------------------- scope: which rows each user may see
function unionScope(u, f = 'unionId') { if (u.roleKey === 'AFA' || u.roleKey === 'BRO') return { [f]: u.unionId || '00000000-0000-0000-0000-000000000000' }; return {}; }
function memberScope(u) { if (u.roleKey === 'AFA') return { unionId: u.unionId || NIL }; if (u.roleKey === 'BRO') return { branchId: u.branchId || NIL }; return {}; }
const NIL = '00000000-0000-0000-0000-000000000000';
const orNull = (u, f = 'unionId') => (u.roleKey === 'AFA' || u.roleKey === 'BRO') ? { OR: [{ [f]: u.unionId || NIL }, { [f]: null }] } : {};

// ---------------------------------------------------------------- value coercion for forms
function coerce(field, raw) {
  if (raw === undefined) return undefined;
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) { if (field.req) throw fail(400, `${field.l.split('|')[0]} is required.`); return null; }
  switch (field.t) {
    case 'number': case 'money': { const n = Number(raw); if (!Number.isFinite(n)) throw fail(400, `${field.l.split('|')[0]} must be a number.`); if (n < 0) throw fail(400, `${field.l.split('|')[0]} cannot be negative.`); return field.int ? Math.trunc(n) : n; }
    case 'lines': { const arr = (Array.isArray(raw) ? raw : String(raw).split(/\r?\n/)).map(x => String(x).trim()).filter(Boolean).slice(0, 500); return arr; }
    case 'bool': return raw === true || raw === 'true' || raw === 1 || raw === '1' || raw === 'on';
    case 'date': { const d = new Date(String(raw).slice(0, 10) + 'T00:00:00Z'); if (isNaN(d)) throw fail(400, `${field.l.split('|')[0]} is not a valid date.`); return d; }
    case 'datetime': { const d = new Date(raw); if (isNaN(d)) throw fail(400, `${field.l.split('|')[0]} is not a valid date and time.`); return d; }
    case 'select': { const v = String(raw).trim(); const allowed = (field.opts || []).map(o => String(o).split('|')[0]); if (allowed.length && !allowed.includes(v)) throw fail(400, `${field.l.split('|')[0]}: choose a value from the list.`); return v; }
    case 'email': { const v = String(raw).trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw fail(400, 'Email address is not valid.'); return v; }
    default: return String(raw).trim().slice(0, field.t === 'textarea' ? 8000 : 500);
  }
}

// ---------------------------------------------------------------- generic entity registry + CRUD
const ENTITIES = {};
function entity(cfg) { ENTITIES[cfg.key] = cfg; return cfg; }
function listFields(cfg) { return cfg.fields.filter(f => f.list); }
async function decorate(cfg, rows, req) {
  const refFields = cfg.fields.filter(f => f.t === 'ref');
  const out = rows.map(r => ({ ...r }));
  for (const f of refFields) { const m = await labelsFor(f.ref, rows.map(r => r[f.n])); out.forEach(r => { r._labels = r._labels || {}; if (r[f.n]) r._labels[f.n] = m[r[f.n]] || '\u2014'; }); }
  return cfg.decorate ? cfg.decorate(out, req) : out;
}
const NONNULL = new Set(['status', 'stage', 'priority', 'kind', 'checkoff', 'confidential', 'monthlyDues', 'published', 'audience']);
const dropNulls = d => { for (const k of Object.keys(d)) if (d[k] === null && NONNULL.has(k)) delete d[k]; };
function register(app, cfg) {
  const base = `/api/${cfg.key}`; const mod = cfg.module || cfg.key;
  const scope = req => (cfg.scope ? cfg.scope(req.user) : {});
  const model = () => prisma[cfg.model];
  const maskRow = (r, req) => (cfg.mask ? cfg.mask(r, req.user) : r);

  app.get(base, auth, staffOnly, need(mod), wrap(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1), limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const and = [scope(req)]; const q = String(req.query.q || '').trim();
    if (cfg.where) and.push(cfg.where(req.user));
    if (q && cfg.search?.length) and.push({ OR: cfg.search.map(f => ({ [f]: { contains: q, mode: 'insensitive' } })) });
    for (const f of cfg.filters || []) if (req.query[f]) and.push({ [f]: String(req.query[f]) });
    const where = { AND: and.filter(x => x && Object.keys(x).length) };
    const [total, rows] = await Promise.all([model().count({ where }), model().findMany({ where, orderBy: cfg.order || { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit })]);
    const data = (await decorate(cfg, rows, req)).map(r => maskRow(r, req));
    res.json({ data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  }));

  app.get(`${base}/:id`, auth, staffOnly, need(mod), wrap(async (req, res) => {
    const row = await model().findFirst({ where: { AND: [{ id: req.params.id }, scope(req), cfg.where ? cfg.where(req.user) : {}] } });
    if (!row) throw fail(404, 'Record not found.');
    if (cfg.onView) await cfg.onView(req, row);
    const [d] = await decorate(cfg, [row], req); res.json({ data: maskRow(d, req) });
  }));

  if (!cfg.noCreate) app.post(base, auth, staffOnly, need(mod, 'w'), wrap(async (req, res) => {
    const data = {};
    for (const f of cfg.fields) { if (f.ro) continue; const v = coerce(f, req.body[f.n]); if (v !== undefined) data[f.n] = v; }
    dropNulls(data);
    if (cfg.beforeCreate) await cfg.beforeCreate(req, data);
    for (const f of cfg.fields) if (f.req && !f.ro && (data[f.n] === undefined || data[f.n] === null)) throw fail(400, `${f.l.split('|')[0]} is required.`);
    if (cfg.prefix) data.regNo = await nextNumber(cfg.prefix);
    const row = await model().create({ data });
    if (cfg.afterCreate) await cfg.afterCreate(req, row);
    await audit(req, 'create', cfg.key, row.id, { regNo: row.regNo });
    res.status(201).json({ data: row });
  }));

  if (!cfg.noPatch) app.patch(`${base}/:id`, auth, staffOnly, need(mod, 'w'), wrap(async (req, res) => {
    const old = await model().findFirst({ where: { AND: [{ id: req.params.id }, scope(req), cfg.where ? cfg.where(req.user) : {}] } });
    if (!old) throw fail(404, 'Record not found.');
    if (cfg.canEdit) await cfg.canEdit(req, old);
    const data = {};
    for (const f of cfg.fields) { if (f.ro || f.noEdit) continue; if (req.body[f.n] === undefined) continue; const v = coerce(f, req.body[f.n]); if (v !== undefined) data[f.n] = v; }
    dropNulls(data);
    if (cfg.beforeUpdate) await cfg.beforeUpdate(req, data, old);
    if (!Object.keys(data).length) throw fail(400, 'Nothing to update.');
    const row = await model().update({ where: { id: old.id }, data });
    if (cfg.afterUpdate) await cfg.afterUpdate(req, row, old);
    await audit(req, 'update', cfg.key, row.id, { fields: Object.keys(data) });
    res.json({ data: row });
  }));
}

// Autocomplete for reference fields (scoped)
function lookupRoutes(app) {
  app.get('/api/lookups/:ref', auth, wrap(async (req, res) => {
    const r = REFS[req.params.ref]; if (!r) throw fail(404, 'Unknown list.');
    const u = req.user; if (u.roleKey === 'MEM') throw fail(403, 'Staff only.');
    let scope = {};
    if (req.params.ref === 'members') scope = memberScope(u);
    if (req.params.ref === 'unions' && (u.roleKey === 'AFA' || u.roleKey === 'BRO')) scope = { id: u.unionId || NIL };
    if (req.params.ref === 'branches') { if (u.roleKey === 'AFA') scope = { unionId: u.unionId || NIL }; if (u.roleKey === 'BRO') scope = { id: u.branchId || NIL }; }
    if (req.params.ref === 'users' && !(await can(u, 'staff', 'r')) && !(await can(u, 'disputes', 'w'))) throw fail(403, 'Permission denied.');
    const q = String(req.query.q || '').trim();
    const where = { AND: [scope, ...(req.params.ref === 'users' ? [{ roleKey: { not: 'MEM' } }] : []), ...(q ? [{ OR: r.search.map(f => ({ [f]: { contains: q, mode: 'insensitive' } })) }] : []), ...(req.query.unionId ? [{ unionId: String(req.query.unionId) }] : [])] };
    const rows = await prisma[r.model].findMany({ where, orderBy: r.order, take: 30 });
    res.json({ data: rows.map(x => ({ id: x.id, label: r.label(x) })) });
  }));
}

// friendly database errors
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  let status = err.status || 500, msg = err.message;
  if (err.code === 'P2002') { status = 409; msg = 'This record already exists (a value that must be unique is already used).'; }
  else if (err.code === 'P2003') { status = 400; msg = 'One of the selected records does not exist.'; }
  else if (err.code === 'P2025') { status = 404; msg = 'Record not found.'; }
  else if (/Invalid .*invocation|Unique constraint|Argument/.test(String(msg)) && !err.status) { status = 400; msg = 'Some of the information is not valid. Please check the form and try again.'; }
  if (status >= 500) { console.error(err); msg = 'Something went wrong on the server. Please try again.'; }
  res.status(status).json({ error: msg, code: err.code && String(err.code).startsWith('MUST') ? err.code : undefined });
}

module.exports = { prisma, fail, wrap, JWT_SECRET, settings, getSetting, setSetting, DEFAULTS, bust, nextNumber, ROLES, ACCESS, GRANTABLE, CONFIDENTIAL_ROLES, can, need, accessMap, sign, auth, staffOnly, memberOnly, roleIn, audit, notify, notifyRoles, REFS, labelsFor, unionScope, memberScope, orNull, NIL, coerce, ENTITIES, entity, register, lookupRoutes, decorate, errorHandler, switches };
