/* ترقية قسم واحد إلى مساحة depts/{deptId} — يُشغَّل مرة واحدة بصلاحيات المالك.
   ينسخ المسارات القديمة (staff, days, wishes, ...) إلى depts/dept1/... دون مسح الأصل،
   ويكتب deptId على وثائق users، ويضيف علم المالك لحساب رئيسة القسم.
   التشغيل: node tools/migrate-dept1.cjs [--dry]  مع GOOGLE_APPLICATION_CREDENTIALS */
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = require('firebase-admin/firestore');

const PROJECT = process.env.PROJECT_ID || 'nurse-rota-eg';
const DEPT = process.env.DEPT_ID || 'dept1';
const DRY = process.argv.indexOf('--dry') !== -1;

const db = getFirestore(initializeApp({ projectId: PROJECT }));

const COLS = ['staff', 'codes', 'days', 'dayLocks', 'dists', 'wishes', 'swaps',
  'settings', 'backups', 'chat', 'dms', 'penalties', 'notifications', 'changelog'];
const SUBS = { backups: ['parts'], dms: ['msgs', 'reads'] };

function deptRef() { return db.collection('depts').doc(DEPT); }

async function copyCollection(col, parent) {
  const src = parent ? parent.collection(col) : db.collection(col);
  const snap = await src.get();
  let n = 0;
  for (const doc of snap.docs) {
    const target = deptRef().collection(col).doc(doc.id);
    if (!DRY) await target.set(doc.data());
    n++;
    const subs = SUBS[col] || [];
    for (const sub of subs) {
      const subSnap = await src.doc(doc.id).collection(sub).get();
      for (const sdoc of subSnap.docs) {
        if (!DRY) await target.collection(sub).doc(sdoc.id).set(sdoc.data());
        n++;
      }
    }
  }
  return n;
}

async function main() {
  const dref = db.collection('departments').doc(DEPT);
  const dexists = (await dref.get()).exists;
  console.log('department doc', DEPT, dexists ? 'exists' : 'MISSING');
  if (!dexists) {
    if (!DRY) {
      await dref.set({
        name: 'قسم التمريض', prefix: '', status: 'active',
        startsAt: '2026-12-01', endsAt: '2027-12-31',
        endsAtTs: Timestamp.fromDate(new Date('2027-12-31T21:59:59Z')),
        createdAt: FieldValue.serverTimestamp(),
        note: 'القسم الأول — أُنشئ تلقائياً عند ترقية البيانات'
      });
    }
    console.log('created department doc for', DEPT);
  }

  let total = 0;
  for (const col of COLS) {
    const n = await copyCollection(col, null);
    total += n;
    console.log('copied', col, n);
  }
  console.log('total docs copied:', total);

  /* users: deptId لكل حساب، وعلم المالك لحساب رئيسة القسم */
  const users = await db.collection('users').get();
  let u = 0;
  for (const doc of users.docs) {
    const v = doc.data();
    const dd = v.deptId || DEPT;
    const patch = {};
    if (!v.deptId) patch.deptId = DEPT;
    if (v.role === 'head' && dd === DEPT && !v.isSuper) patch.isSuper = true;
    if (Object.keys(patch).length) { if (!DRY) await doc.ref.set(patch, { merge: true }); u++; }
  }
  console.log('users patched:', u, 'of', users.size);

  const after = await deptRef().collection('staff').get();
  console.log('staff in', DEPT + ':', after.size);
  const usersAfter = await db.collection('users').where('deptId', '==', DEPT).get();
  console.log('users in', DEPT + ':', usersAfter.size);
}

main().then(() => process.exit(0)).catch((e) => { console.error('FAILED', e && e.message || e); process.exit(1); });
