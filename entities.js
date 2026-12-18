'use strict';
const C = require('./core');
const { entity, fail, prisma, CONFIDENTIAL_ROLES, memberScope, unionScope, orNull, NIL } = C;
const F = (n, l, t = 'text', o = {}) => ({ n, l, t, ...o });
const SEX = ['Male|Namiji', 'Female|Mace'];
const OWN_UNION = req => (req.user.roleKey === 'AFA' || req.user.roleKey === 'BRO');

// ------------------------------------------------------------- affiliate unions
entity({ key: 'unions', model: 'union', prefix: 'UNI', title: 'Affiliate unions|Kungiyoyin da ke karkashin Congress', icon: '\u2691',
  search: ['name', 'shortName', 'sector', 'regNo'], order: { name: 'asc' }, filters: ['status'],
  scope: u => (u.roleKey === 'AFA' || u.roleKey === 'BRO') ? { id: u.unionId || NIL } : {},
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('name', 'Union name|Sunan kungiya', 'text', { req: true, list: true }), F('shortName', 'Short name / acronym|Gajeren suna', 'text', { list: true }),
    F('sector', 'Sector|Fannin aiki', 'select', { list: true, opts: ['Education|Ilimi', 'Health|Lafiya', 'Civil / public service|Aikin gwamnati', 'Transport|Sufuri', 'Agriculture|Noma', 'Energy / power|Makamashi', 'Banking / finance|Banki / kudi', 'Construction / works|Gine-gine', 'Media / communication|Sadarwa', 'Informal sector / artisans|Sana\u2019o\u2019i', 'Other|Wani'] }),
    F('certificateNo', 'Registration certificate no.|Lambar takardar rajista'), F('president', 'President|Shugaba', 'text', { list: true }), F('generalSecretary', 'General Secretary|Babban Sakatare'), F('phone', 'Phone|Waya', 'tel'), F('email', 'Email|Imel', 'email'), F('address', 'Address|Adireshi', 'textarea'), F('state', 'State|Jiha'),
    F('status', 'Status|Matsayi', 'select', { list: true, opts: ['active', 'pending', 'suspended'] }), F('affiliatedAt', 'Date affiliated|Ranar shiga Congress', 'date'),
    F('percentOverride', 'Share to Congress % (leave empty = default)|Kason Congress % (a bar wofi = na asali)', 'money'), F('notes', 'Notes|Bayani', 'textarea')] });

// ------------------------------------------------------------- employers
entity({ key: 'employers', model: 'employer', prefix: 'EMP', title: 'Employers & workplaces|Masu aiki da wuraren aiki', icon: '\u2302',
  search: ['name', 'sector', 'lga', 'regNo'], order: { name: 'asc' }, filters: ['status'],
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('name', 'Employer / workplace|Mai aiki / wurin aiki', 'text', { req: true, list: true }), F('sector', 'Sector|Fanni', 'text', { list: true }), F('ownership', 'Ownership|Mallaka', 'select', { list: true, opts: ['Public|Na gwamnati', 'Private|Na masu zaman kansu', 'Parastatal|Hukuma'] }),
    F('address', 'Address|Adireshi', 'textarea'), F('lga', 'LGA|Karamar hukuma', 'text', { list: true }), F('contactPerson', 'Contact person|Wanda za a tuntuba'), F('phone', 'Phone|Waya', 'tel'), F('status', 'Status|Matsayi', 'select', { opts: ['active', 'inactive'] })] });

