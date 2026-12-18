'use strict';
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const multer = require('multer');
const QRCode = require('qrcode');
const C = require('./core');
const { prisma, fail, wrap, auth, staffOnly, memberOnly, need, roleIn, can, audit, notify, notifyRoles, ROLES, ACCESS, GRANTABLE, CONFIDENTIAL_ROLES, memberScope, NIL, ENTITIES } = C;
const { canSeeConfidential } = require('./entities');

const ALPHA = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randomPassword = (n = 12) => Array.from(crypto.randomBytes(n), b => ALPHA[b % ALPHA.length]).join('');
const hash = p => bcrypt.hash(p, 10);
async function counter(key) { const r = await prisma.$queryRaw`INSERT INTO "Counter"("key","last") VALUES (${key},1) ON CONFLICT("key") DO UPDATE SET "last"="Counter"."last"+1 RETURNING "last"`; return r[0].last; }
async function newDisplayId(role) { return `${role}-${String(await counter('U-' + role)).padStart(4, '0')}`; }
const cleanPhone = p => { if (p === undefined || p === null) return null; const v = String(p).replace(/[\s-]/g, ''); if (!v) return null; if (!/^\+?\d{7,15}$/.test(v)) throw fail(400, 'Phone number is not valid.'); return v; };
const cleanEmail = e => { if (e === undefined || e === null) return null; const v = String(e).trim().toLowerCase(); if (!v) return null; if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw fail(400, 'Email address is not valid.'); return v; };
const publicUser = u => ({ id: u.id, displayId: u.displayId, fullName: u.fullName, roleKey: u.roleKey, role: ROLES[u.roleKey]?.name, roleHa: ROLES[u.roleKey]?.ha, email: u.email, phone: u.phone, status: u.status, unionId: u.unionId, branchId: u.branchId, memberId: u.memberId, mustChangePw: u.mustChangePw, extra: u.extra, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt });

// simple failed-login lock (per identifier, in memory)
const fails = new Map();
const locked = k => { const f = fails.get(k); return f && f.n >= 8 && Date.now() - f.t < 15 * 60 * 1000; };
const note = (k, ok) => { if (ok) fails.delete(k); else { const f = fails.get(k) || { n: 0, t: 0 }; fails.set(k, { n: f.n + 1, t: Date.now() }); } };

