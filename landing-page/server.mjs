/**
 * ArtIntelNow — Landing Page + API Server
 *
 * Required environment variables — set ALL of these in Replit Secrets:
 *   PORT                  — port to bind (Replit injects this automatically)
 *   ADMIN_LEADS_PASSWORD  — password for /admin/leads  (HTTP Basic Auth)
 *   IP_HASH_SALT          — random secret used when hashing visitor IPs
 *                           Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */

import express from 'express';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// ── Required env vars — fail fast with a clear message if any are missing ──────
function requireEnv(name) {
  const val = process.env[name];
  if (!val) {
    console.error(`\n❌  Missing required environment variable: ${name}`);
    console.error(`    Set it in Replit Secrets then restart the server.`);
    console.error(`    See the README for instructions.\n`);
    process.exit(1);
  }
  return val;
}

const ADMIN_PASSWORD = requireEnv('ADMIN_LEADS_PASSWORD');
const IP_HASH_SALT   = requireEnv('IP_HASH_SALT');

// ── Lead storage (JSON file) ───────────────────────────────────────────────────
const DATA_DIR   = join(__dirname, 'data');
const LEADS_FILE = join(DATA_DIR, 'leads.json');

if (!existsSync(DATA_DIR))   mkdirSync(DATA_DIR, { recursive: true });
if (!existsSync(LEADS_FILE)) writeFileSync(LEADS_FILE, '[]', 'utf8');

function readLeads() {
  try { return JSON.parse(readFileSync(LEADS_FILE, 'utf8')); }
  catch { return []; }
}

function appendLead(lead) {
  const leads = readLeads();
  leads.push(lead);
  writeFileSync(LEADS_FILE, JSON.stringify(leads, null, 2), 'utf8');
}

// Silent 200 for duplicates — do not reveal which emails are registered.
function isDuplicateWithin24h(email) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return readLeads().some(
    l => l.email.toLowerCase() === email.toLowerCase() &&
         new Date(l.createdAt).getTime() > cutoff
  );
}

// ── Rate limiting (in-memory; resets on server restart) ───────────────────────
const rateLimitMap   = new Map();
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15-min window
const RATE_MAX       = 5;              // max submissions per window per IP

function checkRateLimit(ip) {
  const now  = Date.now();
  const hits = (rateLimitMap.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_MAX) return false;
  hits.push(now);
  rateLimitMap.set(ip, hits);
  return true;
}

// ── Validation ─────────────────────────────────────────────────────────────────
// Letters + spaces + apostrophes + hyphens — covers O'Neal, Smith-Jones, etc.
const NAME_RE  = /^[A-Za-zÀ-ÖØ-öø-ÿ\s'\-]+$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[\d\s()+\-]+$/;

function sanitize(val, maxLen = 200) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function validateBody(body) {
  const errors       = [];
  const firstName    = sanitize(body.firstName,    60);
  const lastName     = sanitize(body.lastName,     60);
  const email        = sanitize(body.email,        254);
  const phone        = sanitize(body.phone,         30);
  const businessName = sanitize(body.businessName, 120);
  const painPoint    = sanitize(body.painPoint,    500);
  const consentAccepted = body.consentAccepted === true || body.consentAccepted === 'true';

  if (!firstName)
    errors.push('First name is required.');
  else if (!NAME_RE.test(firstName))
    errors.push('First name may only contain letters, spaces, apostrophes, and hyphens.');

  if (!lastName)
    errors.push('Last name is required.');
  else if (!NAME_RE.test(lastName))
    errors.push('Last name may only contain letters, spaces, apostrophes, and hyphens.');

  if (!email)
    errors.push('Email address is required.');
  else if (!EMAIL_RE.test(email))
    errors.push('Please enter a valid email address.');

  if (phone && !PHONE_RE.test(phone))
    errors.push('Phone number may only contain digits, spaces, +, (, ), and hyphens.');

  if (!painPoint)
    errors.push('Please describe your main automation interest or pain point.');

  if (!consentAccepted)
    errors.push('You must accept the consent checkbox to continue.');

  return { errors, data: { firstName, lastName, email, phone, businessName, painPoint, consentAccepted } };
}

// Hash visitor IP with the env-controlled salt — not reversible without the secret.
function hashIp(ip) {
  return createHash('sha256').update(ip + IP_HASH_SALT).digest('hex').slice(0, 16);
}

// HTML-escape for admin view output.
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── Origin / Referer guard ─────────────────────────────────────────────────────
// Blocks cross-origin POST /api/leads if the browser sends an Origin header
// that does not match this server's own host (stops third-party form spam).
// Requests with no Origin header (curl, health checks, server-to-server) are
// allowed so local testing and the /health endpoint keep working.
function isOriginAllowed(req) {
  const origin = (req.headers.origin || '').trim();
  if (!origin) return true; // no Origin header — allow
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false; // malformed Origin value — reject
  }
}

