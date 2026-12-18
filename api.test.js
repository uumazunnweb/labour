const B = 'http://localhost:3111'; let pass = 0, failn = 0;
const ok = (c, m) => { if (c) pass++; else { failn++; console.log('FAIL:', m); } };
async function call(method, path, body, token, raw) { const r = await fetch(B + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined }); if (raw) return r; let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; }
const login = async (id, pw) => { const r = await call('POST', '/api/auth/login', { identifier: id, password: pw }); return r; };
(async () => {
  let r = await login('president@test.org', 'TestPresident123'); ok(r.s === 200 && r.j.token, 'president login'); const P = r.j.token;
  r = await login('PRS-0001', 'wrong'); ok(r.s === 401, 'wrong pw 401');
  r = await call('GET', '/api/auth/me', null, P); ok(r.j.access.edc === 'w' && r.j.access.modules === 'w', 'president access');
  // unions
  r = await call('POST', '/api/unions', { name: 'Nigeria Union of Teachers', shortName: 'NUT', sector: 'Education' }, P); ok(r.s === 201 && /^KLC\/UNI\/\d{4}\/000001$/.test(r.j.data.regNo), 'union create + number ' + JSON.stringify(r.j)); const U1 = r.j.data.id;
  r = await call('POST', '/api/unions', { name: 'NUT', sector: 'Bogus' }, P); ok(r.s === 400, 'bad select rejected');
  r = await call('POST', '/api/unions', { name: 'Nigeria Union of Teachers' }, P); ok(r.s === 409, 'dup union 409');
  r = await call('POST', '/api/unions', { name: 'NURTW', shortName: 'NURTW', sector: 'Transport', percentOverride: 5 }, P); const U2 = r.j.data.id;
  // branches
  r = await call('POST', '/api/branches', { name: 'Birnin Kebbi Branch', unionId: U1, lga: 'Birnin Kebbi' }, P); ok(r.s === 201, 'branch'); const BR1 = r.j.data.id;
  r = await call('POST', '/api/branches', { name: 'Argungu Branch', unionId: U1 }, P); const BR1b = r.j.data.id;
  r = await call('POST', '/api/branches', { name: 'Garage', unionId: U2 }, P); const BR2 = r.j.data.id;
  // staff
  r = await call('POST', '/api/staff', { fullName: 'Aliyu Fin', roleKey: 'FNS' }, P); ok(r.s === 201 && r.j.initialPassword, 'create FNS'); const fnsId = r.j.data.id, fnsLogin = r.j.data.displayId, fnsPw = r.j.initialPassword;
  r = await login(fnsLogin, fnsPw); ok(r.j.mustChangePw === true, 'must change flag'); let F = r.j.token;
  r = await call('GET', '/api/unions', null, F); ok(r.s === 403 && r.j.code === 'MUST_CHANGE_PASSWORD', 'blocked until change pw');
  r = await call('POST', '/api/auth/change-password', { current: fnsPw, password: 'short' }, F); ok(r.s === 400, 'weak pw rejected');
  r = await call('POST', '/api/auth/change-password', { current: fnsPw, password: 'NewFinance2026x' }, F); ok(r.s === 200, 'change pw');
  r = await call('GET', '/api/unions', null, F); ok(r.s === 200, 'after change ok');
  r = await call('POST', '/api/staff', { fullName: 'Hajiya Sec', roleKey: 'GSE', phone: '08031234567' }, P); const GSEid = r.j.data.id; const gsePw = r.j.initialPassword, gseLogin = r.j.data.displayId;
  r = await call('POST', '/api/staff', { fullName: 'Hajiya Sec2', roleKey: 'GSE' }, F); ok(r.s === 403, 'FNS cannot create staff');
  r = await call('POST', '/api/staff', { fullName: 'Union Admin', roleKey: 'AFA', unionId: U1 }, P); const afa = r.j; 
  r = await call('POST', '/api/staff', { fullName: 'Union Admin2', roleKey: 'AFA' }, P); ok(r.s === 400, 'AFA needs union');
  r = await call('POST', '/api/staff', { fullName: 'Branch Off', roleKey: 'BRO', branchId: BR1 }, P); const bro = r.j; ok(bro.data.unionId === U1, 'BRO union derived');
  r = await call('POST', '/api/staff', { fullName: 'Legal Man', roleKey: 'LGL' }, P); const lgl = r.j;
  r = await call('POST', '/api/staff', { fullName: 'Research', roleKey: 'RCB' }, P); const rcb = r.j;
  r = await call('POST', '/api/staff', { fullName: 'Other Staff', roleKey: 'STF' }, P); const stf = r.j;
  const loginFresh = async (u, pw2) => { let x = await login(u.data.displayId, u.initialPassword); await call('POST', '/api/auth/change-password', { current: u.initialPassword, password: pw2 }, x.j.token); x = await login(u.data.displayId, pw2); return x.j.token; };
  const G = await (async () => { let x = await login(gseLogin, gsePw); await call('POST', '/api/auth/change-password', { current: gsePw, password: 'GenSec2026pass' }, x.j.token); return (await login(gseLogin, 'GenSec2026pass')).j.token; })();
  const AF = await loginFresh(afa, 'UnionAdmin2026x'), BO = await loginFresh(bro, 'BranchOff2026x'), L = await loginFresh(lgl, 'LegalMan2026xx'), RC = await loginFresh(rcb, 'Research2026xx'), ST = await loginFresh(stf, 'OtherStaff2026x');
  // STF grants
  r = await call('GET', '/api/unions', null, ST); ok(r.s === 403, 'STF no grant -> 403');
  r = await call('PUT', `/api/staff/${stf.data.id}/grants`, { grants: [{ module: 'unions', level: 'read' }] }, P); ok(r.s === 200, 'set grants');
  r = await call('GET', '/api/unions', null, ST); ok(r.s === 200, 'STF granted read');
  r = await call('POST', '/api/unions', { name: 'X Union' }, ST); ok(r.s === 403, 'STF read only cannot write');
  r = await call('PUT', `/api/staff/${stf.data.id}/grants`, { grants: [{ module: 'edc', level: 'read' }] }, P); ok(r.s === 400, 'cannot grant edc');
  // scope on unions/branches
  r = await call('GET', '/api/unions', null, AF); ok(r.j.data.length === 1 && r.j.data[0].id === U1, 'AFA sees only own union');
  r = await call('GET', '/api/branches', null, BO); ok(r.j.data.length === 1 && r.j.data[0].id === BR1, 'BRO sees own branch');
  r = await call('GET', '/api/branches/' + BR2, null, AF); ok(r.s === 404, 'AFA cannot open other union branch');
  // employers
  r = await call('POST', '/api/employers', { name: 'Kebbi State Ministry of Education', ownership: 'Public' }, P); ok(r.s === 201, 'employer'); const E1 = r.j.data.id;
  // members
  const mk = async (tok, b) => call('POST', '/api/members', b, tok);
  r = await mk(AF, { fullName: 'Musa Bello', unionId: U2, monthlyDues: 1000, checkoff: true }); ok(r.s === 201 && r.j.data.unionId === U1, 'AFA member forced to own union ' + JSON.stringify(r.j)); const M1 = r.j.data;
  r = await mk(AF, { fullName: 'Amina Garba', gender: 'Female', unionId: U1, branchId: BR1, employerId: E1, monthlyDues: 2000, checkoff: true, nin: '12345678901' }); ok(r.s === 201, 'member 2'); const M2 = r.j.data;
  r = await mk(AF, { fullName: 'Bad Nin', unionId: U1, nin: '123' }); ok(r.s === 400, 'bad nin');
  r = await mk(AF, { fullName: 'Wrong Branch', unionId: U1, branchId: BR2 }); ok(r.s === 400, 'branch not in union');
  r = await mk(P, { fullName: 'Sani Lawal', unionId: U2, branchId: BR2, monthlyDues: 3000, checkoff: true }); const M3 = r.j.data; ok(/MEM\/\d{4}\/\d{6}$/.test(M3.regNo), 'member regNo');
  r = await mk(P, { fullName: 'No Contact', unionId: U1 }); ok(r.s === 201 && r.j.data.phone === null && r.j.data.email === null, 'phone/email optional');
  r = await call('GET', '/api/members', null, BO); ok(r.j.data.every(m => m.branchId === BR1), 'BRO members scope'); 
  r = await call('GET', '/api/members', null, F); ok(r.j.data.every(m => m.nin === null), 'FNS cannot see NIN');
  r = await call('GET', '/api/members?q=amina', null, P); ok(r.j.data.length === 1 && r.j.data[0]._labels.unionId, 'search + labels');
  r = await call('PATCH', '/api/members/' + M3.id, { status: 'suspended' }, AF); ok(r.s === 404, 'AFA cannot edit other union member');
  // member account + portal
  r = await call('POST', `/api/members/${M2.id}/account`, null, AF); ok(r.s === 201 && r.j.loginId === M2.regNo, 'member account'); const mp = r.j.initialPassword;
  r = await login(M2.regNo, mp); ok(r.j.mustChangePw, 'member forced change'); let MT = r.j.token;
  await call('POST', '/api/auth/change-password', { current: mp, password: 'MemberPass2026' }, MT); MT = (await login(M2.regNo, 'MemberPass2026')).j.token;
  r = await call('GET', '/api/members', null, MT); ok(r.s === 403, 'member cannot use staff api');
  r = await call('GET', '/api/portal/me', null, MT); ok(r.s === 200 && r.j.card.qr.startsWith('data:image/png') && !('nin' in r.j.member), 'portal me + qr');
  r = await call('GET', '/api/public/verify/' + encodeURIComponent(M2.regNo)); ok(r.j.valid === true && r.j.name === 'Amina Garba', 'public verify');
  // photo upload
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  let fd = new FormData(); fd.append('file', new Blob([png], { type: 'image/png' }), 'p.png');
  let pr = await fetch(B + `/api/members/${M2.id}/photo`, { method: 'POST', headers: { Authorization: 'Bearer ' + AF }, body: fd }); let pj = await pr.json(); ok(pr.status === 200 && pj.photoId, 'photo upload ' + JSON.stringify(pj));
  let fr = await fetch(B + '/api/files/' + pj.photoId, { headers: { Authorization: 'Bearer ' + MT } }); ok(fr.status === 200 && fr.headers.get('content-type') === 'image/png', 'member sees own photo');
  fr = await fetch(B + '/api/files/' + pj.photoId, { headers: { Authorization: 'Bearer ' + BO } }); ok(fr.status === 200, 'branch officer sees in-scope photo');
  fd = new FormData(); fd.append('file', new Blob(['x'], { type: 'text/html' }), 'p.html'); pr = await fetch(B + `/api/members/${M2.id}/photo`, { method: 'POST', headers: { Authorization: 'Bearer ' + AF }, body: fd }); ok(pr.status === 400, 'non-image rejected');
  r = await call('GET', `/api/members/${M2.id}/card`, null, AF); ok(r.s === 200 && r.j.data.fullName === 'Amina Garba', 'staff card');
  // dues
  const per = new Date().toISOString().slice(0, 7);
  r = await call('POST', '/api/dues', { memberId: M2.id, period: per, amount: 2000, method: 'Cash' }, F); ok(r.s === 201 && /DUE/.test(r.j.data.regNo), 'record dues');
  r = await call('POST', '/api/dues', { memberId: M2.id, period: per, amount: 2000 }, F); ok(r.s === 409, 'duplicate dues blocked');
  r = await call('POST', '/api/dues', { memberId: M2.id, period: '2026-13', amount: 1 }, F); ok(r.s === 400, 'bad period');
  r = await call('PATCH', '/api/dues/' + r.j?.data?.id, { amount: 5 }, F); ok(r.s >= 400, 'dues not editable');
  r = await call('POST', '/api/dues/checkoff', { period: per }, F); ok(r.s === 200 && r.j.created === 2 && r.j.total === 4000, 'checkoff generated ' + JSON.stringify(r.j));
  r = await call('POST', '/api/dues/checkoff', { period: per }, F); ok(r.j.created === 0, 'checkoff idempotent');
  r = await call('POST', '/api/dues/checkoff', { period: '2026-01' }, AF); ok(r.j.created === 2 || r.j.created === 1 || r.j.created >= 1, 'AFA checkoff own union');
  r = await call('GET', '/api/dues/arrears?months=3', null, AF); ok(r.s === 200 && r.j.data.every(x => x.regNo), 'arrears');
  r = await call('GET', '/api/dues', null, BO); ok(r.s === 200, 'BRO dues list');
  // remittances
  r = await call('POST', '/api/remittances/generate', { period: per }, F); ok(r.s === 200 && r.j.created === 2, 'remittances generated ' + JSON.stringify(r.j));
  r = await call('GET', '/api/remittances?period=' + per, null, F); const rem1 = r.j.data.find(x => x.unionId === U1), rem2 = r.j.data.find(x => x.unionId === U2);
  ok(num(rem1.amountDue) === 300 && num(rem1.percent) === 10, 'NUT 10% of 3000 = 300 got ' + rem1.amountDue); ok(num(rem2.amountDue) === 150, 'NURTW override 5% of 3000 = 150 got ' + rem2.amountDue);
  r = await call('POST', `/api/remittances/${rem1.id}/pay`, { amount: 100, reference: 'TR1' }, AF); ok(r.s === 403, 'AFA cannot confirm payment');
  r = await call('POST', `/api/remittances/${rem1.id}/pay`, { amount: 100, reference: 'TR1' }, F); ok(r.s === 200 && r.j.data.status === 'partial', 'partial payment');
  r = await call('POST', `/api/remittances/${rem1.id}/pay`, { amount: 500 }, F); ok(r.s === 400, 'overpay blocked');
  r = await call('POST', `/api/remittances/${rem1.id}/pay`, { amount: 200 }, F); ok(r.j.data.status === 'paid', 'full paid');
  r = await call('GET', '/api/finance/summary', null, F); ok(r.j.income === 300 && r.j.balance === 300, 'ledger income from remittance ' + JSON.stringify(r.j));
  r = await call('POST', '/api/transactions', { txnType: 'expense', category: 'Administration', amount: 50, payee: 'Stationery' }, F); ok(r.s === 201, 'expense'); 
  r = await call('POST', '/api/transactions', { txnType: 'expense', category: 'Administration', amount: 50 }, RC); ok(r.s === 403, 'RCB cannot write ledger');
  r = await call('GET', '/api/remittances', null, AF); ok(r.j.data.every(x => x.unionId === U1), 'AFA remittance scope');
  // disputes
  r = await call('POST', '/api/disputes', { kind: 'individual', category: 'Unpaid salary / allowances', title: 'Five months salary', memberId: M2.id }, BO); ok(r.s === 201 && r.j.data.unionId === U1 && r.j.data.branchId === BR1, 'BRO dispute'); const D1 = r.j.data;
  r = await call('POST', '/api/disputes', { kind: 'individual', category: 'Victimisation / anti-union action', title: 'Sacked for organising', description: 'secret', memberId: M2.id }, AF); ok(r.s === 201 && r.j.data.confidential === true, 'victimisation auto confidential'); const D2 = r.j.data;
  r = await call('GET', '/api/disputes', null, RC); ok(r.j.data.length === 1 && !r.j.data.find(d => d.id === D2.id), 'RCB cannot see confidential in list');
  r = await call('GET', '/api/disputes/' + D2.id, null, RC); ok(r.s === 404, 'RCB direct get -> 404');
  r = await call('GET', '/api/disputes/' + D2.id, null, G); ok(r.s === 200 && r.j.data.description === 'secret', 'GSE sees confidential');
  r = await call('GET', '/api/disputes/' + D2.id, null, L); ok(r.s === 200, 'LGL sees confidential');
  r = await call('GET', '/api/disputes/' + D2.id + '/notes', null, RC); ok(r.s === 404, 'RCB cannot read notes');
  r = await call('GET', '/api/audit?action=view_confidential', null, P); ok(r.j.data.length >= 2, 'confidential views audited');
  r = await call('GET', '/api/disputes', null, BO); ok(r.j.data.length === 1, 'BRO sees own branch non-confidential only (reporter was AFA)');
  r = await call('POST', `/api/disputes/${D1.id}/notes`, { note: 'Met employer' }, RC); ok(r.s === 201, 'note'); 
  r = await call('POST', `/api/disputes/${D1.id}/stage`, { stage: 'negotiation' }, BO); ok(r.s === 403, 'BRO cannot escalate beyond investigation');
  r = await call('POST', `/api/disputes/${D1.id}/stage`, { stage: 'negotiation' }, RC); ok(r.s === 200, 'RCB stage');
  r = await call('POST', `/api/disputes/${D1.id}/stage`, { stage: 'resolved' }, RC); ok(r.s === 400, 'resolve needs outcome');
  r = await call('POST', `/api/disputes/${D1.id}/stage`, { stage: 'resolved', outcome: 'Paid in full' }, RC); ok(r.s === 200 && r.j.data.status === 'closed' && r.j.data.resolvedAt, 'resolved closes');
  r = await call('PATCH', '/api/disputes/' + D1.id, { stage: 'reported' }, RC); ok(r.s === 400 || r.s === 200 && r.j.data.stage === 'resolved', 'stage not patchable');
  r = await call('PATCH', '/api/disputes/' + D2.id, { title: 'hack' }, RC); ok(r.s === 404, 'RCB cannot edit confidential');
  r = await call('GET', '/api/documents', null, RC); ok(r.s === 200, 'docs list');
  // portal grievance
  r = await call('POST', '/api/portal/grievance', { title: 'Wrongly demoted', description: 'I was demoted without notice', category: 'Promotion / appointment' }, MT); ok(r.s === 201, 'member grievance'); 
  r = await call('POST', '/api/portal/grievance', { title: 'Retaliation here', description: 'They threatened me', category: 'Victimisation / anti-union action' }, MT); const confNo = r.j.data.regNo;
  r = await call('GET', '/api/portal/grievances', null, MT); ok(r.j.data.length === 2, 'member sees own grievances');
  r = await call('GET', '/api/disputes', null, RC); ok(!r.j.data.find(d => d.regNo === confNo), 'confidential member complaint hidden from RCB'); 
  r = await call('GET', '/api/disputes', null, L); ok(!!r.j.data.find(d => d.regNo === confNo), 'LGL sees it');
  // negotiations & sessions
  r = await call('POST', '/api/negotiations', { title: 'Minimum wage CBA', unionId: U1, demands: 'N80k' }, RC); ok(r.s === 201, 'negotiation'); const N1 = r.j.data;
  r = await call('POST', `/api/negotiations/${N1.id}/sessions`, { heldOn: '2026-12-01', notes: 'first round' }, RC); ok(r.s === 201, 'session');
  r = await call('GET', '/api/negotiations/' + N1.id, null, RC); ok(r.j.data.status === 'negotiating', 'status auto-advanced');
  // industrial action workflow
  r = await call('POST', '/api/actions', { title: 'Warning strike', actionType: 'Warning strike', unionId: U1 }, RC); ok(r.s === 201 && r.j.data.status === 'proposed', 'action proposed'); const AC = r.j.data;
  r = await call('POST', `/api/actions/${AC.id}/approve`, null, P); ok(r.s === 409, 'cannot approve before ballot');
  r = await call('POST', `/api/actions/${AC.id}/ballot`, { yes: 10, no: 20 }, RC); ok(r.s === 200, 'ballot');
  r = await call('POST', `/api/actions/${AC.id}/approve`, null, P); ok(r.s === 409, 'ballot lost -> no approval');
  r = await call('POST', `/api/actions/${AC.id}/ballot`, { yes: 90, no: 10, abstain: 2 }, RC); 
  r = await call('POST', `/api/actions/${AC.id}/approve`, null, RC); ok(r.s === 403, 'RCB cannot approve');
  r = await call('POST', `/api/actions/${AC.id}/approve`, null, P); ok(r.s === 200 && r.j.data.status === 'balloted', 'president approves, still waiting');
  r = await call('POST', `/api/actions/${AC.id}/start`, null, P); ok(r.s === 409, 'cannot start with one approval');
  r = await call('POST', `/api/actions/${AC.id}/approve`, null, G); ok(r.j.data.status === 'approved', 'both approved');
  r = await call('POST', `/api/actions/${AC.id}/start`, null, G); ok(r.j.data.status === 'active', 'started');
  r = await call('PATCH', `/api/actions/${AC.id}`, { title: 'x' }, RC); ok(r.s === 409, 'active not editable');
  r = await call('POST', `/api/actions/${AC.id}/end`, { notes: 'complied' }, P); ok(r.j.data.status === 'ended', 'ended');
  // welfare
  r = await call('POST', '/api/portal/welfare', { kind: 'Legal aid', amount: 20000, description: 'court' }, MT); ok(r.s === 201, 'member welfare'); const W = r.j.data;
  r = await call('POST', `/api/welfare/${W.id}/decide`, { decision: 'approve' }, F); ok(r.s === 403, 'FNS cannot approve');
  r = await call('POST', `/api/welfare/${W.id}/decide`, { decision: 'paid' }, F); ok(r.s === 409, 'cannot pay before approval');
  r = await call('POST', `/api/welfare/${W.id}/decide`, { decision: 'approve' }, G); ok(r.j.data.status === 'approved', 'GSE approves');
  r = await call('POST', `/api/welfare/${W.id}/decide`, { decision: 'paid' }, F); ok(r.j.data.status === 'paid', 'paid');
  r = await call('GET', '/api/finance/summary', null, F); ok(r.j.expense === 20050, 'welfare expense in ledger ' + r.j.expense);
  // meetings / activities / circulars / documents
  r = await call('POST', '/api/meetings', { meetingType: 'NEC (National Executive Council)', title: 'NEC Q1', heldOn: '2027-01-10T10:00', attendance: 'A\nB\n', resolutions: ['R1'] }, G); ok(r.s === 201 && r.j.data.attendance.length === 2, 'meeting lines');
  r = await call('POST', '/api/activities', { kind: 'Training', title: 'Labour law', heldOn: '2027-01-12T10:00', attendees: 40 }, P); ok(r.s === 201, 'activity');
  r = await call('POST', '/api/circulars', { title: 'Strike notice', body: 'Be ready', audience: 'members' }, G); ok(r.s === 201, 'circular');
  r = await call('GET', '/api/portal/circulars', null, MT); ok(r.j.data.length === 1, 'member sees circular');
  r = await call('POST', '/api/documents', { title: 'Legal opinion', category: 'Letter', confidential: true }, L); ok(r.s === 201, 'doc'); const DOC = r.j.data;
  fd = new FormData(); fd.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'o.pdf'); pr = await fetch(B + `/api/documents/${DOC.id}/file`, { method: 'POST', headers: { Authorization: 'Bearer ' + L }, body: fd }); pj = await pr.json(); ok(pr.status === 200, 'doc upload');
  r = await call('GET', '/api/documents', null, RC); ok(r.j.data.length === 0, 'confidential doc hidden');
  fr = await fetch(B + '/api/files/' + pj.fileId, { headers: { Authorization: 'Bearer ' + RC } }); ok(fr.status === 404, 'confidential file blocked');
  fr = await fetch(B + '/api/files/' + pj.fileId, { headers: { Authorization: 'Bearer ' + G } }); ok(fr.status === 200, 'GSE can open confidential file');
  // chat & notifications
  r = await call('GET', '/api/chat/contacts', null, MT); ok(r.j.data.some(x => x.id === afa.data.id) && !r.j.data.some(x => x.id === fnsId), 'member contacts limited');
  r = await call('POST', '/api/chat/send', { toId: fnsId, body: 'hi' }, MT); ok(r.s === 403, 'member cannot message FNS');
  r = await call('POST', '/api/chat/send', { toId: afa.data.id, body: 'Hello admin' }, MT); ok(r.s === 201, 'member->AFA');
  r = await call('GET', '/api/chat/inbox', null, AF); ok(r.j.data[0].unread === 1, 'inbox unread');
  r = await call('GET', '/api/chat/with/' + (await call('GET', '/api/auth/me', null, MT)).j.user.id, null, AF); ok(r.j.data.length === 1, 'thread'); 
  r = await call('POST', '/api/chat/groups', { name: 'Negotiating team', memberIds: [rcb.data.id, GSEid] }, P); ok(r.s === 201, 'group'); const GR = r.j.data.id;
  r = await call('POST', `/api/chat/groups/${GR}/messages`, { body: 'team' }, RC); ok(r.s === 201, 'group msg');
  r = await call('POST', `/api/chat/groups/${GR}/messages`, { body: 'x' }, F); ok(r.s === 404, 'non-member blocked');
  r = await call('GET', '/api/notifications', null, G); ok(r.j.data.length > 0 && r.j.unread > 0, 'notifications');
  r = await call('POST', '/api/notifications/read', {}, G); r = await call('GET', '/api/notifications', null, G); ok(r.j.unread === 0, 'mark read');
  // dashboard / reports / meta
  r = await call('GET', '/api/dashboard', null, P); ok(r.s === 200 && r.j.membersByStatus.active >= 4 && r.j.finance, 'dashboard');
  r = await call('GET', '/api/dashboard', null, AF); ok(r.s === 200 && r.j.unions === 1, 'dashboard scoped');
  r = await call('GET', '/api/reports', null, F); ok(r.j.data.length >= 3, 'reports list');
  r = await call('GET', '/api/reports/members-by-union', null, AF); ok(r.j.rows.length === 1, 'report scoped');
  let cr = await call('GET', '/api/reports/dues-by-month?format=csv', null, F, true); ok(cr.status === 200 && /text\/csv/.test(cr.headers.get('content-type')), 'csv');
  r = await call('GET', '/api/reports/income-expense', null, AF); ok(r.s === 403, 'AFA no finance report');
  r = await call('GET', '/api/meta', null, P); ok(r.j.entities.members.fields.length > 10 && r.j.roles.PRS, 'meta');
  // settings, branding, module switches
  r = await call('GET', '/api/public/branding'); ok(r.j.orgCode === 'KLC', 'branding');
  r = await call('PUT', '/api/settings', { primaryColor: 'red' }, P); ok(r.s === 400, 'bad colour');
  r = await call('PUT', '/api/settings', { orgName: 'Kebbi Labour Congress', perCapitaPercent: 12 }, P); ok(r.s === 200, 'settings');
  r = await call('PUT', '/api/settings', { orgName: 'Hack Name' }, F); ok(r.s === 403, 'FNS cannot change settings');
  r = await call('PUT', '/api/modules/welfare', { enabled: false }, G); ok(r.s === 403, 'only president switches modules');
  r = await call('PUT', '/api/modules/welfare', { enabled: false }, P); ok(r.s === 200, 'switch off'); C = await call('GET', '/api/welfare', null, G); ok(C.s === 403, 'module off blocks');
  await call('PUT', '/api/modules/welfare', { enabled: true }, P);
  // staff protection
  r = await call('PATCH', `/api/staff/${GSEid}`, { status: 'suspended' }, F); ok(r.s === 403, 'FNS cannot suspend');
  r = await call('PATCH', `/api/staff/${fnsId}`, { status: 'suspended' }, P); ok(r.s === 200, 'suspend'); r = await call('GET', '/api/unions', null, F); ok(r.s === 401, 'suspended token dead');
  r = await call('POST', `/api/staff/${fnsId}/reset-password`, null, P); ok(r.s === 200 && r.j.initialPassword, 'reset pw');
  // backup / EDC / api keys
  r = await call('GET', '/api/backup/export', null, P, true); const bk = await r.json(); ok(r.status === 200 && bk.members.length >= 4 && !JSON.stringify(bk).includes('passwordHash') && bk.disputes.every(d => !d.confidential), 'backup excludes confidential/hashes');
  r = await call('GET', '/api/backup/export', null, G); ok(r.s === 403, 'GSE no backup');
  r = await call('POST', '/api/edc/export', { password: 'nope' }, P); ok(r.s === 403, 'EDC wrong pw');
  r = await call('POST', '/api/edc/export', { password: 'TestPresident123' }, P, true); const ed = await r.json(); ok(r.status === 200 && ed.includesConfidential && ed.disputes.some(d => d.confidential), 'EDC full');
  r = await call('POST', '/api/edc/export', { password: 'x' }, G); ok(r.s === 403, 'GSE no EDC');
  r = await call('POST', '/api/apikeys', { name: 'Reporting' }, P); const key = r.j.key; ok(r.s === 201 && key.startsWith('lc_'), 'apikey');
  let kr = await fetch(B + '/api/v1/members', { headers: { 'x-api-key': key } }); let kj = await kr.json(); ok(kr.status === 200 && kj.data.length >= 4 && !('nin' in kj.data[0]) && !('phone' in kj.data[0]), 'v1 members safe');
  kr = await fetch(B + '/api/v1/disputes', { headers: { 'x-api-key': key } }); kj = await kr.json(); ok(kj.data.length >= 1 && !JSON.stringify(kj).includes('Sacked'), 'v1 disputes exclude confidential');
  kr = await fetch(B + '/api/v1/members', { headers: { 'x-api-key': 'bad' } }); ok(kr.status === 401, 'bad key');
  kr = await fetch(B + '/api/v1/members', { method: 'POST', headers: { 'x-api-key': key } }); ok(kr.status === 404, 'v1 read-only');
  r = await call('DELETE', '/api/apikeys/' + (await call('GET', '/api/apikeys', null, P)).j.data[0].id, null, P); kr = await fetch(B + '/api/v1/members', { headers: { 'x-api-key': key } }); ok(kr.status === 401, 'revoked key');
  r = await call('GET', '/api/nothing', null, P); ok(r.s === 404, '404 json');
  console.log(`\n${pass} passed, ${failn} failed`); process.exit(failn ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
function num(v) { return Number(v); } var C;