// ------------------------------------------------------------- branches
entity({ key: 'branches', model: 'branch', prefix: 'BRN', title: 'Branches / chapters|Rassa', icon: '\u2442',
  search: ['name', 'lga', 'regNo'], order: { name: 'asc' }, filters: ['unionId', 'status'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { id: u.branchId || NIL } : {},
  beforeCreate: async (req, d) => { if (req.user.roleKey === 'AFA') d.unionId = req.user.unionId; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', req: true, list: true }), F('employerId', 'Workplace / employer|Wurin aiki', 'ref', { ref: 'employers' }), F('name', 'Branch name|Sunan reshe', 'text', { req: true, list: true }),
    F('state', 'State|Jiha'), F('lga', 'LGA|Karamar hukuma', 'text', { list: true }), F('chairperson', 'Chairperson|Shugaban reshe', 'text', { list: true }), F('secretary', 'Secretary|Sakataren reshe'), F('status', 'Status|Matsayi', 'select', { list: true, opts: ['active', 'inactive'] })] });

// ------------------------------------------------------------- members
const HIDE_NIN = ['FNS', 'RCB', 'EDW', 'AUD', 'ICT'];
entity({ key: 'members', model: 'member', prefix: 'MEM', title: 'Members|Mambobi', icon: '\u2661',
  search: ['fullName', 'regNo', 'staffNo', 'phone', 'lga'], order: { createdAt: 'desc' }, filters: ['unionId', 'branchId', 'employerId', 'status'],
  scope: memberScope,
  mask: (r, u) => HIDE_NIN.includes(u.roleKey) ? { ...r, nin: null } : r,
  beforeCreate: async (req, d) => {
    const u = req.user; if (u.roleKey === 'AFA' || u.roleKey === 'BRO') d.unionId = u.unionId; if (u.roleKey === 'BRO') d.branchId = u.branchId;
    if (!d.unionId) throw fail(400, 'Union is required.');
    if (d.branchId) { const b = await prisma.branch.findUnique({ where: { id: d.branchId } }); if (!b || b.unionId !== d.unionId) throw fail(400, 'The branch does not belong to the selected union.'); }
    if (d.nin && !/^\d{11}$/.test(d.nin)) throw fail(400, 'NIN must be 11 digits (or leave it empty).');
    d.dateJoined = d.dateJoined || new Date();
  },
  beforeUpdate: async (req, d, old) => {
    const u = req.user; if (u.roleKey === 'AFA' || u.roleKey === 'BRO') { delete d.unionId; } if (u.roleKey === 'BRO') delete d.branchId;
    const union = d.unionId || old.unionId; if (d.branchId) { const b = await prisma.branch.findUnique({ where: { id: d.branchId } }); if (!b || b.unionId !== union) throw fail(400, 'The branch does not belong to the selected union.'); }
    if (d.nin && !/^\d{11}$/.test(d.nin)) throw fail(400, 'NIN must be 11 digits (or leave it empty).');
  },
  fields: [F('regNo', 'Membership no.|Lambar membobi', 'text', { ro: true, list: true }), F('fullName', 'Full name|Cikakken suna', 'text', { req: true, list: true }),
    F('gender', 'Gender|Jinsi', 'select', { opts: SEX }), F('dateOfBirth', 'Date of birth|Ranar haihuwa', 'date'), F('maritalStatus', 'Marital status|Matsayin aure', 'select', { opts: ['Single|Bai yi aure ba', 'Married|Yana da aure', 'Divorced|An saki', 'Widowed|Gwauro / gwauruwa'] }),
    F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', req: true, list: true }), F('branchId', 'Branch|Reshe', 'ref', { ref: 'branches', list: true }), F('employerId', 'Employer / workplace|Mai aiki', 'ref', { ref: 'employers' }),
    F('jobTitle', 'Job title|Mukamin aiki', 'text', { list: true }), F('gradeLevel', 'Grade level|Mataki'), F('staffNo', 'Staff / IPPIS no.|Lambar ma\u2019aikaci'),
    F('state', 'State|Jiha'), F('lga', 'LGA|Karamar hukuma'), F('nin', 'NIN (optional)|NIN (zabi)'), F('phone', 'Phone (optional)|Waya (zabi)', 'tel'), F('email', 'Email (optional)|Imel (zabi)', 'email'), F('address', 'Address|Adireshi', 'textarea'),
    F('dateJoined', 'Date joined|Ranar shiga', 'date'), F('status', 'Status|Matsayi', 'select', { list: true, opts: ['active', 'suspended', 'retired', 'resigned', 'deceased'] }),
    F('checkoff', 'Dues deducted from salary (check-off)|Ana cire kudin zama daga albashi', 'bool'), F('monthlyDues', 'Monthly dues (\u20a6)|Kudin zama na wata (\u20a6)', 'money'),
    F('nextOfKinName', 'Next of kin|Dangi na kusa'), F('nextOfKinPhone', 'Next of kin phone|Wayar dangi', 'tel'), F('nextOfKinRelation', 'Relationship|Dangantaka'), F('notes', 'Notes|Bayani', 'textarea')] });

// ------------------------------------------------------------- dues (monthly contributions)
entity({ key: 'dues', model: 'duesPayment', prefix: 'DUE', title: 'Dues payments|Biyan kudin zama', icon: '\u20a6',
  search: ['regNo', 'period'], order: { paidOn: 'desc' }, filters: ['unionId', 'period', 'memberId'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { member: { branchId: u.branchId || NIL } } : {},
  canEdit: async () => { throw fail(403, 'A dues receipt cannot be edited. Ask the Financial Secretary to correct it.'); },
  beforeCreate: async (req, d) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.period || '')) throw fail(400, 'Period must look like 2026-03 (year-month).');
    const m = await prisma.member.findFirst({ where: { AND: [{ id: d.memberId }, memberScope(req.user)] } }); if (!m) throw fail(400, 'Member not found in your records.');
    const dup = await prisma.duesPayment.findUnique({ where: { memberId_period: { memberId: m.id, period: d.period } } }); if (dup) throw fail(409, `${m.fullName} already paid dues for ${d.period} (${dup.regNo}).`);
    d.unionId = m.unionId; d.source = d.method === 'Check-off' ? 'check-off' : 'direct'; d.recordedById = req.user.id; d.paidOn = d.paidOn || new Date();
  },
  fields: [F('regNo', 'Receipt|Rasit', 'text', { ro: true, list: true }), F('memberId', 'Member|Mamba', 'ref', { ref: 'members', req: true, list: true }), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', ro: true, list: true }), F('period', 'Month (YYYY-MM)|Wata (YYYY-MM)', 'text', { req: true, list: true, ph: '2026-03' }),
    F('amount', 'Amount (\u20a6)|Kudi (\u20a6)', 'money', { req: true, list: true }), F('method', 'Method|Hanya', 'select', { list: true, opts: ['Check-off|Cire daga albashi', 'Cash|Kudi hannu', 'Bank transfer|Banki', 'POS|POS', 'Other|Wata'] }), F('paidOn', 'Date paid|Ranar biya', 'date', { list: true })] });