module.exports = function (app) {
  // ------------------------------------------------------------------ public
  app.get('/api/public/branding', wrap(async (req, res) => {
    const s = await C.settings(); const g = k => s[k] ?? C.DEFAULTS[k];
    res.json({ orgName: g('orgName'), orgCode: g('orgCode'), motto: g('motto'), primaryColor: g('primaryColor'), accentColor: g('accentColor'), defaultLang: g('defaultLang') });
  }));
  app.get('/api/public/verify/:regNo', wrap(async (req, res) => {
    const m = await prisma.member.findUnique({ where: { regNo: String(req.params.regNo) }, include: { union: true } });
    if (!m) return res.json({ valid: false });
    res.json({ valid: m.status === 'active', status: m.status, name: m.fullName, regNo: m.regNo, union: m.union?.name, jobTitle: m.jobTitle });
  }));

  // ------------------------------------------------------------------ auth
  app.post('/api/auth/login', wrap(async (req, res) => {
    const id = String(req.body.identifier || '').trim(), pw = String(req.body.password || '');
    if (!id || !pw) throw fail(400, 'Enter your ID (or email / phone) and password.');
    const key = id.toLowerCase(); if (locked(key)) throw fail(429, 'Too many wrong attempts. Wait 15 minutes and try again.');
    const u = await prisma.user.findFirst({ where: { OR: [{ displayId: { equals: id, mode: 'insensitive' } }, { email: id.toLowerCase() }, { phone: id.replace(/[\s-]/g, '') }] } });
    const ok = u && await bcrypt.compare(pw, u.passwordHash);
    note(key, !!ok);
    if (!ok) { await audit({ ip: req.ip }, 'login_failed', 'auth', null, { identifier: id.slice(0, 60) }); throw fail(401, 'Wrong ID or password.'); }
    if (u.status !== 'active') throw fail(403, 'This account is not active. Contact the Secretariat.');
    await prisma.user.update({ where: { id: u.id }, data: { lastLoginAt: new Date() } });
    await audit({ user: u, ip: req.ip }, 'login', 'auth', u.id);
    res.json({ token: C.sign(u), user: publicUser(u), mustChangePw: u.mustChangePw });
  }));
  app.post('/api/auth/change-password', auth, wrap(async (req, res) => {
    const cur = String(req.body.current || ''), nw = String(req.body.password || '');
    const u = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!(await bcrypt.compare(cur, u.passwordHash))) throw fail(400, 'Your current password is wrong.');
    if (nw.length < 10) throw fail(400, 'New password must be at least 10 characters.');
    if (!/[A-Za-z]/.test(nw) || !/\d/.test(nw)) throw fail(400, 'New password must contain letters and numbers.');
    if (nw === cur) throw fail(400, 'The new password must be different.');
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hash(nw), mustChangePw: false } });
    await audit(req, 'change_password', 'auth', u.id); res.json({ ok: true });
  }));
  app.get('/api/auth/me', auth, wrap(async (req, res) => {
    const u = await prisma.user.findUnique({ where: { id: req.user.id } });
    const sw = await C.switches();
    res.json({ user: publicUser(u), access: req.user.roleKey === 'MEM' ? {} : await C.accessMap(req.user), modules: sw, grants: req.user.grants });
  }));
  app.get('/api/meta', auth, wrap(async (req, res) => {
    const ents = {};
    for (const [k, c] of Object.entries(ENTITIES)) ents[k] = { key: k, title: c.title, icon: c.icon, noCreate: !!c.noCreate, noPatch: !!c.noPatch, module: c.module || k, stages: c.STAGES, fields: c.fields.map(f => ({ n: f.n, l: f.l, t: f.t, req: !!f.req, ro: !!f.ro, noEdit: !!f.noEdit, list: !!f.list, opts: f.opts, ref: f.ref, ph: f.ph })) };
    res.json({ entities: ents, roles: Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, { name: r.name, ha: r.ha, extra: r.extra, scoped: r.scoped, portal: !!r.portal }])), grantable: GRANTABLE, modules: Object.keys(ACCESS) });
  }));

  // ------------------------------------------------------------------ staff accounts
  const staffScope = {};
  app.get('/api/staff', auth, staffOnly, need('staff'), wrap(async (req, res) => {
    const q = String(req.query.q || '').trim(); const and = [{ roleKey: { not: 'MEM' } }];
    if (q) and.push({ OR: ['fullName', 'displayId', 'email', 'phone'].map(f => ({ [f]: { contains: q, mode: 'insensitive' } })) });
    if (req.query.roleKey) and.push({ roleKey: String(req.query.roleKey) });
    const rows = await prisma.user.findMany({ where: { AND: and }, orderBy: [{ roleKey: 'asc' }, { fullName: 'asc' }], include: { grants: true }, take: 300 });
    res.json({ data: rows.map(u => ({ ...publicUser(u), grants: u.grants.map(g => ({ module: g.module, level: g.level })) })) });
  }));
  async function loadStaff(id) { const u = await prisma.user.findUnique({ where: { id }, include: { grants: true } }); if (!u || u.roleKey === 'MEM') throw fail(404, 'Staff account not found.'); return u; }
  const protectedRole = (actor, target) => { if (target.roleKey === 'PRS' && actor.roleKey !== 'PRS') throw fail(403, 'Only the President can change the President account.'); if (['GSE'].includes(target.roleKey) && !['PRS'].includes(actor.roleKey) && actor.id !== target.id) throw fail(403, 'Only the President can change the General Secretary account.'); };
  app.post('/api/staff', auth, staffOnly, need('staff', 'w'), wrap(async (req, res) => {
    const b = req.body; const role = String(b.roleKey || ''); const r = ROLES[role];
    if (!r || role === 'MEM' || role === 'PRS') throw fail(400, 'Choose a valid role.');
    if (['GSE', 'ICT'].includes(role) && req.user.roleKey !== 'PRS') throw fail(403, 'Only the President can create this role.');
    const fullName = String(b.fullName || '').trim(); if (fullName.length < 3) throw fail(400, 'Full name is required.');
    let unionId = b.unionId || null, branchId = b.branchId || null;
    if (role === 'AFA' && !unionId) throw fail(400, 'Choose the union this administrator belongs to.');
    if (role === 'BRO') { if (!branchId) throw fail(400, 'Choose the branch this officer belongs to.'); const br = await prisma.branch.findUnique({ where: { id: branchId } }); if (!br) throw fail(400, 'Branch not found.'); unionId = br.unionId; }
    if (role !== 'AFA' && role !== 'BRO') { unionId = null; branchId = null; }
    if (unionId && !(await prisma.union.findUnique({ where: { id: unionId } }))) throw fail(400, 'Union not found.');
    const pw = randomPassword(); const displayId = await newDisplayId(role);
    const u = await prisma.user.create({ data: { displayId, fullName, roleKey: role, email: cleanEmail(b.email), phone: cleanPhone(b.phone), passwordHash: await hash(pw), mustChangePw: true, unionId, branchId, extra: b.extra && typeof b.extra === 'object' ? b.extra : undefined } });
    await audit(req, 'create_staff', 'staff', u.id, { displayId, role });
    res.status(201).json({ data: publicUser(u), initialPassword: pw, note: 'Give this password to the officer now. It will not be shown again.' });
  }));
  app.patch('/api/staff/:id', auth, staffOnly, need('staff', 'w'), wrap(async (req, res) => {
    const u = await loadStaff(req.params.id); protectedRole(req.user, u); const b = req.body; const d = {};
    if (b.fullName !== undefined) { const n = String(b.fullName).trim(); if (n.length < 3) throw fail(400, 'Full name is required.'); d.fullName = n; }
    if (b.email !== undefined) d.email = cleanEmail(b.email); if (b.phone !== undefined) d.phone = cleanPhone(b.phone);
    if (b.extra !== undefined && typeof b.extra === 'object') d.extra = b.extra;
    if (b.status !== undefined) { if (!['active', 'suspended'].includes(b.status)) throw fail(400, 'Status must be active or suspended.'); if (u.id === req.user.id) throw fail(400, 'You cannot suspend your own account.'); d.status = b.status; }
    if (u.roleKey === 'AFA' && b.unionId) d.unionId = b.unionId;
    if (u.roleKey === 'BRO' && b.branchId) { const br = await prisma.branch.findUnique({ where: { id: b.branchId } }); if (!br) throw fail(400, 'Branch not found.'); d.branchId = br.id; d.unionId = br.unionId; }
    if (!Object.keys(d).length) throw fail(400, 'Nothing to update.');
    const n = await prisma.user.update({ where: { id: u.id }, data: d }); await audit(req, 'update_staff', 'staff', u.id, { fields: Object.keys(d) }); res.json({ data: publicUser(n) });
  }));
  app.post('/api/staff/:id/reset-password', auth, staffOnly, need('staff', 'w'), wrap(async (req, res) => {
    const u = await loadStaff(req.params.id); protectedRole(req.user, u); if (u.id === req.user.id) throw fail(400, 'Use Change password for your own account.');
    const pw = randomPassword(); await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hash(pw), mustChangePw: true } });
    fails.delete(String(u.displayId).toLowerCase()); await audit(req, 'reset_password', 'staff', u.id); res.json({ initialPassword: pw, note: 'Give this password to the officer now. It will not be shown again.' });
  }));
  app.put('/api/staff/:id/grants', auth, staffOnly, need('access', 'w'), wrap(async (req, res) => {
    const u = await loadStaff(req.params.id); if (u.roleKey !== 'STF') throw fail(400, 'Feature grants only apply to Other Authorised Staff (STF).');
    const list = Array.isArray(req.body.grants) ? req.body.grants : []; const clean = [];
    for (const g of list) { if (!GRANTABLE.includes(g.module)) throw fail(400, `Module "${g.module}" cannot be granted.`); if (!['read', 'write'].includes(g.level)) throw fail(400, 'Level must be read or write.'); clean.push({ userId: u.id, module: g.module, level: g.level }); }
    await prisma.$transaction([prisma.staffGrant.deleteMany({ where: { userId: u.id } }), prisma.staffGrant.createMany({ data: clean })]);
    await audit(req, 'set_grants', 'staff', u.id, { grants: clean.map(c => `${c.module}:${c.level}`) }); res.json({ ok: true, grants: clean.map(c => ({ module: c.module, level: c.level })) });
  }));
  // module switches (President only)
  app.get('/api/modules', auth, roleIn('PRS'), wrap(async (req, res) => { const sw = await C.switches(); res.json({ data: Object.keys(ACCESS).filter(k => !['edc', 'modules', 'access', 'settings'].includes(k)).map(k => ({ key: k, enabled: sw[k] !== false })) }); }));
  app.put('/api/modules/:key', auth, roleIn('PRS'), wrap(async (req, res) => {
    const k = req.params.key; if (!ACCESS[k] || ['edc', 'modules', 'access', 'settings'].includes(k)) throw fail(400, 'This module cannot be switched.');
    const enabled = req.body.enabled === true || req.body.enabled === 'true';
    await prisma.moduleSwitch.upsert({ where: { key: k }, update: { enabled }, create: { key: k, enabled } }); C.bust(); await audit(req, 'module_switch', 'modules', k, { enabled }); res.json({ ok: true, key: k, enabled });
  }));

  // ------------------------------------------------------------------ member accounts / photo / ID card
  async function loadMember(req, id) { const m = await prisma.member.findFirst({ where: { AND: [{ id }, memberScope(req.user)] }, include: { union: true, branch: true } }); if (!m) throw fail(404, 'Member not found.'); return m; }
  app.post('/api/members/:id/account', auth, staffOnly, need('members', 'w'), wrap(async (req, res) => {
    const m = await loadMember(req, req.params.id); const ex = await prisma.user.findUnique({ where: { memberId: m.id } });
    const pw = randomPassword(10); const data = { passwordHash: await hash(pw), mustChangePw: true, status: 'active' };
    let u; if (ex) u = await prisma.user.update({ where: { id: ex.id }, data }); else u = await prisma.user.create({ data: { ...data, displayId: m.regNo, fullName: m.fullName, roleKey: 'MEM', memberId: m.id, unionId: m.unionId, branchId: m.branchId, phone: null, email: null } });
    await audit(req, ex ? 'reset_member_account' : 'create_member_account', 'members', m.id);
    res.status(ex ? 200 : 201).json({ loginId: u.displayId, initialPassword: pw, note: 'Give this to the member now. It will not be shown again.' });
  }));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
  const ptypes = ['image/jpeg', 'image/png', 'image/webp'];
  const doUpload = (req, res) => new Promise((ok, no) => upload.single('file')(req, res, e => e ? no(fail(400, e.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 8 MB).' : 'Upload failed.')) : ok()));
  app.post('/api/members/:id/photo', auth, staffOnly, need('members', 'w'), wrap(async (req, res) => {
    const m = await loadMember(req, req.params.id); await doUpload(req, res); const f = req.file; if (!f) throw fail(400, 'Choose a photo.');
    if (!ptypes.includes(f.mimetype)) throw fail(400, 'Photo must be JPG, PNG or WEBP.'); if (f.size > 1.5 * 1024 * 1024) throw fail(400, 'Photo is too large (max 1.5 MB).');
    const blob = await prisma.fileBlob.create({ data: { name: f.originalname.slice(0, 120), mime: f.mimetype, size: f.size, data: f.buffer } });
    await prisma.member.update({ where: { id: m.id }, data: { photoId: blob.id } }); if (m.photoId) await prisma.fileBlob.delete({ where: { id: m.photoId } }).catch(() => { });
    await audit(req, 'photo', 'members', m.id); res.json({ photoId: blob.id });
  }));
  app.post('/api/documents/:id/file', auth, staffOnly, need('documents', 'w'), wrap(async (req, res) => {
    const d = await prisma.document.findFirst({ where: { AND: [{ id: req.params.id }, ENTITIES.documents.where(req.user)] } }); if (!d) throw fail(404, 'Document not found.');
    if (req.user.roleKey === 'AFA' && d.unionId !== req.user.unionId) throw fail(403, 'Not your union\u2019s document.');
    await doUpload(req, res); const f = req.file; if (!f) throw fail(400, 'Choose a file.');
    const ok = [...ptypes, 'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain'];
    if (!ok.includes(f.mimetype)) throw fail(400, 'Allowed: PDF, Word, Excel, text or image files.');
    const blob = await prisma.fileBlob.create({ data: { name: f.originalname.slice(0, 120), mime: f.mimetype, size: f.size, data: f.buffer } });
    await prisma.document.update({ where: { id: d.id }, data: { fileId: blob.id } }); if (d.fileId) await prisma.fileBlob.delete({ where: { id: d.fileId } }).catch(() => { });
    await audit(req, 'upload', 'documents', d.id); res.json({ fileId: blob.id });
  }));
  app.get('/api/files/:id', auth, wrap(async (req, res) => {
    const id = req.params.id; const u = req.user;
    const [mem, doc] = await Promise.all([prisma.member.findFirst({ where: { photoId: id } }), prisma.document.findFirst({ where: { fileId: id } })]);
    let allowed = false;
    if (mem) { allowed = u.roleKey === 'MEM' ? u.memberId === mem.id : (await can(u, 'members', 'r')) && !!(await prisma.member.findFirst({ where: { AND: [{ id: mem.id }, memberScope(u)] } })); }
    else if (doc) { if (u.roleKey !== 'MEM' && (await can(u, 'documents', 'r'))) { const vis = await prisma.document.findFirst({ where: { AND: [{ id: doc.id }, ENTITIES.documents.where(u)] } }); allowed = !!vis; if (vis && doc.confidential) await audit(req, 'download_confidential', 'documents', doc.id); } }
    if (!allowed) throw fail(404, 'File not found.');
    const f = await prisma.fileBlob.findUnique({ where: { id } }); if (!f) throw fail(404, 'File not found.');
    res.set({ 'Content-Type': f.mime, 'Content-Length': f.size, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="${encodeURIComponent(f.name)}"` }).send(Buffer.from(f.data));
  }));
  async function cardData(m) {
    const base = (process.env.FRONTEND_URL || '').split(',')[0].replace(/\/$/, '');
    const url = `${base}/#verify=${encodeURIComponent(m.regNo)}`; const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 });
    const valid = new Date(); valid.setMonth(11, 31);
    return { regNo: m.regNo, fullName: m.fullName, union: m.union?.name, branch: m.branch?.name, jobTitle: m.jobTitle, status: m.status, photoId: m.photoId, dateJoined: m.dateJoined, validThru: valid.toISOString().slice(0, 10), qr, verifyUrl: url, orgName: await C.getSetting('orgName'), orgCode: await C.getSetting('orgCode') };
  }
  app.get('/api/members/:id/card', auth, staffOnly, need('members'), wrap(async (req, res) => { const m = await loadMember(req, req.params.id); await audit(req, 'view_card', 'members', m.id); res.json({ data: await cardData(m) }); }));

  // ------------------------------------------------------------------ member portal
  const pm = auth; 
  app.get('/api/portal/me', pm, memberOnly, wrap(async (req, res) => {
    const m = await prisma.member.findUnique({ where: { id: req.user.memberId }, include: { union: true, branch: true, employer: true } });
    const paid = await prisma.duesPayment.findMany({ where: { memberId: m.id }, orderBy: { period: 'desc' }, take: 12 });
    const { nin, ...safe } = m; delete safe.union; delete safe.branch; delete safe.employer;
    res.json({ member: safe, union: m.union?.name, branch: m.branch?.name, employer: m.employer?.name, dues: paid, card: await cardData(m) });
  }));
  app.get('/api/portal/circulars', pm, memberOnly, wrap(async (req, res) => {
    const rows = await prisma.circular.findMany({ where: { published: true, audience: { in: ['all', 'members'] }, OR: [{ unionId: null }, { unionId: req.user.unionId || NIL }] }, orderBy: { createdAt: 'desc' }, take: 50 });
    res.json({ data: rows });
  }));
  app.get('/api/portal/grievances', pm, memberOnly, wrap(async (req, res) => {
    const rows = await prisma.dispute.findMany({ where: { memberId: req.user.memberId, reportedById: req.user.id }, orderBy: { openedAt: 'desc' }, select: { id: true, regNo: true, title: true, category: true, stage: true, status: true, openedAt: true, resolvedAt: true, outcome: true, confidential: true } });
    res.json({ data: rows });
  }));
  app.post('/api/portal/grievance', pm, memberOnly, wrap(async (req, res) => {
    const m = await prisma.member.findUnique({ where: { id: req.user.memberId } }); const b = req.body;
    const title = String(b.title || '').trim(), desc = String(b.description || '').trim(); if (title.length < 5) throw fail(400, 'Write a short title for your complaint.'); if (desc.length < 10) throw fail(400, 'Please describe what happened.');
    const cat = ENTITIES.disputes.fields.find(f => f.n === 'category').opts.map(o => o.split('|')[0]).includes(b.category) ? b.category : 'Other';
    const conf = b.confidential === true || cat === 'Victimisation / anti-union action';
    const d = await prisma.dispute.create({ data: { regNo: await C.nextNumber('DSP'), kind: 'individual', category: cat, title: title.slice(0, 200), description: desc.slice(0, 8000), memberId: m.id, unionId: m.unionId, branchId: m.branchId, employerId: m.employerId, confidential: conf, reportedById: req.user.id } });
    await audit(req, 'member_grievance', 'disputes', d.id);
    if (conf) await notifyRoles(['PRS', 'GSE', 'LGL'], 'New confidential complaint', `${d.regNo} was submitted by a member.`);
    else { await notifyRoles(['RCB', 'LGL'], 'New member complaint', `${d.regNo}: ${d.title}`); const afa = await prisma.user.findMany({ where: { roleKey: 'AFA', unionId: m.unionId, status: 'active' } }); for (const a of afa) await notify(a.id, 'New member complaint', `${d.regNo}: ${d.title}`); }
    res.status(201).json({ data: { id: d.id, regNo: d.regNo }, note: `Your complaint number is ${d.regNo}.` });
  }));
  app.get('/api/portal/welfare', pm, memberOnly, wrap(async (req, res) => { res.json({ data: await prisma.welfare.findMany({ where: { memberId: req.user.memberId }, orderBy: { createdAt: 'desc' }, take: 50 }) }); }));
  app.post('/api/portal/welfare', pm, memberOnly, wrap(async (req, res) => {
    const m = await prisma.member.findUnique({ where: { id: req.user.memberId } }); const b = req.body;
    const kinds = ENTITIES.welfare.fields.find(f => f.n === 'kind').opts.map(o => o.split('|')[0]); if (!kinds.includes(b.kind)) throw fail(400, 'Choose the kind of help you need.');
    const amount = b.amount === undefined || b.amount === '' ? null : Number(b.amount); if (amount !== null && (!Number.isFinite(amount) || amount < 0)) throw fail(400, 'Amount is not valid.');
    const w = await prisma.welfare.create({ data: { regNo: await C.nextNumber('WLF'), memberId: m.id, unionId: m.unionId, kind: b.kind, amount, description: String(b.description || '').slice(0, 4000), requestedById: req.user.id } });
    await notifyRoles(['EDW'], 'New welfare request', `${w.regNo} from ${m.fullName}`); await audit(req, 'member_welfare_request', 'welfare', w.id);
    res.status(201).json({ data: { id: w.id, regNo: w.regNo } });
  }));
  app.get('/api/portal/dues', pm, memberOnly, wrap(async (req, res) => { res.json({ data: await prisma.duesPayment.findMany({ where: { memberId: req.user.memberId }, orderBy: { period: 'desc' }, take: 60 }) }); }));
};
module.exports.randomPassword = randomPassword; module.exports.hash = hash; module.exports.newDisplayId = newDisplayId; module.exports.counter = counter;
