'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const C = require('./core');
const { prisma, fail, wrap, auth, staffOnly, need, roleIn, can, audit, memberScope, NIL, ENTITIES } = C;
const { hideConfidential } = require('./entities');
const num = v => Number(v);
const dscope = u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { branchId: u.branchId || NIL } : {};
const thisPeriod = () => { const d = new Date(); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const csv = (rows, cols) => [cols.join(','), ...rows.map(r => cols.map(c => { const v = r[c] ?? ''; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(','))].join('\n');
const SETTING_KEYS = ['orgName', 'orgCode', 'motto', 'perCapitaPercent', 'primaryColor', 'accentColor', 'defaultLang'];

module.exports = function (app) {
  // ------------------------------------------------------------------ dashboard (scoped)
  app.get('/api/dashboard', auth, staffOnly, wrap(async (req, res) => {
    const u = req.user; const ms = memberScope(u), ds = dscope(u), hc = hideConfidential(u), per = thisPeriod(); const out = {};
    const g = (k, p) => p.then(v => { out[k] = v; }).catch(() => { out[k] = null; });
    const tasks = [];
    if (await can(u, 'members')) { tasks.push(g('membersByStatus', prisma.member.groupBy({ by: ['status'], where: ms, _count: true }).then(r => Object.fromEntries(r.map(x => [x.status, x._count]))))); }
    if (await can(u, 'unions')) tasks.push(g('unions', prisma.union.count({ where: u.unionId && ['AFA', 'BRO'].includes(u.roleKey) ? { id: u.unionId } : {} })));
    if (await can(u, 'branches')) tasks.push(g('branches', prisma.branch.count({ where: u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { id: u.branchId || NIL } : {} })));
    if (await can(u, 'dues')) tasks.push(g('duesThisMonth', prisma.duesPayment.aggregate({ where: { period: per, ...(u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { member: { branchId: u.branchId || NIL } } : {}) }, _sum: { amount: true }, _count: true }).then(r => ({ period: per, total: num(r._sum.amount || 0), count: r._count }))));
    if (await can(u, 'remittances')) tasks.push(g('remittances', prisma.remittance.groupBy({ by: ['status'], where: u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {}, _count: true, _sum: { amountDue: true, amountPaid: true } }).then(r => r.map(x => ({ status: x.status, count: x._count, due: num(x._sum.amountDue), paid: num(x._sum.amountPaid) })))));
    if (await can(u, 'transactions')) tasks.push(g('finance', prisma.transaction.groupBy({ by: ['txnType'], _sum: { amount: true } }).then(r => { const f = Object.fromEntries(r.map(x => [x.txnType, num(x._sum.amount)])); return { income: f.income || 0, expense: f.expense || 0, balance: (f.income || 0) - (f.expense || 0) }; })));
    if (await can(u, 'disputes')) { tasks.push(g('disputesByStage', prisma.dispute.groupBy({ by: ['stage'], where: { AND: [ds, hc, { status: 'open' }] }, _count: true }).then(r => Object.fromEntries(r.map(x => [x.stage, x._count]))))); tasks.push(g('urgentDisputes', prisma.dispute.count({ where: { AND: [ds, hc, { status: 'open', priority: 'urgent' }] } }))); }
    if (await can(u, 'actions')) tasks.push(g('activeActions', prisma.industrialAction.count({ where: { status: { in: ['active', 'approved', 'balloted'] }, ...(u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {}) } })));
    if (await can(u, 'meetings')) tasks.push(g('upcomingMeetings', prisma.meeting.findMany({ where: { AND: [{ status: 'scheduled', heldOn: { gte: new Date() } }, C.orNull(u)] }, orderBy: { heldOn: 'asc' }, take: 5, select: { id: true, title: true, heldOn: true, venue: true, meetingType: true } })));
    if (await can(u, 'welfare')) tasks.push(g('pendingWelfare', prisma.welfare.count({ where: { status: 'requested', ...(u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {}) } })));
    tasks.push(g('unread', prisma.notification.count({ where: { userId: u.id, read: false } })));
    await Promise.all(tasks); res.json(out);
  }));

  // ------------------------------------------------------------------ reports (scoped, JSON or CSV)
  const REPORTS = {
    'members-by-union': { module: 'members', title: 'Members by union', run: async u => { const r = await prisma.member.groupBy({ by: ['unionId', 'status'], where: memberScope(u), _count: true }); const names = await C.labelsFor('unions', r.map(x => x.unionId)); const m = {}; r.forEach(x => { const k = names[x.unionId] || '\u2014'; m[k] = m[k] || { union: k, active: 0, other: 0, total: 0 }; if (x.status === 'active') m[k].active += x._count; else m[k].other += x._count; m[k].total += x._count; }); return { cols: ['union', 'active', 'other', 'total'], rows: Object.values(m).sort((a, b) => b.total - a.total) }; } },
    'dues-by-month': { module: 'dues', title: 'Dues collected by month', run: async u => { const r = await prisma.duesPayment.groupBy({ by: ['period'], where: u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { member: { branchId: u.branchId || NIL } } : {}, _sum: { amount: true }, _count: true, orderBy: { period: 'desc' }, take: 24 }); return { cols: ['period', 'payments', 'total'], rows: r.map(x => ({ period: x.period, payments: x._count, total: num(x._sum.amount) })) }; } },
    'remittance-status': { module: 'remittances', title: 'Remittances to Congress', run: async u => { const r = await prisma.remittance.findMany({ where: u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {}, orderBy: [{ period: 'desc' }], take: 500 }); const n = await C.labelsFor('unions', r.map(x => x.unionId)); return { cols: ['period', 'union', 'due', 'paid', 'balance', 'status'], rows: r.map(x => ({ period: x.period, union: n[x.unionId], due: num(x.amountDue), paid: num(x.amountPaid), balance: num(x.amountDue) - num(x.amountPaid), status: x.status })) }; } },
    'disputes-by-category': { module: 'disputes', title: 'Disputes by category and stage', run: async u => { const r = await prisma.dispute.groupBy({ by: ['category', 'stage'], where: { AND: [dscope(u), hideConfidential(u)] }, _count: true }); return { cols: ['category', 'stage', 'count'], rows: r.map(x => ({ category: x.category, stage: x.stage, count: x._count })) }; } },
    'income-expense': { module: 'transactions', title: 'Income and spending by category', run: async () => { const r = await prisma.transaction.groupBy({ by: ['txnType', 'category'], _sum: { amount: true }, _count: true }); return { cols: ['type', 'category', 'entries', 'total'], rows: r.map(x => ({ type: x.txnType, category: x.category, entries: x._count, total: num(x._sum.amount) })) }; } },
    'arrears': { module: 'dues', title: 'Members in arrears (last 3 months)', run: async u => { const ps = []; const d = new Date(); for (let i = 0; i < 3; i++) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); ps.push(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`); } const ms = await prisma.member.findMany({ where: { status: 'active', monthlyDues: { gt: 0 }, ...memberScope(u) }, include: { union: { select: { name: true } }, dues: { where: { period: { in: ps } }, select: { period: true } } }, take: 5000 }); const rows = ms.map(m => { const p = new Set(m.dues.map(x => x.period)); const miss = ps.filter(x => !p.has(x)); return { regNo: m.regNo, fullName: m.fullName, union: m.union?.name, monthsMissing: miss.length, owed: miss.length * num(m.monthlyDues) }; }).filter(r => r.monthsMissing); return { cols: ['regNo', 'fullName', 'union', 'monthsMissing', 'owed'], rows }; } },
  };
  app.get('/api/reports', auth, staffOnly, wrap(async (req, res) => { const out = []; for (const [k, r] of Object.entries(REPORTS)) if (await can(req.user, 'reports') && await can(req.user, r.module)) out.push({ key: k, title: r.title }); res.json({ data: out }); }));
  app.get('/api/reports/:name', auth, staffOnly, need('reports'), wrap(async (req, res) => {
    const r = REPORTS[req.params.name]; if (!r) throw fail(404, 'Unknown report.'); if (!(await can(req.user, r.module))) throw fail(403, 'You do not have access to the data in this report.');
    const out = await r.run(req.user); await audit(req, 'report', 'reports', null, { name: req.params.name });
    if (req.query.format === 'csv') return res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${req.params.name}.csv"` }).send('\ufeff' + csv(out.rows, out.cols));
    res.json({ title: r.title, ...out });
  }));

  // ------------------------------------------------------------------ settings / audit
  app.get('/api/settings', auth, staffOnly, need('settings'), wrap(async (req, res) => { const s = await C.settings(); res.json(Object.fromEntries(SETTING_KEYS.map(k => [k, s[k] ?? C.DEFAULTS[k]]))); }));
  app.put('/api/settings', auth, staffOnly, need('settings', 'w'), wrap(async (req, res) => {
    const b = req.body; const done = [];
    for (const k of SETTING_KEYS) { if (b[k] === undefined) continue; let v = String(b[k]).trim();
      if (k === 'orgCode') { v = v.toUpperCase(); if (!/^[A-Z0-9]{2,8}$/.test(v)) throw fail(400, 'Organisation code must be 2\u20138 letters or digits.'); }
      if (k === 'perCapitaPercent') { const n = Number(v); if (!(n >= 0 && n <= 100)) throw fail(400, 'Percentage must be between 0 and 100.'); v = String(n); }
      if (k === 'primaryColor' || k === 'accentColor') { if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw fail(400, 'Colour must look like #7a1f1f.'); }
      if (k === 'defaultLang' && !['en', 'ha'].includes(v)) throw fail(400, 'Language must be en or ha.');
      if (k === 'orgName' && v.length < 3) throw fail(400, 'Organisation name is too short.');
      await C.setSetting(k, v); done.push(k); }
    await audit(req, 'settings', 'settings', null, { keys: done }); res.json({ ok: true, updated: done });
  }));
  app.get('/api/audit', auth, staffOnly, need('audit'), wrap(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1), limit = 50; const where = { AND: [req.query.action ? { action: String(req.query.action) } : {}, req.query.entity ? { entity: String(req.query.entity) } : {}, req.query.userId ? { userId: String(req.query.userId) } : {}] };
    const [total, rows] = await Promise.all([prisma.auditLog.count({ where }), prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit })]);
    const us = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map(r => r.userId).filter(Boolean))] } }, select: { id: true, fullName: true, displayId: true } }); const m = Object.fromEntries(us.map(u => [u.id, `${u.fullName} (${u.displayId})`]));
    res.json({ data: rows.map(r => ({ ...r, user: m[r.userId] || null })), pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  }));

  // ------------------------------------------------------------------ backup (no confidential) and EDC (President, password re-entry, includes confidential)
  async function dump(includeConfidential) {
    const conf = includeConfidential ? {} : { confidential: false };
    const [settings, unions, branches, employers, members, dues, remittances, transactions, disputes, negotiations, sessions, actions, welfare, meetings, activities, circulars, documents, staff] = await Promise.all([
      prisma.setting.findMany(), prisma.union.findMany(), prisma.branch.findMany(), prisma.employer.findMany(), prisma.member.findMany(), prisma.duesPayment.findMany(), prisma.remittance.findMany(), prisma.transaction.findMany(), prisma.dispute.findMany({ where: conf }), prisma.negotiation.findMany(), prisma.negotiationSession.findMany(), prisma.industrialAction.findMany(), prisma.welfare.findMany(), prisma.meeting.findMany(), prisma.activity.findMany(), prisma.circular.findMany(), prisma.document.findMany({ where: conf }),
      prisma.user.findMany({ select: { id: true, displayId: true, fullName: true, roleKey: true, status: true, email: true, phone: true, unionId: true, branchId: true, memberId: true, createdAt: true } })]);
    const ids = disputes.map(d => d.id); const notes = ids.length ? await prisma.disputeNote.findMany({ where: { disputeId: { in: ids } } }) : [];
    return { exportedAt: new Date().toISOString(), includesConfidential: includeConfidential, settings, unions, branches, employers, members, dues, remittances, transactions, disputes, disputeNotes: notes, negotiations, negotiationSessions: sessions, industrialActions: actions, welfare, meetings, activities, circulars, documents, staff };
  }
  const send = (res, name, obj) => res.set({ 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.json"` }).send(JSON.stringify(obj, null, 1));
  app.get('/api/backup/export', auth, staffOnly, need('backup'), wrap(async (req, res) => { await audit(req, 'backup_export', 'backup'); send(res, 'congress-backup', await dump(false)); }));
  const edcFails = new Map();
  app.post('/api/edc/export', auth, roleIn('PRS'), wrap(async (req, res) => {
    const f = edcFails.get(req.user.id); if (f && f.n >= 5 && Date.now() - f.t < 15 * 60 * 1000) throw fail(429, 'Too many wrong attempts. Try again later.');
    const u = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!(await bcrypt.compare(String(req.body.password || ''), u.passwordHash))) { edcFails.set(req.user.id, { n: (f?.n || 0) + 1, t: Date.now() }); await audit(req, 'edc_denied', 'edc'); throw fail(403, 'Wrong password.'); }
    edcFails.delete(req.user.id); await audit(req, 'edc_export', 'edc', null, { confidential: true }); send(res, 'congress-edc-full', await dump(true));
  }));

  // ------------------------------------------------------------------ API keys + read-only /api/v1
  app.get('/api/apikeys', auth, staffOnly, need('api'), wrap(async (req, res) => { res.json({ data: await prisma.apiKey.findMany({ orderBy: { createdAt: 'desc' }, select: { id: true, name: true, revoked: true, createdAt: true } }) }); }));
  app.post('/api/apikeys', auth, staffOnly, need('api', 'w'), wrap(async (req, res) => {
    const name = String(req.body.name || '').trim(); if (name.length < 3) throw fail(400, 'Give the key a name.');
    const key = 'lc_' + crypto.randomBytes(24).toString('hex'); const k = await prisma.apiKey.create({ data: { name: name.slice(0, 80), keyHash: crypto.createHash('sha256').update(key).digest('hex'), createdById: req.user.id } });
    await audit(req, 'create_apikey', 'api', k.id); res.status(201).json({ id: k.id, key, note: 'Copy this key now. It will not be shown again.' });
  }));
  app.delete('/api/apikeys/:id', auth, staffOnly, need('api', 'w'), wrap(async (req, res) => { await prisma.apiKey.update({ where: { id: req.params.id }, data: { revoked: true } }); await audit(req, 'revoke_apikey', 'api', req.params.id); res.json({ ok: true }); }));
  const apiAuth = wrap(async (req, res, next) => {
    const k = String(req.headers['x-api-key'] || ''); if (!k) throw fail(401, 'Missing x-api-key header.');
    const row = await prisma.apiKey.findUnique({ where: { keyHash: crypto.createHash('sha256').update(k).digest('hex') } }); if (!row || row.revoked) throw fail(401, 'Invalid API key.'); next();
  });
  const v1 = (path, model, select, where = {}, order = { createdAt: 'desc' }) => app.get('/api/v1' + path, apiAuth, wrap(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page) || 1), limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
    const [total, data] = await Promise.all([prisma[model].count({ where }), prisma[model].findMany({ where, select, orderBy: order, skip: (page - 1) * limit, take: limit })]); res.json({ data, pagination: { page, limit, total } });
  }));
  v1('/unions', 'union', { regNo: true, name: true, shortName: true, sector: true, state: true, status: true });
  v1('/branches', 'branch', { regNo: true, name: true, lga: true, status: true, unionId: true });
  v1('/members', 'member', { regNo: true, fullName: true, gender: true, unionId: true, branchId: true, jobTitle: true, state: true, lga: true, status: true, dateJoined: true });
  v1('/dues', 'duesPayment', { regNo: true, memberId: true, unionId: true, period: true, amount: true, paidOn: true });
  v1('/disputes', 'dispute', { regNo: true, kind: true, category: true, stage: true, status: true, unionId: true, openedAt: true, resolvedAt: true }, { confidential: false }, { openedAt: 'desc' });
};