// ------------------------------------------------------------- remittances (union share to Congress)
entity({ key: 'remittances', model: 'remittance', prefix: 'REM', title: 'Union remittances to Congress|Kason kungiyoyi ga Congress', icon: '\u21c5', noCreate: true, noPatch: true,
  search: ['regNo', 'period', 'status'], order: { period: 'desc' }, filters: ['unionId', 'period', 'status'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {},
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', ro: true, list: true }), F('period', 'Month|Wata', 'text', { ro: true, list: true }), F('membersCount', 'Members paid|Mambobin da suka biya', 'number', { ro: true, list: true }),
    F('totalDues', 'Total dues (\u20a6)|Jimillar kudin zama', 'money', { ro: true, list: true }), F('percent', 'Share %|Kashi %', 'money', { ro: true }), F('amountDue', 'Due to Congress (\u20a6)|Abin da ake bin Congress', 'money', { ro: true, list: true }), F('amountPaid', 'Paid (\u20a6)|An biya', 'money', { ro: true, list: true }), F('status', 'Status|Matsayi', 'text', { ro: true, list: true })] });

// ------------------------------------------------------------- Congress ledger
entity({ key: 'transactions', model: 'transaction', prefix: 'TXN', title: 'Congress income & spending|Kudin shiga da fita na Congress', icon: '\u2696',
  search: ['regNo', 'category', 'payee', 'description', 'reference'], order: { txnDate: 'desc' }, filters: ['txnType', 'category'],
  canEdit: async () => { throw fail(403, 'Ledger entries cannot be edited. Add a correcting entry instead.'); },
  beforeCreate: async (req, d) => { d.recordedById = req.user.id; d.txnDate = d.txnDate || new Date(); },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('txnType', 'Income or spending|Shiga ko fita', 'select', { req: true, list: true, opts: ['income', 'expense'] }),
    F('category', 'Category|Rukuni', 'select', { req: true, list: true, opts: ['Per-capita remittance|Kason kungiyoyi', 'Levy / donation|Gudummawa', 'Grant|Tallafi', 'Welfare support|Walwala', 'Strike / mobilisation|Yajin aiki / wayar da kai', 'Legal costs|Kudin shari\u2019a', 'Training|Horo', 'Administration|Gudanarwa', 'Other|Wani'] }),
    F('amount', 'Amount (\u20a6)|Kudi (\u20a6)', 'money', { req: true, list: true }), F('txnDate', 'Date|Kwanan wata', 'date', { req: true, list: true }), F('payee', 'Payer / payee|Mai biya / mai karba', 'text', { list: true }), F('unionId', 'Union (optional)|Kungiya (zabi)', 'ref', { ref: 'unions' }), F('reference', 'Reference|Lambar bayani'), F('description', 'Note|Bayani', 'textarea')] });