// ── Express app ────────────────────────────────────────────────────────────────
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '24kb' }));
app.use(express.urlencoded({ extended: true, limit: '24kb' }));

// ── Block /data before any static middleware ───────────────────────────────────
// Prevents direct HTTP access to data/leads.json even if static serving is
// ever widened accidentally.
app.use('/data', (_req, res) => {
  res.status(403).json({ error: 'Forbidden' });
});

// ── Targeted static file serving ───────────────────────────────────────────────
// Does NOT serve __dirname wholesale — only the three explicit paths below.
// index: false prevents Express from auto-serving directory listings.
app.get('/', (_req, res) => res.sendFile(join(__dirname, 'index.html')));
app.use('/assets', express.static(join(__dirname, 'assets'), { index: false }));
app.use('/public', express.static(join(__dirname, 'public'), { index: false }));

// ── GET /health ────────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    status:    'ok',
    server:    'server.mjs',
    port:      PORT,
    leadCount: readLeads().length,
    ts:        new Date().toISOString(),
  });
});

// ── POST /api/leads ────────────────────────────────────────────────────────────
app.post('/api/leads', (req, res) => {
  if (!isOriginAllowed(req)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || req.socket?.remoteAddress
    || 'unknown';

  if (!checkRateLimit(ip)) {
    return res.status(429).json({ error: 'Too many submissions. Please try again in a few minutes.' });
  }

  const { errors, data } = validateBody(req.body || {});
  if (errors.length) {
    return res.status(400).json({ errors });
  }

  if (isDuplicateWithin24h(data.email)) {
    return res.status(200).json({ success: true });
  }

  const lead = {
    id:                 `${Date.now()}-${randomBytes(3).toString('hex')}`,
    firstName:          data.firstName,
    lastName:           data.lastName,
    email:              data.email,
    phone:              data.phone        || null,
    businessName:       data.businessName || null,
    painPoint:          data.painPoint,
    consentAccepted:    true,
    sourcePage:         'ai_operator_framework_landing',
    pdfLibraryUnlocked: true,
    createdAt:          new Date().toISOString(),
    userAgent:          String(req.headers['user-agent'] || '').slice(0, 200),
    ipHash:             hashIp(ip),
  };

  try {
    appendLead(lead);
  } catch (err) {
    console.error('[leads] write error:', err.message);
    return res.status(500).json({ error: 'Unable to save your information. Please try again.' });
  }

  return res.status(200).json({ success: true });
});

// ── Admin basic-auth middleware ────────────────────────────────────────────────
function adminAuth(req, res, next) {
  const header = req.headers['authorization'] || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded  = Buffer.from(encoded, 'base64').toString('utf8');
    const colonIdx = decoded.indexOf(':');
    const password = colonIdx >= 0 ? decoded.slice(colonIdx + 1) : '';
    if (password === ADMIN_PASSWORD) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="AIN Leads Admin"');
  return res.status(401).send('Unauthorized');
}

// ── GET /admin/leads ───────────────────────────────────────────────────────────
app.get('/admin/leads', adminAuth, (_req, res) => {
  const leads   = readLeads();
  const now     = Date.now();
  const last24h = leads.filter(l => now - new Date(l.createdAt).getTime() < 86_400_000).length;
  const last7d  = leads.filter(l => now - new Date(l.createdAt).getTime() < 7 * 86_400_000).length;

  const rows = leads.slice().reverse().map(l => `
    <tr>
      <td>${esc(l.firstName)} ${esc(l.lastName)}</td>
      <td class="email">${esc(l.email)}</td>
      <td>${esc(l.phone || '—')}</td>
      <td>${esc(l.businessName || '—')}</td>
      <td class="pain" title="${esc(l.painPoint)}">${esc(l.painPoint)}</td>
      <td>${new Date(l.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
      <td>${esc(l.sourcePage || '')}</td>
    </tr>`).join('');

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Admin — Leads | ArtIntelNow</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:system-ui,sans-serif;background:#07090f;color:#d4d6e4;min-height:100vh;padding:32px 20px}
    h1{font-size:22px;font-weight:700;letter-spacing:-.02em}
    .sub{color:#4e5268;font-size:13px;margin:4px 0 28px}
    .stats{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:24px}
    .stat{background:#10121c;border:1px solid #1e2134;border-radius:12px;padding:16px 22px;min-width:110px}
    .stat-n{font-size:28px;font-weight:700;color:#fff}
    .stat-l{font-size:11px;color:#4e5268;margin-top:2px;text-transform:uppercase;letter-spacing:.05em}
    .actions{display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap}
    .btn{display:inline-flex;align-items:center;gap:6px;background:#151826;border:1px solid #252a3d;color:#c8cad8;padding:8px 16px;border-radius:8px;text-decoration:none;font-size:13px;cursor:pointer;transition:background .2s}
    .btn:hover{background:#1f2438}
    .overflow-x{overflow-x:auto}
    table{width:100%;border-collapse:collapse;font-size:13px}
    th{background:#10121c;color:#5a5d70;text-align:left;padding:10px 14px;border-bottom:1px solid #1a1d2b;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.06em;white-space:nowrap}
    td{padding:11px 14px;border-bottom:1px solid #12141d;vertical-align:top}
    tr:hover td{background:#0c0e18}
    td.email{color:#22d3ee}
    td.pain{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .empty{text-align:center;color:#333647;padding:56px;font-size:15px}
  </style>
</head>
<body>
  <h1>ArtIntelNow — Lead Manager</h1>
  <p class="sub">AI Operator Framework · Protected admin view</p>
  <div class="stats">
    <div class="stat"><div class="stat-n">${leads.length}</div><div class="stat-l">Total leads</div></div>
    <div class="stat"><div class="stat-n">${last24h}</div><div class="stat-l">Last 24 h</div></div>
    <div class="stat"><div class="stat-n">${last7d}</div><div class="stat-l">Last 7 days</div></div>
  </div>
  <div class="actions">
    <a class="btn" href="/admin/leads/export.csv">⬇ Export CSV</a>
    <button class="btn" onclick="location.reload()">↺ Refresh</button>
  </div>
  <div class="overflow-x">
    ${leads.length === 0
      ? '<p class="empty">No leads yet.</p>'
      : `<table>
          <thead><tr>
            <th>Name</th><th>Email</th><th>Phone</th>
            <th>Business</th><th>Pain Point</th><th>Date</th><th>Source</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>`}
  </div>
</body>
</html>`);
});

// ── GET /admin/leads/export.csv ────────────────────────────────────────────────
app.get('/admin/leads/export.csv', adminAuth, (_req, res) => {
  const leads = readLeads();
  const COLS  = ['id','firstName','lastName','email','phone','businessName',
                 'painPoint','consentAccepted','sourcePage','pdfLibraryUnlocked','createdAt'];
  const rows  = leads.map(l =>
    COLS.map(c => `"${String(l[c] ?? '').replace(/"/g, '""')}"`).join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="ain-leads.csv"');
  res.send([COLS.join(','), ...rows].join('\r\n'));
});

// ── Start ──────────────────────────────────────────────────────────────────────
app.listen(PORT, HOST, () => {
  console.log(`\nArtIntelNow · server.mjs running at http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
  console.log(`Admin view:   http://localhost:${PORT}/admin/leads`);
});
