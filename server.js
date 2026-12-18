'use strict';
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const C = require('./core');
require('./entities');
const { randomPassword, newDisplayId } = require('./routes_a');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
const origins = (process.env.FRONTEND_URL || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
app.use(cors({ origin: (o, cb) => cb(null, !o || !origins.length || origins.includes(o) || (process.env.NODE_ENV !== 'production' && /localhost|127\.0\.0\.1/.test(o))), allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'], exposedHeaders: ['Content-Disposition'] }));
app.use(compression());
if (process.env.NODE_ENV !== 'test') app.use(morgan('tiny'));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: Number(process.env.LOGIN_RATE || 40), standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Wait a few minutes.' } }));
app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: Number(process.env.API_RATE || 600), standardHeaders: true, legacyHeaders: false }));

app.get('/health', async (req, res) => { try { await C.prisma.$queryRaw`SELECT 1`; res.json({ status: 'ok', db: 'up' }); } catch { res.status(503).json({ status: 'error', db: 'down' }); } });
app.get('/', (req, res) => res.json({ service: 'Labour Congress API', status: 'ok' }));

const A = require('./routes_a'); A(app);
require('./routes_b')(app);
require('./routes_c')(app);
for (const cfg of Object.values(C.ENTITIES)) C.register(app, cfg);
C.lookupRoutes(app);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.use(C.errorHandler);

async function bootstrap() {
  const prs = await C.prisma.user.findFirst({ where: { roleKey: 'PRS' } });
  if (prs) return;
  const email = (process.env.GM_EMAIL || '').trim().toLowerCase() || null; let pw = process.env.GM_PASSWORD || ''; let generated = false;
  if (pw.length < 10) { pw = randomPassword(14); generated = true; }
  const u = await C.prisma.user.create({ data: { displayId: await newDisplayId('PRS'), fullName: process.env.GM_NAME || 'President', roleKey: 'PRS', email, passwordHash: await bcrypt.hash(pw, 10), mustChangePw: generated } });
  console.log(`[setup] President account created. Login ID: ${u.displayId}${email ? ' or ' + email : ''}`);
  if (generated) console.log(`[setup] ONE-TIME PASSWORD: ${pw}  (you must change it at first login; set GM_PASSWORD with 10+ characters to choose your own)`);
}
module.exports = { app, bootstrap };
if (require.main === module) {
  const port = process.env.PORT || 3000;
  bootstrap().then(() => app.listen(port, () => console.log(`Labour Congress API listening on ${port}`))).catch(e => { console.error('Startup failed:', e.message); process.exit(1); });
}