// ------------------------------------------------------------- disputes & grievances (CONFIDENTIAL aware)
const STAGES = ['reported', 'investigation', 'negotiation', 'conciliation', 'arbitration', 'court', 'resolved', 'withdrawn'];
const canSeeConfidential = (u, row) => CONFIDENTIAL_ROLES.includes(u.roleKey) || (row && (row.assignedToId === u.id || row.reportedById === u.id));
const hideConfidential = u => CONFIDENTIAL_ROLES.includes(u.roleKey) ? {} : { OR: [{ confidential: false }, { assignedToId: u.id }, { reportedById: u.id }] };
entity({ key: 'disputes', model: 'dispute', prefix: 'DSP', title: 'Disputes & grievances|Rigingimu da korafe-korafe', icon: '\u2694', STAGES,
  search: ['regNo', 'title', 'category'], order: { openedAt: 'desc' }, filters: ['unionId', 'stage', 'status', 'category'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : u.roleKey === 'BRO' ? { branchId: u.branchId || NIL } : {},
  where: hideConfidential,
  mask: (r, u) => (r.confidential && !canSeeConfidential(u, r)) ? { id: r.id, regNo: r.regNo, confidential: true, masked: true, stage: r.stage, status: r.status, openedAt: r.openedAt, category: null, title: 'Confidential case', _labels: {} } : r,
  canEdit: async (req, old) => { if (old.confidential && !canSeeConfidential(req.user, old)) throw fail(403, 'This is a confidential case.'); },
  onView: async (req, row) => { if (row.confidential) { if (!canSeeConfidential(req.user, row)) { await C.audit(req, 'denied_confidential_view', 'disputes', row.id); return; } await C.audit(req, 'view_confidential', 'disputes', row.id); } },
  beforeCreate: async (req, d) => {
    const u = req.user; if (u.roleKey === 'AFA' || u.roleKey === 'BRO') d.unionId = u.unionId; if (u.roleKey === 'BRO') d.branchId = u.branchId;
    if (d.category === 'Victimisation / anti-union action') d.confidential = true; d.reportedById = u.id;
    if (d.memberId) { const m = await prisma.member.findFirst({ where: { AND: [{ id: d.memberId }, memberScope(u)] } }); if (!m) throw fail(400, 'Member not found in your records.'); d.unionId = d.unionId || m.unionId; d.branchId = d.branchId || m.branchId; d.employerId = d.employerId || m.employerId; }
  },
  beforeUpdate: async (req, d, old) => { if (d.assignedToId && d.assignedToId !== old.assignedToId) await C.notify(d.assignedToId, 'Case assigned to you', `${old.regNo} has been assigned to you.`); const u = req.user; if (u.roleKey === 'AFA' || u.roleKey === 'BRO') { delete d.unionId; delete d.branchId; delete d.confidential; } },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('kind', 'Type|Nau\u2019i', 'select', { req: true, list: true, opts: ['individual|Na mutum daya', 'collective|Na gama-gari'] }),
    F('category', 'Category|Rukuni', 'select', { req: true, list: true, opts: ['Unfair dismissal / termination|Korar ma\u2019aikaci ba bisa ka\u2019ida ba', 'Unpaid salary / allowances|Rashin biyan albashi / alawus', 'Pension / gratuity|Fansho / gratuity', 'Promotion / appointment|Karin girma / nadi', 'Working conditions / safety|Yanayin aiki / tsaro', 'Victimisation / anti-union action|Cin zarafi saboda kungiya', 'Minimum wage / CBA breach|Karya yarjejeniya / mafi karancin albashi', 'Other|Wani'] }),
    F('title', 'Title|Take', 'text', { req: true, list: true }), F('description', 'What happened|Abin da ya faru', 'textarea'), F('memberId', 'Member concerned|Mamba da abin ya shafa', 'ref', { ref: 'members' }), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', list: true }), F('branchId', 'Branch|Reshe', 'ref', { ref: 'branches' }), F('employerId', 'Employer|Mai aiki', 'ref', { ref: 'employers', list: true }),
    F('stage', 'Stage|Mataki', 'select', { list: true, opts: STAGES, noEdit: true }), F('priority', 'Priority|Muhimmanci', 'select', { opts: ['normal', 'urgent'] }), F('confidential', 'Confidential (only President, General Secretary, Legal Officer and assigned officer)|Sirri', 'bool'),
    F('assignedToId', 'Assigned to|An damka wa', 'ref', { ref: 'users' }), F('outcome', 'Outcome|Sakamako', 'textarea')] });

