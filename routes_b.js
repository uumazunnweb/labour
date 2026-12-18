'use strict';
const C = require('./core');
const { prisma, fail, wrap, auth, staffOnly, need, roleIn, can, audit, notify, notifyRoles, ROLES, CONFIDENTIAL_ROLES, memberScope, NIL, ENTITIES } = C;
const { canSeeConfidential, hideConfidential } = require('./entities');
const num = v => Number(v);
const period = p => { if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''))) throw fail(400, 'Month must look like 2026-03.'); return String(p); };
const dscope = u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { branchId: u.branchId || NIL } : {};

module.exports = function (app) {
  // ------------------------------------------------------------------ dues: check-off generation + arrears
  app.post('/api/dues/checkoff', auth, staffOnly, need('dues', 'w'), roleIn('PRS', 'GSE', 'FNS', 'AFA'), wrap(async (req, res) => {
    const per = period(req.body.period); const u = req.user;
    const unionId = u.roleKey === 'AFA' ? u.unionId : (req.body.unionId || null);
    const members = await prisma.member.findMany({ where: { status: 'active', checkoff: true, monthlyDues: { gt: 0 }, ...(unionId ? { unionId } : {}), dues: { none: { period: per } } } });
    if (!members.length) return res.json({ created: 0, total: 0, note: 'No members to process (already done, or nobody is on check-off).' });
    let created = 0, total = 0;
    for (const m of members) {
      const regNo = await C.nextNumber('DUE');
      try { await prisma.duesPayment.create({ data: { regNo, memberId: m.id, unionId: m.unionId, period: per, amount: m.monthlyDues, method: 'Check-off', source: 'check-off', recordedById: u.id } }); created++; total += num(m.monthlyDues); } catch (e) { if (e.code !== 'P2002') throw e; }
    }
    await audit(req, 'checkoff', 'dues', null, { period: per, created, total, unionId }); res.json({ created, total });
  }));
  app.get('/api/dues/arrears', auth, staffOnly, need('dues'), wrap(async (req, res) => {
    const months = Math.min(12, Math.max(1, parseInt(req.query.months) || 3)); const periods = []; const d = new Date();
    for (let i = 0; i < months; i++) { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); periods.push(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`); }
    const where = { status: 'active', monthlyDues: { gt: 0 }, ...C.memberScope(req.user), ...(req.query.unionId && !['AFA', 'BRO'].includes(req.user.roleKey) ? { unionId: String(req.query.unionId) } : {}) };
    const mems = await prisma.member.findMany({ where, include: { union: { select: { name: true } }, dues: { where: { period: { in: periods } }, select: { period: true } } }, orderBy: { fullName: 'asc' }, take: 5000 });
    const rows = mems.map(m => { const paid = new Set(m.dues.map(x => x.period)); const missing = periods.filter(p => !paid.has(p)); return { id: m.id, regNo: m.regNo, fullName: m.fullName, union: m.union?.name, monthlyDues: m.monthlyDues, missing, owed: missing.length * num(m.monthlyDues) }; }).filter(r => r.missing.length);
    res.json({ periods, count: rows.length, totalOwed: rows.reduce((a, r) => a + r.owed, 0), data: rows.slice(0, 500) });
  }));

  // ------------------------------------------------------------------ remittances (union share -> Congress)
  app.post('/api/remittances/generate', auth, staffOnly, need('remittances', 'w'), wrap(async (req, res) => {
    const per = period(req.body.period); const u = req.user; const unionId = u.roleKey === 'AFA' ? u.unionId : (req.body.unionId || null);
    const def = num(await C.getSetting('perCapitaPercent'));
    const unions = await prisma.union.findMany({ where: { status: 'active', ...(unionId ? { id: unionId } : {}) } }); let made = 0, updated = 0;
    for (const un of unions) {
      const agg = await prisma.duesPayment.aggregate({ where: { unionId: un.id, period: per }, _sum: { amount: true }, _count: true });
      const totalDues = num(agg._sum.amount || 0); const count = agg._count; if (!count) continue;
      const pct = un.percentOverride !== null ? num(un.percentOverride) : def; const due = Math.round(totalDues * pct) / 100;
      const ex = await prisma.remittance.findUnique({ where: { unionId_period: { unionId: un.id, period: per } } });
      if (ex) { const paid = num(ex.amountPaid); await prisma.remittance.update({ where: { id: ex.id }, data: { membersCount: count, totalDues, percent: pct, amountDue: due, status: paid >= due && paid > 0 ? 'paid' : paid > 0 ? 'partial' : 'pending' } }); updated++; }
      else { await prisma.remittance.create({ data: { regNo: await C.nextNumber('REM'), unionId: un.id, period: per, membersCount: count, totalDues, percent: pct, amountDue: due, recordedById: u.id } }); made++; }
    }
    await audit(req, 'generate_remittances', 'remittances', null, { period: per, made, updated }); res.json({ created: made, updated });
  }));
  app.post('/api/remittances/:id/pay', auth, staffOnly, need('remittances', 'w'), roleIn('PRS', 'GSE', 'FNS'), wrap(async (req, res) => {
    const r = await prisma.remittance.findUnique({ where: { id: req.params.id } }); if (!r) throw fail(404, 'Not found.');
    const amt = num(req.body.amount); if (!Number.isFinite(amt) || amt <= 0) throw fail(400, 'Enter the amount received.');
    const remaining = num(r.amountDue) - num(r.amountPaid); if (amt > remaining + 0.001) throw fail(400, `Amount is more than what is owed (\u20a6${remaining.toFixed(2)}).`);
    const paid = num(r.amountPaid) + amt; const status = paid + 0.001 >= num(r.amountDue) ? 'paid' : 'partial';
    const un = await prisma.union.findUnique({ where: { id: r.unionId } });
    const out = await prisma.$transaction(async tx => {
      const regNo = await C.nextNumber('TXN', tx);
      await tx.transaction.create({ data: { regNo, txnType: 'income', category: 'Per-capita remittance', amount: amt, payee: un?.name, unionId: r.unionId, reference: String(req.body.reference || r.regNo).slice(0, 100), description: `Remittance ${r.regNo} for ${r.period}`, recordedById: req.user.id } });
      return tx.remittance.update({ where: { id: r.id }, data: { amountPaid: paid, status, paidOn: new Date(), reference: req.body.reference ? String(req.body.reference).slice(0, 100) : r.reference } });
    });
    await audit(req, 'remittance_payment', 'remittances', r.id, { amount: amt }); res.json({ data: out });
  }));
  app.get('/api/finance/summary', auth, staffOnly, need('transactions'), wrap(async (req, res) => {
    const g = await prisma.transaction.groupBy({ by: ['txnType', 'category'], _sum: { amount: true } });
    const inc = g.filter(x => x.txnType === 'income').reduce((a, x) => a + num(x._sum.amount), 0), exp = g.filter(x => x.txnType === 'expense').reduce((a, x) => a + num(x._sum.amount), 0);
    const rem = await prisma.remittance.groupBy({ by: ['status'], _sum: { amountDue: true, amountPaid: true }, _count: true });
    res.json({ income: inc, expense: exp, balance: inc - exp, byCategory: g.map(x => ({ type: x.txnType, category: x.category, total: num(x._sum.amount) })), remittances: rem.map(x => ({ status: x.status, count: x._count, due: num(x._sum.amountDue), paid: num(x._sum.amountPaid) })) });
  }));

  // ------------------------------------------------------------------ disputes: stage + notes
  async function loadDispute(req) {
    const d = await prisma.dispute.findFirst({ where: { AND: [{ id: req.params.id }, dscope(req.user), hideConfidential(req.user)] } }); if (!d) throw fail(404, 'Case not found.');
    if (d.confidential) { if (!canSeeConfidential(req.user, d)) throw fail(403, 'This is a confidential case.'); await audit(req, 'view_confidential', 'disputes', d.id); } return d;
  }
  app.get('/api/disputes/:id/notes', auth, staffOnly, need('disputes'), wrap(async (req, res) => {
    const d = await loadDispute(req); const notes = await prisma.disputeNote.findMany({ where: { disputeId: d.id }, orderBy: { createdAt: 'asc' } });
    const us = await prisma.user.findMany({ where: { id: { in: [...new Set(notes.map(n => n.authorId).filter(Boolean))] } }, select: { id: true, fullName: true } }); const m = Object.fromEntries(us.map(x => [x.id, x.fullName]));
    res.json({ data: notes.map(n => ({ ...n, author: m[n.authorId] || '\u2014' })) });
  }));
  app.post('/api/disputes/:id/notes', auth, staffOnly, need('disputes', 'w'), wrap(async (req, res) => {
    const d = await loadDispute(req); const t = String(req.body.note || '').trim(); if (t.length < 2) throw fail(400, 'Write the note.');
    const n = await prisma.disputeNote.create({ data: { disputeId: d.id, authorId: req.user.id, note: t.slice(0, 4000) } });
    if (d.assignedToId && d.assignedToId !== req.user.id) await notify(d.assignedToId, 'New note on a case', `${d.regNo}`);
    await audit(req, 'note', 'disputes', d.id); res.status(201).json({ data: n });
  }));
  app.post('/api/disputes/:id/stage', auth, staffOnly, need('disputes', 'w'), wrap(async (req, res) => {
    const d = await loadDispute(req); const stage = String(req.body.stage || ''); if (!ENTITIES.disputes.STAGES.includes(stage)) throw fail(400, 'Choose a valid stage.');
    if (['AFA', 'BRO'].includes(req.user.roleKey) && !['reported', 'investigation', 'withdrawn'].includes(stage)) throw fail(403, 'Your role can move a case only up to Investigation. Escalate it to the Congress team.');
    if (['resolved', 'withdrawn'].includes(d.stage)) throw fail(409, 'This case is already closed.');
    const closing = ['resolved', 'withdrawn'].includes(stage); if (stage === 'resolved' && !String(req.body.outcome || d.outcome || '').trim()) throw fail(400, 'Write the outcome before marking the case resolved.');
    const row = await prisma.dispute.update({ where: { id: d.id }, data: { stage, status: closing ? 'closed' : 'open', resolvedAt: closing ? new Date() : null, ...(req.body.outcome ? { outcome: String(req.body.outcome).slice(0, 4000) } : {}) } });
    await prisma.disputeNote.create({ data: { disputeId: d.id, authorId: req.user.id, note: `Stage changed: ${d.stage} \u2192 ${stage}${req.body.note ? '. ' + String(req.body.note).slice(0, 1000) : ''}` } });
    if (d.reportedById) await notify(d.reportedById, 'Your case has moved', `${d.regNo} is now at "${stage}".`);
    await audit(req, 'stage', 'disputes', d.id, { from: d.stage, to: stage }); res.json({ data: row });
  }));

  // ------------------------------------------------------------------ collective bargaining sessions
  app.get('/api/negotiations/:id/sessions', auth, staffOnly, need('negotiations'), wrap(async (req, res) => {
    const n = await prisma.negotiation.findFirst({ where: { AND: [{ id: req.params.id }, req.user.roleKey === 'AFA' ? { unionId: req.user.unionId || NIL } : {}] } }); if (!n) throw fail(404, 'Not found.');
    res.json({ data: await prisma.negotiationSession.findMany({ where: { negotiationId: n.id }, orderBy: { heldOn: 'desc' } }) });
  }));
  app.post('/api/negotiations/:id/sessions', auth, staffOnly, need('negotiations', 'w'), wrap(async (req, res) => {
    const n = await prisma.negotiation.findUnique({ where: { id: req.params.id } }); if (!n) throw fail(404, 'Not found.');
    const d = new Date(String(req.body.heldOn || '').slice(0, 10) + 'T00:00:00Z'); if (isNaN(d)) throw fail(400, 'Enter the session date.');
    const s = await prisma.negotiationSession.create({ data: { negotiationId: n.id, heldOn: d, venue: String(req.body.venue || '').slice(0, 200) || null, notes: String(req.body.notes || '').slice(0, 6000) || null, outcome: String(req.body.outcome || '').slice(0, 2000) || null } });
    if (n.status === 'demands') await prisma.negotiation.update({ where: { id: n.id }, data: { status: 'negotiating', startedAt: n.startedAt || d } });
    await audit(req, 'session', 'negotiations', n.id); res.status(201).json({ data: s });
  }));

  // ------------------------------------------------------------------ industrial actions: ballot -> dual approval -> start/end
  const act = wrap(async (req, res, next) => { const a = await prisma.industrialAction.findFirst({ where: { AND: [{ id: req.params.id }, req.user.roleKey === 'AFA' ? { unionId: req.user.unionId || NIL } : {}] } }); if (!a) throw fail(404, 'Not found.'); req.act = a; next(); });
  app.post('/api/actions/:id/ballot', auth, staffOnly, need('actions', 'w'), act, wrap(async (req, res) => {
    const a = req.act; if (!['proposed', 'balloted'].includes(a.status)) throw fail(409, 'The ballot can only be recorded before approval.');
    const y = parseInt(req.body.yes), n = parseInt(req.body.no), ab = parseInt(req.body.abstain || 0);
    if (![y, n, ab].every(v => Number.isInteger(v) && v >= 0)) throw fail(400, 'Enter the votes (whole numbers).');
    const row = await prisma.industrialAction.update({ where: { id: a.id }, data: { ballotYes: y, ballotNo: n, ballotAbstain: ab, status: 'balloted', presidentApprovedById: null, presidentApprovedAt: null, secretaryApprovedById: null, secretaryApprovedAt: null } });
    await audit(req, 'ballot', 'actions', a.id, { y, n, ab }); res.json({ data: row });
  }));
  app.post('/api/actions/:id/approve', auth, staffOnly, roleIn('PRS', 'GSE'), act, wrap(async (req, res) => {
    const a = req.act; if (a.status !== 'balloted') throw fail(409, a.status === 'proposed' ? 'Record the ballot result first.' : 'This action is not waiting for approval.');
    if (!(a.ballotYes > a.ballotNo)) throw fail(409, 'The ballot did not carry a majority of "yes" votes.');
    const d = req.user.roleKey === 'PRS' ? { presidentApprovedById: req.user.id, presidentApprovedAt: new Date() } : { secretaryApprovedById: req.user.id, secretaryApprovedAt: new Date() };
    let row = await prisma.industrialAction.update({ where: { id: a.id }, data: d });
    if (row.presidentApprovedAt && row.secretaryApprovedAt) { row = await prisma.industrialAction.update({ where: { id: a.id }, data: { status: 'approved' } }); await notifyRoles(['PRS', 'GSE', 'RCB', 'ORG'], 'Industrial action approved', `${a.regNo} has both approvals (President and General Secretary).`); }
    await audit(req, 'approve_action', 'actions', a.id, { by: req.user.roleKey }); res.json({ data: row });
  }));
  app.post('/api/actions/:id/start', auth, staffOnly, roleIn('PRS', 'GSE'), act, wrap(async (req, res) => {
    const a = req.act; if (a.status !== 'approved') throw fail(409, 'Both the President and the General Secretary must approve before it can start.');
    const row = await prisma.industrialAction.update({ where: { id: a.id }, data: { status: 'active', startDate: new Date() } }); await audit(req, 'start_action', 'actions', a.id); res.json({ data: row });
  }));
  app.post('/api/actions/:id/end', auth, staffOnly, roleIn('PRS', 'GSE'), act, wrap(async (req, res) => {
    const a = req.act; if (a.status !== 'active') throw fail(409, 'Only an active action can be ended.');
    const row = await prisma.industrialAction.update({ where: { id: a.id }, data: { status: 'ended', endDate: new Date(), ...(req.body.notes ? { complianceNotes: String(req.body.notes).slice(0, 4000) } : {}) } }); await audit(req, 'end_action', 'actions', a.id); res.json({ data: row });
  }));
  app.post('/api/actions/:id/reject', auth, staffOnly, roleIn('PRS', 'GSE'), act, wrap(async (req, res) => {
    const a = req.act; if (['active', 'ended', 'rejected'].includes(a.status)) throw fail(409, 'This action can no longer be rejected.');
    const row = await prisma.industrialAction.update({ where: { id: a.id }, data: { status: 'rejected' } }); await audit(req, 'reject_action', 'actions', a.id); res.json({ data: row });
  }));

  // ------------------------------------------------------------------ welfare decisions
  app.post('/api/welfare/:id/decide', auth, staffOnly, need('welfare', 'w'), wrap(async (req, res) => {
    const w = await prisma.welfare.findFirst({ where: { AND: [{ id: req.params.id }, req.user.roleKey === 'AFA' ? { unionId: req.user.unionId || NIL } : {}] } }); if (!w) throw fail(404, 'Not found.');
    const dec = req.body.decision; const r = req.user.roleKey; let data;
    if (dec === 'approve' || dec === 'reject') { if (!['PRS', 'GSE', 'EDW'].includes(r)) throw fail(403, 'Only the President, General Secretary or Education & Welfare Secretary can decide.'); if (w.status !== 'requested') throw fail(409, 'Already decided.'); data = { status: dec === 'approve' ? 'approved' : 'rejected', approvedById: req.user.id, decidedAt: new Date() }; }
    else if (dec === 'paid') {
      if (!['PRS', 'GSE', 'FNS'].includes(r)) throw fail(403, 'Only finance can record the payment.'); if (w.status !== 'approved') throw fail(409, 'Approve the request first.'); if (!(num(w.amount) > 0)) throw fail(400, 'Set the amount before paying.');
      const out = await prisma.$transaction(async tx => { await tx.transaction.create({ data: { regNo: await C.nextNumber('TXN', tx), txnType: 'expense', category: 'Welfare support', amount: w.amount, payee: null, unionId: w.unionId, description: `Welfare ${w.regNo}`, recordedById: req.user.id } }); return tx.welfare.update({ where: { id: w.id }, data: { status: 'paid', paidById: req.user.id } }); });
      await audit(req, 'welfare_paid', 'welfare', w.id); return res.json({ data: out });
    } else throw fail(400, 'Decision must be approve, reject or paid.');
    const row = await prisma.welfare.update({ where: { id: w.id }, data }); await audit(req, 'welfare_' + dec, 'welfare', w.id);
    const m = await prisma.user.findUnique({ where: { memberId: w.memberId } }); if (m) await notify(m.id, 'Welfare request ' + row.status, w.regNo);
    res.json({ data: row });
  }));

  // ------------------------------------------------------------------ notifications
  app.get('/api/notifications', auth, wrap(async (req, res) => {
    const [rows, unread] = await Promise.all([prisma.notification.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 50 }), prisma.notification.count({ where: { userId: req.user.id, read: false } })]); res.json({ data: rows, unread });
  }));
  app.post('/api/notifications/read', auth, wrap(async (req, res) => { await prisma.notification.updateMany({ where: { userId: req.user.id, ...(req.body.id ? { id: String(req.body.id) } : {}) }, data: { read: true } }); res.json({ ok: true }); }));

  // ------------------------------------------------------------------ chat (direct + group)
  async function allowedPeer(me, other) {
    if (me.id === other.id) return false; if (other.status !== 'active') return false;
    const a = me.roleKey === 'MEM', b = other.roleKey === 'MEM'; if (a && b) return false; if (!a && !b) return true;
    const mem = a ? me : other, st = a ? other : me; const m = await prisma.user.findUnique({ where: { id: mem.id } });
    if (['PRS', 'GSE', 'MBR', 'EDW', 'LGL'].includes(st.roleKey)) return true;
    if (st.roleKey === 'AFA') return st.unionId === m.unionId; if (st.roleKey === 'BRO') return st.branchId === m.branchId; return false;
  }
  app.get('/api/chat/contacts', auth, wrap(async (req, res) => {
    const q = String(req.query.q || '').trim(); const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    let where;
    if (me.roleKey === 'MEM') where = { status: 'active', OR: [{ roleKey: { in: ['PRS', 'GSE', 'MBR', 'EDW', 'LGL'] } }, { roleKey: 'AFA', unionId: me.unionId || NIL }, { roleKey: 'BRO', branchId: me.branchId || NIL }] };
    else where = { status: 'active', id: { not: me.id } };
    const rows = await prisma.user.findMany({ where: { AND: [where, q ? { fullName: { contains: q, mode: 'insensitive' } } : {}] }, orderBy: { fullName: 'asc' }, take: 40, select: { id: true, fullName: true, roleKey: true, displayId: true } });
    res.json({ data: rows.filter(r => r.id !== me.id).map(r => ({ ...r, role: ROLES[r.roleKey]?.name })) });
  }));
  app.get('/api/chat/inbox', auth, wrap(async (req, res) => {
    const id = req.user.id; const msgs = await prisma.chatMessage.findMany({ where: { OR: [{ fromId: id }, { toId: id }] }, orderBy: { createdAt: 'desc' }, take: 400 });
    const seen = new Map(); for (const m of msgs) { const peer = m.fromId === id ? m.toId : m.fromId; if (!seen.has(peer)) seen.set(peer, { peerId: peer, last: m.body.slice(0, 80), at: m.createdAt, unread: 0 }); if (m.toId === id && !m.readAt) seen.get(peer).unread++; }
    const users = await prisma.user.findMany({ where: { id: { in: [...seen.keys()] } }, select: { id: true, fullName: true } }); const nm = Object.fromEntries(users.map(u => [u.id, u.fullName]));
    res.json({ data: [...seen.values()].map(x => ({ ...x, name: nm[x.peerId] || '\u2014' })) });
  }));
  app.get('/api/chat/with/:uid', auth, wrap(async (req, res) => {
    const me = req.user.id, o = req.params.uid; const rows = await prisma.chatMessage.findMany({ where: { OR: [{ fromId: me, toId: o }, { fromId: o, toId: me }] }, orderBy: { createdAt: 'asc' }, take: 300 });
    await prisma.chatMessage.updateMany({ where: { fromId: o, toId: me, readAt: null }, data: { readAt: new Date() } }); res.json({ data: rows });
  }));
  app.post('/api/chat/send', auth, wrap(async (req, res) => {
    const body = String(req.body.body || '').trim(); if (!body) throw fail(400, 'Write a message.'); if (body.length > 2000) throw fail(400, 'Message is too long.');
    const other = await prisma.user.findUnique({ where: { id: String(req.body.toId || '') } }); const me = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!other || !(await allowedPeer(me, other))) throw fail(403, 'You cannot send a message to this person.');
    const m = await prisma.chatMessage.create({ data: { fromId: me.id, toId: other.id, body } }); await notify(other.id, `Message from ${me.fullName}`, body.slice(0, 100)); res.status(201).json({ data: m });
  }));
  app.post('/api/chat/groups', auth, staffOnly, wrap(async (req, res) => {
    const name = String(req.body.name || '').trim(); if (name.length < 3) throw fail(400, 'Group name is required.');
    const ids = [...new Set([...(Array.isArray(req.body.memberIds) ? req.body.memberIds : []), req.user.id])]; const users = await prisma.user.findMany({ where: { id: { in: ids }, status: 'active', roleKey: { not: 'MEM' } }, select: { id: true } });
    const g = await prisma.chatGroup.create({ data: { name: name.slice(0, 100), createdById: req.user.id, members: { create: users.map(u => ({ userId: u.id })) } } }); res.status(201).json({ data: g });
  }));
  app.get('/api/chat/groups', auth, staffOnly, wrap(async (req, res) => { res.json({ data: await prisma.chatGroup.findMany({ where: { members: { some: { userId: req.user.id } } }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { members: true } } } }) }); }));
  const inGroup = async (req) => { const g = await prisma.chatGroupMember.findUnique({ where: { groupId_userId: { groupId: req.params.id, userId: req.user.id } } }); if (!g) throw fail(404, 'Group not found.'); };
  app.get('/api/chat/groups/:id/messages', auth, staffOnly, wrap(async (req, res) => { await inGroup(req); const rows = await prisma.chatGroupMessage.findMany({ where: { groupId: req.params.id }, orderBy: { createdAt: 'asc' }, take: 300 }); const us = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map(r => r.fromId))] } }, select: { id: true, fullName: true } }); const nm = Object.fromEntries(us.map(u => [u.id, u.fullName])); res.json({ data: rows.map(r => ({ ...r, from: nm[r.fromId] })) }); }));
  app.post('/api/chat/groups/:id/messages', auth, staffOnly, wrap(async (req, res) => { await inGroup(req); const body = String(req.body.body || '').trim(); if (!body) throw fail(400, 'Write a message.'); if (body.length > 2000) throw fail(400, 'Message is too long.'); const m = await prisma.chatGroupMessage.create({ data: { groupId: req.params.id, fromId: req.user.id, body } }); res.status(201).json({ data: m }); }));
  app.post('/api/chat/groups/:id/members', auth, staffOnly, wrap(async (req, res) => { const g = await prisma.chatGroup.findUnique({ where: { id: req.params.id } }); if (!g || g.createdById !== req.user.id) throw fail(403, 'Only the group creator can add people.'); const u = await prisma.user.findFirst({ where: { id: String(req.body.userId || ''), roleKey: { not: 'MEM' }, status: 'active' } }); if (!u) throw fail(400, 'Staff member not found.'); await prisma.chatGroupMember.upsert({ where: { groupId_userId: { groupId: g.id, userId: u.id } }, update: {}, create: { groupId: g.id, userId: u.id } }); res.json({ ok: true }); }));
};
