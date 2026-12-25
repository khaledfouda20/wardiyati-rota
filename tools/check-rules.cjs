/* فحص قواعد الأمان قبل نشرها: تحقّق من الصياغة + حالات مسموح/ممنوع بين قسمين.
   لا يمسّ البيانات ولا ينشر شيئاً. يحتاج صلاحية firebaserules على المشروع.
   التشغيل: node tools/check-rules.cjs   (مع GOOGLE_APPLICATION_CREDENTIALS) */
const fs = require('fs');
const path = require('path');

const PROJECT = process.env.PROJECT_ID || 'nurse-rota-eg';
const RULES = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
const D = '/databases/(default)/documents';

function token() {
  return new Promise((resolve, reject) => {
    const { execFile } = require('child_process');
    execFile('gcloud', ['auth', 'print-access-token'], (e, out) => {
      if (e) return reject(e);
      resolve(String(out).trim());
    });
  });
}

function mockUser(uid, prof) {
  return [
    { function: 'exists', args: [{ exactValue: `${D}/users/${uid}` }], result: { value: true } },
    {
      function: 'get', args: [{ exactValue: `${D}/users/${uid}` }],
      result: { value: { data: prof, id: uid, path: `${D}/users/${uid}` } }
    }
  ];
}

const nurse1 = { role: 'nurse', deptId: 'dept1', nurseId: 'n001', email: 'n001@rota.local' };
const head2 = { role: 'head', deptId: 'dept2', nurseId: 'd2-head', email: 'd2-head@rota.local' };
const super1 = { role: 'head', deptId: 'dept1', nurseId: 'head', isSuper: true };

const cases = [
  ['قسم ١: ممرضة تقرأ كادر قسمها (المسار القديم)', 'ALLOW', 'get', `${D}/staff/n001`, 'u-nurse1', nurse1],
  ['قسم ١: ممرضة تقرأ كادر قسمها (المسار الجديد)', 'ALLOW', 'get', `${D}/depts/dept1/staff/n001`, 'u-nurse1', nurse1],
  ['قسم ١: ممرضة تقرأ محادثة قسمها', 'ALLOW', 'list', `${D}/depts/dept1/chat`, 'u-nurse1', nurse1],
  ['قسم ١: ممرضة تقرأ أيام قسمها', 'ALLOW', 'get', `${D}/depts/dept1/days/2026-12-25`, 'u-nurse1', nurse1],
  ['قسم ٢: رئيسة تقرأ كادر قسم ١ (قديم)', 'DENY', 'get', `${D}/staff/n001`, 'u-head2', head2],
  ['قسم ٢: رئيسة تقرأ كادر قسم ١ (جديد)', 'DENY', 'get', `${D}/depts/dept1/staff/n001`, 'u-head2', head2],
  ['قسم ٢: رئيسة تقرأ كادر قسمها', 'ALLOW', 'list', `${D}/depts/dept2/staff`, 'u-head2', head2],
  ['قسم ٢: رئيسة تقرأ رسائل قسم ١ الخاصة', 'DENY', 'list', `${D}/depts/dept1/dms/x/msgs`, 'u-head2', head2],
  ['قسم ٢: رئيسة تسرد الأقسام', 'DENY', 'list', `${D}/departments`, 'u-head2', head2],
  ['قسم ٢: رئيسة تقرأ وثيقة قسم ١', 'DENY', 'get', `${D}/departments/dept1`, 'u-head2', head2],
  ['قسم ٢: رئيسة تقرأ وثيقة قسمها', 'ALLOW', 'get', `${D}/departments/dept2`, 'u-head2', head2],
  ['المالك: يسرد الأقسام', 'ALLOW', 'list', `${D}/departments`, 'u-super1', super1],
  ['قسم ٢: رئيسة تسرد أكواد الدخول العامة', 'DENY', 'list', `${D}/codes`, 'u-head2', head2]
];

async function main() {
  const tok = await token();
  const testCases = cases.map(([name, expectation, method, p, uid, prof]) => ({
    description: name,
    expectation,
    request: { auth: { uid, token: { email: prof.email } }, path: p, method },
    functionMocks: mockUser(uid, prof)
  }));
  const body = JSON.stringify({
    source: { files: [{ name: 'firestore.rules', content: RULES }] },
    testSuite: { testCases }
  });
  const res = await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}:test`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body
  });
  const text = await res.text();
  let out;
  try { out = JSON.parse(text); } catch (e) { console.log('HTTP', res.status, text.slice(0, 400)); process.exit(1); }
  if (out.issues && out.issues.length) {
    console.log('SYNTAX / SEMANTIC ISSUES:');
    out.issues.forEach((i) => console.log(' -', i.severity, i.description, (i.sourcePosition || {}).line || ''));
  }
  let failed = 0;
  (out.testResults || []).forEach((r) => {
    const ok = r.state === 'SUCCESS';
    if (!ok) failed++;
    console.log(ok ? 'PASS' : 'FAIL', r.testCase && r.testCase.description, ok ? '' : '(' + r.state + ')');
  });
  if (!out.testResults) console.log('no test results', text.slice(0, 300));
  console.log(failed ? failed + ' CASES FAILED' : 'ALL RULE CASES PASSED');
  process.exit(failed ? 2 : 0);
}

main().catch((e) => { console.error('ERROR', e && e.message || e); process.exit(1); });