// ------------------------------------------------------------- collective bargaining
entity({ key: 'negotiations', model: 'negotiation', prefix: 'CBA', title: 'Collective bargaining|Tattaunawa da yarjejeniya', icon: '\u2696',
  search: ['regNo', 'title', 'status'], order: { createdAt: 'desc' }, filters: ['unionId', 'status'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {},
  beforeCreate: async (req, d) => { d.createdById = req.user.id; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('title', 'Title|Take', 'text', { req: true, list: true }), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', list: true }), F('employerId', 'Employer / government|Mai aiki', 'ref', { ref: 'employers', list: true }),
    F('status', 'Status|Matsayi', 'select', { list: true, opts: ['demands', 'negotiating', 'agreed', 'signed', 'implementing', 'stalled'] }), F('demands', 'Demands|Bukatu', 'textarea'), F('startedAt', 'Started|Fara', 'date'), F('agreedAt', 'Agreed|Yarjejeniya', 'date'), F('outcome', 'Outcome / implementation|Sakamako', 'textarea')] });

// ------------------------------------------------------------- industrial actions (dual approval workflow is in section 06)
entity({ key: 'actions', model: 'industrialAction', prefix: 'ACT', title: 'Industrial actions|Yajin aiki da zanga-zanga', icon: '\u270a',
  search: ['regNo', 'title', 'status'], order: { createdAt: 'desc' }, filters: ['unionId', 'status'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {},
  canEdit: async (req, old) => { if (['active', 'ended', 'rejected'].includes(old.status)) throw fail(409, 'This action can no longer be edited.'); },
  beforeCreate: async (req, d) => { d.createdById = req.user.id; d.status = 'proposed'; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('title', 'Title|Take', 'text', { req: true, list: true }), F('actionType', 'Type|Nau\u2019i', 'select', { req: true, list: true, opts: ['Warning strike|Yajin gargadi', 'Strike|Yajin aiki', 'Protest / rally|Zanga-zanga', 'Sit-in|Zaman dirshen', 'Go-slow|Rage aiki'] }),
    F('reason', 'Reason / demands|Dalili', 'textarea'), F('unionId', 'Union|Kungiya', 'ref', { ref: 'unions', list: true }), F('employerId', 'Employer / government|Mai aiki', 'ref', { ref: 'employers' }), F('ultimatumDate', 'Ultimatum date|Ranar wa\u2019adi', 'date', { list: true }),
    F('status', 'Status|Matsayi', 'text', { ro: true, list: true }), F('startDate', 'Start|Fara', 'date', { ro: true }), F('endDate', 'End|Kare', 'date', { ro: true }), F('complianceNotes', 'Compliance notes|Bayanin biyayya', 'textarea')] });

// ------------------------------------------------------------- welfare & solidarity
entity({ key: 'welfare', model: 'welfare', prefix: 'WLF', title: 'Welfare & solidarity|Walwala da taimakon gaggawa', icon: '\u2764',
  search: ['regNo', 'kind', 'status', 'description'], order: { createdAt: 'desc' }, filters: ['unionId', 'status', 'kind'],
  scope: u => u.roleKey === 'AFA' ? { unionId: u.unionId || NIL } : {},
  canEdit: async (req, old) => { if (old.status !== 'requested') throw fail(409, 'Only a request that is still waiting can be edited.'); },
  beforeCreate: async (req, d) => { const m = await prisma.member.findFirst({ where: { AND: [{ id: d.memberId }, memberScope(req.user)] } }); if (!m) throw fail(400, 'Member not found in your records.'); d.unionId = m.unionId; d.requestedById = req.user.id; d.status = 'requested'; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('memberId', 'Member|Mamba', 'ref', { ref: 'members', req: true, list: true, noEdit: true }), F('kind', 'Kind of help|Nau\u2019in taimako', 'select', { req: true, list: true, opts: ['Legal aid|Taimakon shari\u2019a', 'Death benefit|Taimakon mutuwa', 'Health support|Taimakon lafiya', 'Victimisation support|Taimakon wanda aka ci zarafi', 'Education support|Taimakon karatu', 'Other|Wani'] }),
    F('amount', 'Amount (\u20a6)|Kudi (\u20a6)', 'money', { list: true }), F('description', 'Details|Bayani', 'textarea'), F('status', 'Status|Matsayi', 'text', { ro: true, list: true })] });

// ------------------------------------------------------------- meetings & governance
entity({ key: 'meetings', model: 'meeting', prefix: 'MTG', title: 'Meetings & resolutions|Taruka da kudurori', icon: '\u2637',
  search: ['regNo', 'title', 'meetingType'], order: { heldOn: 'desc' }, filters: ['meetingType', 'status'],
  where: u => orNull(u), beforeCreate: async (req, d) => { d.createdById = req.user.id; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('meetingType', 'Meeting type|Nau\u2019in taro', 'select', { req: true, list: true, opts: ['NEC (National Executive Council)|NEC', 'Congress / delegates conference|Taron wakilai', 'Executive committee|Kwamitin zartarwa', 'Union meeting|Taron kungiya', 'Committee|Kwamiti'] }),
    F('title', 'Title|Take', 'text', { req: true, list: true }), F('unionId', 'Union (if a union meeting)|Kungiya', 'ref', { ref: 'unions' }), F('heldOn', 'Date and time|Kwanan wata da lokaci', 'datetime', { req: true, list: true }), F('venue', 'Venue|Wuri', 'text', { list: true }),
    F('agenda', 'Agenda|Ajanda', 'textarea'), F('minutes', 'Minutes|Takaitaccen bayani na taro', 'textarea'), F('attendance', 'Attendance (one name per line)|Wadanda suka halarta (suna a layi daya)', 'lines'), F('resolutions', 'Resolutions (one per line)|Kudurori (daya a layi)', 'lines'), F('status', 'Status|Matsayi', 'select', { list: true, opts: ['scheduled', 'held', 'cancelled'] })] });

// ------------------------------------------------------------- activities: training, rallies, campaigns
entity({ key: 'activities', model: 'activity', prefix: 'ACV', title: 'Training, rallies & campaigns|Horo, zanga-zanga da kamfen', icon: '\u2605',
  search: ['regNo', 'title', 'venue', 'kind'], order: { heldOn: 'desc' }, filters: ['kind', 'status', 'unionId'],
  where: u => orNull(u), beforeCreate: async (req, d) => { d.createdById = req.user.id; if (req.user.roleKey === 'AFA' || req.user.roleKey === 'BRO') d.unionId = req.user.unionId; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('kind', 'Kind|Nau\u2019i', 'select', { req: true, list: true, opts: ['Training|Horo', 'Workshop|Bita', 'Rally / protest|Zanga-zanga', 'Campaign|Kamfen', 'Sensitisation|Wayar da kai'] }),
    F('title', 'Title|Take', 'text', { req: true, list: true }), F('unionId', 'Union (optional)|Kungiya', 'ref', { ref: 'unions' }), F('heldOn', 'Date and time|Kwanan wata', 'datetime', { req: true, list: true }), F('venue', 'Venue|Wuri', 'text', { list: true }), F('attendees', 'Attendance (number)|Adadin wadanda suka halarta', 'number', { int: true, list: true }),
    F('notes', 'Notes|Bayani', 'textarea'), F('status', 'Status|Matsayi', 'select', { list: true, opts: ['planned', 'done', 'cancelled'] })] });

// ------------------------------------------------------------- circulars
entity({ key: 'circulars', model: 'circular', prefix: 'CIR', title: 'Circulars & announcements|Sanarwa da takardun umarni', icon: '\u2709',
  search: ['regNo', 'title', 'body'], order: { createdAt: 'desc' }, filters: ['audience'],
  where: u => (u.roleKey === 'AFA' || u.roleKey === 'BRO') ? { OR: [{ unionId: u.unionId || NIL }, { unionId: null }] } : {},
  beforeCreate: async (req, d) => { d.createdById = req.user.id; if (req.user.roleKey === 'AFA') { d.unionId = req.user.unionId; if (d.audience === 'staff' || d.audience === 'unions') d.audience = 'members'; } },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('title', 'Title|Take', 'text', { req: true, list: true }), F('body', 'Message|Sa\u0199o', 'textarea', { req: true }), F('audience', 'Who can see it|Wanda zai gani', 'select', { list: true, opts: ['all|Kowa', 'staff|Ma\u2019aikata', 'members|Mambobi', 'unions|Kungiyoyi'] }), F('unionId', 'Only for one union (optional)|Kungiya daya kadai', 'ref', { ref: 'unions', list: true }), F('published', 'Published|An wallafa', 'bool')] });

// ------------------------------------------------------------- documents
entity({ key: 'documents', model: 'document', prefix: 'DOC', title: 'Documents|Takardu', icon: '\u2750',
  search: ['regNo', 'title', 'category', 'description'], order: { createdAt: 'desc' }, filters: ['category', 'unionId'],
  where: u => ({ AND: [(u.roleKey === 'AFA' ? { OR: [{ unionId: u.unionId || NIL }, { unionId: null }] } : {}), (CONFIDENTIAL_ROLES.includes(u.roleKey) ? {} : { confidential: false })] }),
  beforeCreate: async (req, d) => { d.createdById = req.user.id; if (req.user.roleKey === 'AFA') d.unionId = req.user.unionId; },
  fields: [F('regNo', 'Number|Lamba', 'text', { ro: true, list: true }), F('title', 'Title|Take', 'text', { req: true, list: true }), F('category', 'Category|Rukuni', 'select', { req: true, list: true, opts: ['Constitution / rules|Kundin tsarin mulki', 'Collective agreement|Yarjejeniya', 'Circular|Takardar umarni', 'Court process|Takardar kotu', 'Minutes|Takaitaccen taro', 'Letter|Wasika', 'Report|Rahoto', 'Registration certificate|Takardar rajista', 'Other|Wani'] }),
    F('description', 'Description|Bayani', 'textarea'), F('unionId', 'Union (optional)|Kungiya', 'ref', { ref: 'unions', list: true }), F('memberId', 'Member (optional)|Mamba', 'ref', { ref: 'members' }), F('confidential', 'Confidential|Sirri', 'bool'), F('fileId', 'File|Fayil', 'text', { ro: true })] });

module.exports = { STAGES, canSeeConfidential, hideConfidential };
