/* فحص العزل بين الأقسام من خارج التطبيق: يسجّل الدخول بحساب رئيس قسم،
   ثم يحاول قراءة بيانات قسم آخر عبر Firestore REST. لا يكتب شيئاً.
   التشغيل:
   API_KEY=... EMAIL=... PASS=... OTHER=dept1 node tools/check-isolation.cjs */
const https = require('https');

const API_KEY = process.env.API_KEY || 'AIzaSyDO4EfkPH3T6C6holQGmVdx22mLVUf4m1Y';
const PROJECT = process.env.PROJECT_ID || 'nurse-rota-eg';
const EMAIL = process.env.EMAIL || '';
const PASS = process.env.PASS || '';
const OTHER = process.env.OTHER || 'dept1';
const OWN = process.env.OWN || '';

function req(method, url, body, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body ? JSON.stringify(body) : null;
    const r = https.request({
      method, hostname: u.hostname, path: u.pathname + u.search,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {},
        data ? { 'Content-Length': Buffer.byteLength(data) } : {})
    }, (res) => {
      let buf = '';
      res.on('data', (c) => buf += c);
      res.on('end', () => resolve({ status: res.statusCode, body: buf }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

async function main() {
  const auth = await req('POST', `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    { email: EMAIL, password: PASS, returnSecureToken: true });
  if (auth.status !== 200) { console.log('SIGNIN FAILED', auth.status, auth.body.slice(0, 200)); process.exit(1); }
  const tok = JSON.parse(auth.body).idToken;
  const uid = JSON.parse(auth.body).localId;
  console.log('signed in as', EMAIL, 'uid', uid);
  const H = { Authorization: 'Bearer ' + tok };

  const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
  const checks = [
    ['own profile', `GET`, `${base}/users/${uid}`, null, true],
    ['own dept staff', 'GET', `${base}/depts/${OWN}/staff`, null, true],
    ['other dept staff', 'GET', `${base}/depts/${OTHER}/staff`, null, false],
    ['other dept days', 'GET', `${base}/depts/${OTHER}/days`, null, false],
    ['other dept chat', 'GET', `${base}/depts/${OTHER}/chat`, null, false],
    ['legacy root staff', 'GET', `${base}/staff`, null, false],
    ['departments list', 'GET', `${base}/departments`, null, false],
    ['own dept doc', 'GET', `${base}/departments/${OWN}`, null, true],
    ['other dept doc', 'GET', `${base}/departments/${OTHER}`, null, false],
    ['codes list', 'GET', `${base}/codes`, null, false]
  ];
  let bad = 0;
  for (const [name, method, url, body, shouldAllow] of checks) {
    const r = await req(method, url, body, H);
    const allowed = r.status === 200;
    const ok = allowed === shouldAllow;
    if (!ok) bad++;
    console.log((ok ? 'PASS' : 'FAIL'), name, '->', r.status, allowed ? '(allowed)' : '(denied)');
  }
  console.log(bad === 0 ? 'ALL CHECKS PASSED' : bad + ' CHECKS FAILED');
  process.exit(bad === 0 ? 0 : 2);
}

main().catch((e) => { console.error('ERROR', e && e.message || e); process.exit(1); });
