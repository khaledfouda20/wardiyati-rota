/* توزيع الشفتات — منطق الواجهة (بدون أي مكتبات) */
(function () {
  'use strict';

  var D = window.ROTA_DATA, H = D.helpers, SH = D.SHIFTS, ORDER = D.ORDER;
  var STORE_KEY = 'nurseRota.v1';

  var MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var DOW = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var WEEK_HEAD = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- الحالة ---------- */
  var auth = null, db = null;
  var DAYS = 'days', SWAPS = 'swaps', STAFF = 'staff', USERS = 'users', NOTIFS = 'notifications';

  /* إشعارات الهاتف: لا شيء يُعرض ولا يُحمَّل قبل ضبط معرّف OneSignal */
  var PUSH = { appId: (window.PUSH_APP_ID || '') };
  var rtdb = null;   /* Realtime Database: حضور فقط، لا بيانات قسم */

  var state = {
    ready: false,
    uid: null,
    me: null,
    role: null,
    perms: {},
    email: null,
    staff: [],
    assistants: [],
    assistDays: {},
    assignments: {},
    dayStatus: {},
    locks: {},
    drafts: [],
    swaps: [],
    wishes: [],
    wishDraft: null,
    wishSeen: undefined,
    view: 'calendar',
    monthIdx: 0,
    adminDay: null,
    adminOpen: null,
    adminQ: '',
    staffQ: '',
    wiz: null,
    notifs: [],
    notifUnsub: null,
    notifUnread: 0,
    wishTab: 'review',
    wishOpen: {},
    penalties: [],
    penUnsub: null,
    penBuilt: false,
    penQ: '',
    penMonth: '',
    penDraft: null,
    cases: [],
    casesLoaded: false,
    casesBusy: false,
    casesError: '',
    casesPainted: false,
    casesBy: '',
    caseTab: 'markaza',
    caseDraft: null
  };

  /* لا يوجد حفظ محلي: كل شيء يُحفظ في قاعدة البيانات على الخادم. */
  function save() { }

  /* ---------- مساعدات ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nurseById(id) {
    if (id === D.HEAD.id) return D.HEAD;
    for (var i = 0; i < D.STAFF.length; i++) if (D.STAFF[i].id === id) return D.STAFF[i];
    var S = D.SUPERVISORS || [];
    for (var j = 0; j < S.length; j++) if (S[j].id === id) return S[j];
    /* مشرف المساعدين ومساعدوه: الاسم من ملف الحساب نفسه */
    var A = D.ASSISTANTS || [];
    for (var a = 0; a < A.length; a++) if (A[a].id === id) return A[a];
    var U = D.ASUPS || [];
    for (var u = 0; u < U.length; u++) if (U[u].id === id) return U[u];
    if (state && state.me === id && state.myName) return { id: id, name: state.myName, job: '' };
    /* الاسم ناقص محلياً — نعرض الكود بدل ادّعاء أن العضو «غير معروف» */
    return { id: id, name: String(id), job: '', missing: true };
  }
  function initials(name) {
    var parts = String(name).trim().split(/\s+/);
    return (parts[0] || '').charAt(0) + (parts[1] ? parts[1].charAt(0) : '');
  }
  /* صورة الحساب محفوظة في سجل الكادر لكل عضو، وتُقرأ منه في الترويسة والمحادثة */
  function photoOf(id) {
    var n = nurseById(id);
    return (n && n.photo) ? n.photo : '';
  }
  function avatarHTML(id, cls) {
    var n = nurseById(id), ph = n && n.photo;
    if (ph) return '<span class="' + cls + '"><img src="' + esc(ph) + '" alt=""></span>';
    return '<span class="' + cls + '">' + esc(initials(n.name)) + '</span>';
  }
  /* أسماء العرض: «إشراف 1» و«عضو 91» تُعرض بصيغة محايدة، والمخزَّن لا يُمس.
     بمجرد إدخال اسم حقيقي يحل هو مكان الصيغة تلقائياً. */
  var AR_D = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664', '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
  function neutralName(name, code) {
    var s = String(name || '');
    var m = s.match(/^\u0645\u0634\u0631\u0641\u0629\s*([0-9]+)$/);
    if (m) {
      var num = m[1].split('').map(function (c) { return AR_D[+c] || c; }).join('');
      return 'إشراف ' + num;
    }
    if (/^\u0645\u0645\u0631\u0636\u0629\s*[0-9]+$/.test(s)) {
      return 'عضو' + (code ? ' ' + code : '');
    }
    return s;
  }

  function dayOf(k) { return state.assignments[k] || H.emptyDay(); }
  function myShiftOn(k, nurseId) {
    var list = (state.me && nurseId === state.me && isAssistRole())
      ? assistShiftsOf(k, nurseId)
      : shiftsOn(k, nurseId);
    return list.length ? list[0] : null;
  }
  function isToday(k) { return k === H.key(D.TODAY.y, D.TODAY.m, D.TODAY.d); }
  function todayKey() { return H.key(D.TODAY.y, D.TODAY.m, D.TODAY.d); }
  function isDraft(k) { return state.drafts.indexOf(k) !== -1; }
  function dowName(k) { return DOW[H.parseKey(k).getDay()]; }
  function fmtLong(k) { var d = H.parseKey(k); return DOW[d.getDay()] + ' ' + d.getDate() + ' ' + MONTH_NAMES[d.getMonth()]; }
  function fmtShort(k) { var d = H.parseKey(k); return d.getDate() + ' ' + MONTH_NAMES[d.getMonth()]; }

  /* ساعة 12: بعد 12 يجي 1 مساءً، وليس 13. تصدير التقويم (.ics) يبقى 24 ساعة. */
  function clock12(hm) {
    var m = /^([0-9]{1,2}):([0-9]{2})/.exec(String(hm == null ? '' : hm).trim());
    if (!m) return String(hm == null ? '' : hm);
    var h = parseInt(m[1], 10), mi = m[2];
    var suf = h < 12 ? 'ص' : 'م';
    var h12 = h % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + mi + ' ' + suf;
  }
  function clock12Date(d) { return d ? clock12(H.pad(d.getHours()) + ':' + H.pad(d.getMinutes())) : ''; }

  /* ---------- النوع ----------
     النوع على وثيقة الكادر (staff) لأنها محمّلة أصلاً لكل مستخدمة، فلا قراءة إضافية.
     لو لم يُحدَّد النوع نستخدم الصيغة المحايدة كما هي اليوم، ولا نخمّنه من الاسم. */
  function genderOf(id) {
    var n = (typeof nurseById === 'function') ? nurseById(id) : null;
    var gd = n && n.gender;
    return (gd === 'm' || gd === 'f') ? gd : '';
  }
  function gsel(id, male, female, neutral) {
    var gd = genderOf(id);
    if (gd === 'm') return male;
    if (gd === 'f') return female;
    return (neutral == null) ? male : neutral;
  }
  function timeLabel(type) {
    var s = SH[type];
    return clock12(s.start) + ' – ' + clock12(s.end);
  }
  function monthInfo() { return D.MONTHS[state.monthIdx]; }
  function monthDays() {
    var mi = monthInfo();
    return H.daysInMonth(mi.y, mi.m);
  }
  function monthKeys() {
    var mi = monthInfo(), n = H.daysInMonth(mi.y, mi.m), out = [];
    for (var d = 1; d <= n; d++) out.push(H.key(mi.y, mi.m, d));
    return out;
  }
  function assignedCount(k) {
    var day = dayOf(k), c = 0;
    for (var i = 0; i < ORDER.length; i++) c += day[ORDER[i]].length;
    return c;
  }
  function requiredCount() { return D.REQUIREMENT.day + D.REQUIREMENT.night; }

  /* سقف الشفت: العدد المطلوب صار حداً أعلى — الشفت المكتمل لا يقبل إضافة.
     صفر في الإعدادات = شفت بلا سقف (Morning و After). */
  function shiftCap(t) { var n = +((D.REQUIREMENT || {})[t] || 0); return n > 0 ? n : 0; }
  function shiftFull(k, t) { var c = shiftCap(t); return c > 0 && (((dayOf(k) || {})[t]) || []).length >= c; }
  function assistCapOf(t) { var n = +((D.ASSIST_CAP || {})[t] || 0); return n > 0 ? n : 0; }

  /* الأيام القادمة اللي لسه فيها مكان في الشفت ده (نفس الشهر) */
  function daysWithRoom(k, t, limit) {
    var out = [], cap = shiftCap(t);
    var start = (k < todayKey()) ? todayKey() : k;
    var mkey = k.slice(0, 7);
    for (var i = 0; i < 62 && out.length < (limit || 6); i++) {
      var kk = shiftKey(start, i);
      if (kk.slice(0, 7) !== mkey) break;
      var cnt = ((dayOf(kk)[t]) || []).length;
      if (!cap || cnt < cap) out.push({ k: kk, n: cnt, cap: cap });
    }
    return out;
  }

  /* إشعار الشفت المكتمل: لا إضافة، والرسالة تقول إن اليوم مكتمل وتطلب يوماً آخر */
  function shiftFullNotice(k, t, count, cap, isAssist) {
    var label = (SH[t] && SH[t].label) || '';
    toast('اليوم مكتمل — ' + label + ' ' + count + ' من ' + cap + ' · زوّد يوم تاني');
    var rows = '';
    if (!isAssist) {
      rows = daysWithRoom(k, t, 6).map(function (a) {
        return '<button type="button" class="pick-row" data-action="full-go-day" data-key="' + a.k + '">' +
          '<span class="pick-main"><span class="pick-t">' + fmtLong(a.k) + '</span>' +
          '<span class="pick-s">' + (a.cap ? (a.n + ' من ' + a.cap + ' — فيه مكان') : 'بلا سقف') + '</span></span>' +
          '<span class="sb-chev">▸</span></button>';
      }).join('');
    }
    var nxt = shiftKey(k, 1);
    openSheet(sheetHead('الشفت مكتمل', fmtLong(k) + ' · ' + label) +
      '<div class="full-note">' +
        '<div class="full-note-t">اليوم مكتمل — ' + label + ' <b class="num">' + count + ' من ' + cap + '</b></div>' +
        '<div class="full-note-s">' + (rows ? 'مفيش إضافة تانية في الشفت ده. دي الأيام اللي لسه فيها مكان:' : 'مفيش إضافة تانية في الشفت ده — ومفيش أيام باقية في الشهر ده، زوّد يوم في الشهر الجاي.') + '</div>' +
      '</div>' +
      (rows ? '<div class="full-days">' + rows + '</div>' : '') +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:10px" data-action="full-go-day" data-key="' + nxt + '">افتح ' + fmtShort(nxt) + ' وزوّد فيه</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="close-sheet">تمام</button>');
  }
  function shiftsOn(k, nurseId) {
    var day = dayOf(k), out = [];
    for (var i = 0; i < ORDER.length; i++) if ((day[ORDER[i]] || []).indexOf(nurseId) !== -1) out.push(ORDER[i]);
    return out;
  }
  /* الشفت الأساسي بيتعرض في الخانة؛ أي شفت تاني لنفس الشخص (صباحي/ضهر مع Long مثلاً)
     كان بيختفي من التوزيعة لأن الصف بيتكرر مرة واحدة بس. بيظهر هنا كشيب صغير. */
  var CODE_OF = { day: 'L', night: 'N', morning: 'M', afternoon: 'A' };
  function extraShiftHTML(k, r) {
    var ts = shiftsOn(k, r.id);
    var shown = {};
    if (r.code === '24') { shown.day = 1; shown.night = 1; }
    else if (CODE_OF.day === r.code) shown.day = 1;
    else if (CODE_OF.night === r.code) shown.night = 1;
    else if (CODE_OF.morning === r.code) shown.morning = 1;
    else if (CODE_OF.afternoon === r.code) shown.afternoon = 1;
    var extra = ts.filter(function (t) { return !shown[t]; });
    if (!extra.length) return '';
    return extra.map(function (t) {
      return '<span class="dist-more c-' + CODE_OF[t] + '" title="' + esc(SH[t].label) + '">' + esc(SH[t].short) + '</span>';
    }).join('');
  }
  /* شفت العضو في شاشته الشخصية. المساعدون ومشرفة المساعدين شفتهم في توزيع المساعدين
     (dists.assist) لا في مصفوفات التمريض، فكان حسابهم يظهر بلا شفتات. */
  function assistShiftsOf(k, id) {
    var rec = (state.assistDays || {})[k] || {};
    var as = rec.assist || rec.ashift || {};
    var out = [];
    if ((as.day || []).indexOf(id) !== -1) out.push('day');
    if ((as.night || []).indexOf(id) !== -1) out.push('night');
    return out;
  }
  function myShiftsOn(k) {
    if (!state.me) return [];
    return isAssistRole() ? assistShiftsOf(k, state.me) : shiftsOn(k, state.me);
  }
  function isDup(k, nurseId) { return shiftsOn(k, nurseId).length > 1; }
  function dupTag(k, nurseId) { return isDup(k, nurseId) ? '<span class="dupm">×2</span>' : ''; }
  function pendingFor(nurseId) {
    return state.swaps.filter(function (s) {
      return s.status === 'pending' && (s.requesterId === nurseId || s.targetId === nurseId);
    });
  }

  /* ---------- عناصر مشتركة ---------- */
  function pill(type, text) {
    return '<span class="pill t-' + type + '">' + (text || SH[type].short) + '</span>';
  }
  function legend() {
    return '<div class="legend3">' +
      ORDER.map(function (t) {
        return '<span class="lg"><span class="lg-r"><i class="dot t-' + t + '"></i>' + SH[t].label + '</span>' +
          '<span class="lg-h num rng">' + clock12(SH[t].start) + '–' + clock12(SH[t].end) + '</span></span>';
      }).join('') + '</div>';
  }
  function demoNote() { return ''; }

  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    document.body.classList.add('toast-on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      el.classList.remove('show');
      document.body.classList.remove('toast-on');
    }, 2200);
  }

  /* ---------- الهيدر ---------- */
  function applyDept() {
    var hu = $('.hdr-unit'); if (hu) hu.textContent = 'قسم التمريض';
    var gu = $('.gate-unit'); if (gu) gu.textContent = 'قسم التمريض';
    document.title = 'عندنا شفت – ' + D.DEPT;
  }

  function renderHeader() {
    applyDept();
    var me = nurseById(state.me);
    $('#whoName').textContent = me.name.split(' ').slice(0, 2).join(' ');
    var whoAv = $('#whoAvatar');
    if (whoAv) {
      if (me.photo) whoAv.innerHTML = '<img src="' + esc(me.photo) + '" alt="">';
      else whoAv.textContent = initials(me.name);
    }
    var nb = $('#notifBadge');
    if (nb) {
      nb.hidden = !(state.notifUnread > 0);
      nb.textContent = state.notifUnread > 99 ? '99+' : state.notifUnread;
    }
    var notifButton = $('[data-action="open-notifs"]');
    if (notifButton) {
      var notifLabel = state.notifUnread > 0
        ? 'التنبيهات، ' + state.notifUnread + ' غير مقروء'
        : 'التنبيهات';
      notifButton.setAttribute('aria-label', notifLabel);
      notifButton.setAttribute('title', notifLabel);
    }
    var mi = monthInfo();
    $('#monthLabel').textContent = MONTH_NAMES[mi.m - 1] + ' ' + mi.y;
    var drafts = state.drafts.length;
    var sub = $('#monthSub');
    if (drafts) {
      sub.textContent = drafts + (drafts === 1 ? ' يوم قيد التعديل' : ' أيام قيد التعديل');
    } else {
      sub.textContent = 'التوزيع معتمد ومنشور';
    }
    $('[data-action="month-prev"]').disabled = state.monthIdx === 0;
    $('[data-action="month-next"]').disabled = state.monthIdx === D.MONTHS.length - 1;

    var badge = $('#swapBadge');
    var mine = pendingFor(state.me);
    if (badge) { badge.hidden = mine.length === 0; badge.textContent = mine.length; }

    var wb = $('#wishBadge');
    if (wb) {
      var pc = (state.wishes || []).filter(function (w) { return w.status === 'pending'; }).length;
      var show = (state.role === 'head' || state.role === 'supervisor') && pc > 0;
      wb.hidden = !show;
      wb.textContent = pc;
    }
    var wl = $('#wishTabLbl');
    if (wl) wl.textContent = (state.role === 'head' || state.role === 'supervisor') ? 'الرغبات' : 'رغباتي';
  }

  /* ---------- تقويمي ---------- */
  /* ---------- قفل الأيام المنتهية ---------- */
  function lockRec(k) { return state.locks[k] || null; }
  function isLocked(k) {
    if (!(k < todayKey())) return false;
    var r = lockRec(k);
    return !(r && r.locked === false);
  }
  function lockNote(k) {
    var r = lockRec(k);
    if (r && r.locked === false && r.unlockedByName) {
      return 'مفتوح للتعديل: ' + r.unlockedByName;
    }
    return '';
  }
  function lockBanner(k) {
    if (!isLocked(k)) {
      var n = lockNote(k);
      return n ? '<div class="lock-note">' + esc(n) + '</div>' : '';
    }
    return '<div class="lock-banner">🔒 يوم منتهٍ — للقراءة فقط. لا يمكن تعديل الشفتات أو الرغبات أو التبديلات في هذا اليوم.</div>';
  }
  function guardLocked(k) {
    if (!isLocked(k)) return true;
    toast('هذا اليوم منتهٍ ولا يمكن تعديله');
    return false;
  }


  function calStampNow() {
    var list = myShiftsForExport().map(function (s) { return s.dateKey + ':' + s.start + '-' + s.end + (s.overnight ? 'N' : ''); });
    return list.join('|');
  }
  function calLeadValue() {
    var el = document.getElementById('calLeadInline');
    return el ? el.value : (localStorage.getItem('wd_callead') || '2');
  }
  function calCard() {
    var stamp = calStampNow();
    var saved = localStorage.getItem('wd_calstamp_' + state.me) || '';
    var changed = !!saved && saved !== stamp;
    var leads = [['1', 'قبل ساعة'], ['2', 'قبل ساعتين'], ['4', 'قبل 4 ساعات'], ['12', 'قبل 12 ساعة'], ['24', 'قبل يوم']];
    var cur = localStorage.getItem('wd_callead') || '2';
    var opts = leads.map(function (l) {
      return '<option value="' + l[0] + '"' + (l[0] === cur ? ' selected' : '') + '>' + l[1] + '</option>';
    }).join('');
    var badge = changed
      ? '<div class="small" style="color:#b45309;font-weight:800;margin-bottom:2px">تغيّرت الشفتات — يُرجى تحديث التقويم</div>'
      : '';
    return '<div class="card card-tight" style="margin-top:10px">' +
      '<div class="sec-head" style="margin-bottom:6px"><span class="sec-title">إضافة شفتاتي إلى التقويم</span>' +
      '<span class="sec-note">ملف واحد يُحدّث نفس الشفتات</span></div>' +
      badge +
      '<div class="small muted" style="margin-bottom:8px">يُفتح الملف على الهاتف مرة واحدة، ويُنبّه قبل كل شفت. عند تغيير أي شفت يُنزَّل الملف مرة أخرى.</div>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
        '<label class="small muted" style="flex:0 0 auto">التنبيه</label>' +
        '<select class="gate-in" id="calLeadInline" style="flex:1;min-width:0">' + opts + '</select>' +
        '<button type="button" class="btn btn-primary" style="flex:0 0 auto;padding:0 14px" data-action="cal-add">إضافة شفتاتي إلى التقويم</button>' +
      '</div>' +
      '</div>';
  }

  /* ---------- التوزيعة اليومية: الغرف أولاً ---------- */
  var DIST_CASES = ['1401','1402','1403','1404','1405','1406','1407','1408','1409','1410',
                    '1411','1412','1413','1414','1415','1416','1417','1418','1419','1420',
                    'لينك','علاجات','متوسطة'];
  var DIST_TASKS = ['لينك','علاجات','متوسطة'];
  /* القائمة الوحيدة: أضف رقم غرفة هنا فقط وتظهر في كل الشاشات */
  var DIST_ROOMS = DIST_CASES.filter(function (c) { return /^14\d\d$/.test(c); });
  var SLOT_LIST = DIST_ROOMS.concat(DIST_TASKS);
  function isTaskSlot(s) { return DIST_TASKS.indexOf(s) >= 0; }
  /* متوسطة تاخد لحد ٣ أشخاص. أي غرفة (1401–1420) ولينك وعلاجات لعضو واحد بس. */
  var MULTI_SLOT = 'متوسطة';
  var MULTI_CAP = 3;
  function isMultiSlot(s) { return s === MULTI_SLOT; }
  function slotNurses(rec) {
    rec = rec || {};
    if (Object.prototype.toString.call(rec.nurses) === '[object Array]') return rec.nurses.filter(Boolean);
    return rec.nurse ? [rec.nurse] : [];
  }
  function slotRecOf(list, cur) {
    cur = cur || {};
    var arr = (list || []).filter(Boolean);
    /* كل الحقول تُكتب صريحة: Firestore بيدمج الخرائط المتداخلة في set({merge:true})،
       فلو سيبنا مفتاح قديم زي nurses هي continent ويرجع الاسم اللي اتشال. */
    return { nurse: arr.length ? arr[0] : '', nurses: arr.slice(), from: cur.from || '', task: !!cur.task };
  }
  function emptySlotRec(task) { return { nurse: '', nurses: [], from: '', task: !!task }; }
  function slotHas(rec, id) { return !!id && slotNurses(rec).indexOf(id) >= 0; }

  /* ---------- الغياب: لحد ٥ أشخاص في اليوم، ويُعرض بالأحمر ---------- */
  var ABSENT_CAP = 5;
  function canEditDist(k) { return canDist() && k >= todayKey(); }
  function absentList(k) {
    if (state.dist && state.distKey === k && state.dist.absent) return state.dist.absent.slice();
    return [];
  }
  function isAbsent(k, id) { return !!id && absentList(k).indexOf(id) >= 0; }
  function saveAbsent(k, list) {
    return db.collection('dists').doc(k).set({ absent: list.slice() }, { merge: true }).then(function () {
      if (state.dist && state.distKey === k) state.dist.absent = list.slice();
      return list;
    });
  }
  /* تسجيل/إلغاء غياب شخص: غرفته تتفضّى لحد تاني، والحد ٥ في اليوم */
  function toggleAbsent(k, id) {
    if (!id) return Promise.resolve();
    if (!canEditDist(k)) { toast('تسجيل الغياب لإدارة التمريض والإشراف'); return Promise.resolve(); }
    if (isLocked(k)) { toast('يوم منتهٍ — لا يمكن التعديل فيه'); return Promise.resolve(); }
    var list = absentList(k);
    var i = list.indexOf(id);
    var nm = distNurseName(id).split(' ').slice(0, 2).join(' ');
    if (i >= 0) {
      list.splice(i, 1);
      return saveAbsent(k, list).then(function () {
        renderDist(); if (state.view === 'home') render();
        toast('أُلغي تسجيل غياب ' + nm);
      }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
    }
    if (list.length >= ABSENT_CAP) {
      toast('الغياب مسجّل لـ ' + ABSENT_CAP + ' أشخاص النهاردة — ده الحد الأقصى');
      return Promise.resolve();
    }
    list.push(id);
    return saveAbsent(k, list).then(function () {
      /* الغايب مكانه يفضى عشان حد تاني ياخده */
      return clearDistOf(id, k);
    }).then(function () {
      return loadDist();
    }).then(function () {
      renderDist(); if (state.view === 'home') render();
      toast('سُجّل غياب ' + nm + ' — مكانه اتفضّى');
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  function openAbsentSheet(k) {
    var rows = distRows(k);
    var list = absentList(k);
    var editable = canEditDist(k);
    var body = rows.map(function (r) {
      var on = list.indexOf(r.id) >= 0;
      return '<button type="button" class="pick-row' + (on ? ' absent-on' : '') + '"' +
        (editable ? ' data-action="absent-toggle" data-key="' + esc(k) + '" data-nurse="' + esc(r.id) + '"' : ' disabled') + '>' +
        '<span class="pick-main"><span class="pick-t">' + esc(distNurseName(r.id)) + '</span>' +
        '<span class="pick-s">' + esc(r.code) + (on ? ' · غايب — مكانه اتفضّى' : ' · مسجّل على الشفت') + '</span></span>' +
        (on ? '<span class="an-x absent-x" aria-hidden="true">✕</span>' : '') + '</button>';
    }).join('');
    openSheet(sheetHead('غياب اليوم', fmtLong(k) + ' · ' + list.length + ' من ' + ABSENT_CAP) +
      '<div class="small muted" style="margin-bottom:8px">لحد ' + ABSENT_CAP + ' أشخاص في اليوم. اللي يتسجّل غايب مكانه يفضى عشان حد تاني ياخده، واسمه يظهر أحمر في التوزيعة.</div>' +
      (list.length >= ABSENT_CAP ? '<div class="an-full-note absent-note" style="margin-bottom:8px">الغياب مكتمل (' + ABSENT_CAP + ' من ' + ABSENT_CAP + ') — شيل حد الأول لو عايز تضيف.</div>' : '') +
      (body || '<div class="dist-empty">لا يوجد أحد على شفتات هذا اليوم.</div>') +
      (editable ? '' : '<div class="small muted" style="margin-top:8px">تسجيل الغياب لإدارة التمريض والإشراف.</div>'));
  }

  /* ---------- الإذن: ٣ في الشهر للشخص الواحد ---------- */
  var PERMIT_CAP = 3;
  function permitMonthOf(k) { return String(k || '').slice(0, 7); }
  function permitsOf(nurseId, mk) {
    return (state.permits || []).filter(function (p) {
      return p && p.nurseId === nurseId && permitMonthOf(p.dateKey) === mk;
    }).sort(function (a, b) { return a.dateKey < b.dateKey ? 1 : -1; });
  }
  function permitCount(nurseId, mk) { return permitsOf(nurseId, mk).length; }
  function canPermit() { return state.role === 'head' || state.role === 'supervisor'; }
  function loadPermits(mk) {
    if (!mk) return;
    if (state.permitsMonth === mk && state.permitsLoaded) return;
    state.permitsMonth = mk;
    state.permitsLoaded = true;
    var q = canPermit()
      ? db.collection('permits').where('month', '==', mk).limit(300)
      : db.collection('permits').where('nurseId', '==', state.me).limit(50);
    q.get().then(function (snap) {
      var out = [];
      snap.forEach(function (d) { var v = d.data() || {}; v.id = d.id; out.push(v); });
      if (!canPermit()) {
        out = out.filter(function (p) { return permitMonthOf(p.dateKey) === mk; });
      }
      state.permits = out;
      if (state.view === 'dist') renderDist();
    }).catch(function (e) {
      state.permitsLoaded = false;
      if (window.console) console.error(e);
    });
  }
  function addPermit(nurseId, k) {
    var mk = permitMonthOf(k);
    if (!canPermit()) { toast('تسجيل الإذن لإدارة التمريض والإشراف'); return Promise.resolve(); }
    if (isLocked(k)) { toast('يوم منتهٍ — لا يمكن التعديل فيه'); return Promise.resolve(); }
    var have = permitCount(nurseId, mk);
    var nm = distNurseName(nurseId).split(' ').slice(0, 2).join(' ');
    if (have >= PERMIT_CAP) {
      toast(nm + ' خد الإذونات التلاتة بتوع الشهر ده (' + PERMIT_CAP + ' من ' + PERMIT_CAP + ') — مش هينفع نضيف رابع');
      return Promise.resolve();
    }
    var who = nurseById(state.me) || {};
    var doc = {
      nurseId: nurseId, dateKey: k, month: mk,
      at: nowTs(), by: state.me, byName: who.name || ''
    };
    return db.collection('permits').add(doc).then(function (ref) {
      state.permits = (state.permits || []).concat([Object.assign({ id: ref.id }, doc)]);
      logChange('permit', 'إذن ' + k + ' — ' + distNurseName(nurseId) + ' (' + (have + 1) + ' من ' + PERMIT_CAP + ')', { day: k });
      renderDist();
      toast('سُجّل إذن ' + nm + ' — ' + (have + 1) + ' من ' + PERMIT_CAP + ' الشهر ده');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast(e && e.code === 'permission-denied' ? 'مش مسموح بتسجيل الإذن' : 'تعذّر الحفظ');
    });
  }
  function removePermit(id, nurseId, k) {
    if (!canPermit()) return Promise.resolve();
    return db.collection('permits').doc(id).delete().then(function () {
      state.permits = (state.permits || []).filter(function (p) { return p.id !== id; });
      logChange('permit', 'حذف إذن ' + (k || '') + ' — ' + distNurseName(nurseId), { day: k || '' });
      renderDist();
      toast('اتحذف الإذن');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر الحذف');
    });
  }
  function openPermitSheet(nurseId, k) {
    var mk = permitMonthOf(k);
    var list = permitsOf(nurseId, mk);
    var nm = distNurseName(nurseId).split(' ').slice(0, 2).join(' ');
    var full = list.length >= PERMIT_CAP;
    var rows = list.map(function (p) {
      return '<div class="pick-row permit-row">' +
        '<span class="pick-main"><span class="pick-t">' + esc(fmtShort(p.dateKey)) + '</span>' +
        '<span class="pick-s">' + esc(p.byName || '') + '</span></span>' +
        '<button type="button" class="btn btn-ghost" style="min-height:32px;padding:0 10px;font-size:11.5px" data-action="permit-del" data-id="' + esc(p.id) + '" data-nurse="' + esc(nurseId) + '" data-key="' + esc(k) + '">حذف</button>' +
        '</div>';
    }).join('');
    openSheet(sheetHead('إذن · ' + nm, fmtShort(k) + ' · الشهر ' + mk) +
      '<div class="permit-head"><span class="permit-big num">' + list.length + '</span>' +
        '<span class="permit-of">من <span class="num">' + PERMIT_CAP + '</span> إذونات الشهر</span></div>' +
      (full
        ? '<div class="permit-full">' + esc(nm) + ' خد الإذونات التلاتة بتوع الشهر ده (' + PERMIT_CAP + ' من ' + PERMIT_CAP + '). لو لازم تضيف، احذف إذن قديم الأول.</div>'
        : '<button type="button" class="btn btn-primary btn-block" style="margin:8px 0 10px" data-action="permit-add" data-nurse="' + esc(nurseId) + '" data-key="' + esc(k) + '">تسجيل إذن يوم ' + esc(fmtShort(k)) + '</button>') +
      (rows || '<div class="dist-empty">مفيش إذونات مسجّلة الشهر ده.</div>'));
  }

  /* ---------- النايت: مين بيستلم منه حالات اللونج ---------- */
  function nightFromOf(k, id) {
    if (!id) return '';
    if (state.dist && state.distKey === k && state.dist.nightFrom) return state.dist.nightFrom[id] || '';
    return '';
  }
  function isNightOnlyRow(r) { return !!r && r.code === 'N'; }
  function longRowsOf(k) {
    return distRows(k).filter(function (r) { return r.code === 'L' || r.code === '24'; });
  }
  function saveNightFrom(k, nightId, longId) {
    var cur = {};
    Object.keys((state.dist && state.dist.nightFrom) || {}).forEach(function (x) { cur[x] = state.dist.nightFrom[x]; });
    /* set({merge:true}) بيدمج الخرائط، فالإلغاء لازم FieldValue.delete() مش حذف المفتاح */
    if (longId) cur[nightId] = longId;
    else if (cur[nightId]) cur[nightId] = firebase.firestore.FieldValue.delete();
    else delete cur[nightId];
    return db.collection('dists').doc(k).set({ nightFrom: cur }, { merge: true }).then(function () {
      if (state.dist && state.distKey === k) state.dist.nightFrom = cur;
      logChange('dist', 'توزيعة ' + k + ' — ' + distNurseName(nightId) + ' يستلم من ' + (longId ? distNurseName(longId) : 'لا أحد'), { day: k });
      renderDist(); if (state.view === 'home') render();
      toast(longId ? 'حفظ: ' + distNurseName(nightId).split(' ').slice(0, 2).join(' ') + ' يستلم من ' + distNurseName(longId).split(' ').slice(0, 2).join(' ') : 'اتلغى الاستلام');
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  function openNightFromSheet(k, id) {
    var longs = longRowsOf(k);
    var cur = nightFromOf(k, id);
    var editable = canEditDist(k);
    var body = longs.map(function (r) {
      var on = r.id === cur;
      return '<button type="button" class="pick-row' + (on ? ' on' : '') + '"' +
        (editable ? ' data-action="nightfrom-set" data-key="' + esc(k) + '" data-nurse="' + esc(id) + '" data-long="' + esc(r.id) + '"' : ' disabled') + '>' +
        '<span class="pick-main"><span class="pick-t">' + esc(distNurseName(r.id)) + '</span>' +
        '<span class="pick-s">' + esc(r.code) + (on ? ' · بيستلم منه دلوقتي' : ' · على اللونج') + '</span></span></button>';
    }).join('');
    openSheet(sheetHead('يستلم من', distNurseName(id) + ' · ' + fmtLong(k)) +
      '<div class="small muted" style="margin-bottom:8px">اختار من اللي على اللونج النهاردة — ' + esc(String(distNurseName(id)).split(' ').slice(0, 2).join(' ')) + ' يستلم حالاته لما يمشي من اللونج. النايت مالوش غرف لوحده.</div>' +
      (body || '<div class="dist-empty" style="margin-bottom:8px">مفيش حد على اللونج في اليوم ده.</div>') +
      (cur ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:10px" data-action="nightfrom-set" data-key="' + esc(k) + '" data-nurse="' + esc(id) + '" data-long="">إلغاء الاستلام</button>' : '') +
      (editable ? '' : '<div class="small muted" style="margin-top:8px">الاختيار لرئيس التمريض والمشرف.</div>'));
  }

  function distKey() {
    if (!state.distDate) state.distDate = todayKey();
    return state.distDate;
  }
  function distRows(k) {
    var out = [], seen = {};
    var day = (state.assignments[k] && state.assignments[k].day) || [];
    var night = (state.assignments[k] && state.assignments[k].night) || [];
    var morning = (state.assignments[k] && state.assignments[k].morning) || [];
    var afternoon = (state.assignments[k] && state.assignments[k].afternoon) || [];
    /* ناحية النهار الأول: Long و24 ثم صباحي وضهر، والنايت لوحده آخر التوزيعة */
    day.forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      out.push({ id: id, code: night.indexOf(id) >= 0 ? '24' : 'L' });
    });
    morning.forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      out.push({ id: id, code: 'M' });
    });
    afternoon.forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      out.push({ id: id, code: 'A' });
    });
    night.forEach(function (id) {
      if (seen[id]) return; seen[id] = 1;
      out.push({ id: id, code: 'N' });
    });
    return out;
  }
  function shiftKey(k, delta) {
    var p = String(k).split('-');
    var dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    dt.setUTCDate(dt.getUTCDate() + delta);
    var m = String(dt.getUTCMonth() + 1), d = String(dt.getUTCDate());
    return dt.getUTCFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (d.length < 2 ? '0' + d : d);
  }
  function loadDist() {
    var k = distKey();
    /* لا تتركي الشاشة فارغة أثناء القراءة: بطاقة تاريخ مع سطر تحميل فوراً. */
    var box = $('#view-dist');
    if (box && (!state.dist || state.distKey !== k)) {
      box.innerHTML = '<div class="dist-wrap"><div class="dist-date">' +
        '<div class="dist-date-mid"><div class="dist-date-t">' + esc(fmtLong(k)) + '</div>' +
        '<div class="dist-date-s">جارٍ تحميل التوزيعة…</div></div></div></div>';
    }
    state.distKey = k;
    return db.collection('dists').doc(k).get().then(function (d) {
      var data = (d.exists && d.data()) || {};
      /* مفيش ترحيل خالص: كل يوم بيفتح على اللي مخزّن فيه بس. */
      state.dist = { rooms: data.rooms || {}, tasks: data.tasks || {}, absent: (data.absent || []).slice(),
        nightFrom: data.nightFrom || {}, carried: false, carriedFrom: '', assist: data.assist || {} };
      renderDist();
    }).catch(function (e) { if (window.console) console.error(e); renderDist(); });
  }
  function distNurseName(id) {
    if (!id) return '';
    var n = nurseById(id);
    return n ? n.name : id;
  }
  function distCodeOf(id) {
    var k = distKey();
    var a = state.assignments[k] || {};
    var d = (a.day || []).indexOf(id) >= 0, n = (a.night || []).indexOf(id) >= 0;
    if (d && n) return '24';
    if (d) return 'L';
    if (n) return 'N';
    return '';
  }
  /* عضو الطاقم يرى توزيعته وحده: شفتها ومكانها، ولا شيء عن غيرها. */
  /* ---------- مساعدو التمريض: الإسناد ----------
     العدد في D.ASSIST_CAP وأسماء المواضع في D.ASSIST_SLOT_LABELS: تغيير التقسيم بيانات، لا كود. */
  function assistName(id) {
    var list = (D.ASSISTANTS || []).concat(D.ASUPS || []);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return id || '';
  }
  /* من يمكن إسناده على شفت المساعدين: المساعدون ومشرفتهم */
  function assistPool() { return (D.ASSISTANTS || []).concat(D.ASUPS || []); }
  /* مساعدو يوم بعينه: يوم التوزيعة المفتوح، وإلا خريطة الشهر المحمّلة للشارت */
  function assistMapOf(k) {
    var rec = (state.assistDays || {})[k];
    if (rec && rec.assist) return rec.assist;
    if (state.dist && state.distKey === k && state.dist.assist) return state.dist.assist;
    return {};
  }
  function assistOf(k, t) {
    var a = assistMapOf(k);
    return (a[t] || []).filter(Boolean);
  }
  function canEditAssist() { return state.role === 'asup' || state.role === 'supervisor' || state.role === 'head'; }
  function assistCardHTML(k, editable) {
    var cap = D.ASSIST_CAP || {};
    var out = '<div class="card assist-card"><div class="sec-head"><span class="sec-title">مساعدو التمريض</span>' +
      '<span class="sec-note">' + (editable ? 'إسناد مشرف المساعدين' : 'للقراءة فقط') + '</span></div>';
    (D.ASSIST_SHIFTS || []).forEach(function (t) {
      var ids = assistOf(k, t), need = cap[t] || 0, slots = '';
      for (var i = 0; i < need; i++) {
        var id = ids[i] || '';
        slots += '<div class="aslot' + (id ? ' on' : '') + '"' +
          (editable ? ' data-action="assist-slot" data-key="' + esc(k) + '" data-type="' + t + '" data-id="' + esc(id) + '" role="button" tabindex="0"' : '') + '>' +
          '<span class="aslot-slot">' + esc(D.assistSlotLabel(t, i)) + '</span>' +
          '<span class="aslot-name">' + (id ? esc(assistName(id)) : '—') + '</span></div>';
      }
      out += '<div class="assist-block"><div class="assist-head">' +
        '<span class="pill t-' + t + '" style="width:26px;flex:0 0 26px">' + SH[t].short + '</span>' +
        '<span class="assist-t">' + SH[t].label + '</span>' +
        '<span class="assist-n num">' + ids.length + ' / ' + need + '</span></div>' +
        '<div class="assist-slots">' + slots + '</div></div>';
    });
    return out + '</div>';
  }
  function openAssistSheet(k, t, curId) {
    var ids = assistOf(k, t);
    var body = '';
    if (curId) {
      body += '<button type="button" class="btn btn-ghost btn-block" style="margin-bottom:8px" data-action="assist-remove" data-key="' + k + '" data-type="' + t + '" data-id="' + esc(curId) + '">إزالة من هذا الشفت</button>';
    }
    body += '<div class="gate-lbl">' + (curId ? 'تبديل المساعد' : 'اختيار مساعد') + '</div>' +
      assistPool().map(function (a) {
        var taken = ids.indexOf(a.id) >= 0 && a.id !== curId;
        return '<button type="button" class="pick-row' + (taken ? ' off' : '') + '"' + (taken ? ' disabled' : '') +
          ' data-action="assist-set" data-key="' + k + '" data-type="' + t + '" data-id="' + esc(a.id) + '"' +
          (curId ? ' data-cur="' + esc(curId) + '"' : '') + '>' +
          '<span class="pick-main"><span class="pick-t">' + esc(a.name) + '</span>' +
          '<span class="pick-s num">' + esc(a.code || a.id) + '</span></span></button>';
      }).join('');
    openSheet(sheetHead('مساعدو التمريض', fmtLong(k) + ' · ' + SH[t].label) + body);
  }
  function writeAssist(k, t, ids) {
    var cur = assistMapOf(k) || {};
    var next = { day: (cur.day || []).slice(), night: (cur.night || []).slice() };
    next[t] = ids;
    return db.collection('dists').doc(k).set({ assist: next }, { merge: true }).then(function () {
      if (state.dist && state.distKey === k) {
        if (!state.dist.assist) state.dist.assist = {};
        state.dist.assist = next;
      }
      if (state.assistDays && state.assistDays[k]) state.assistDays[k].assist = next;
      else if (state.assistDays) state.assistDays[k] = { assist: next };
      renderDist();
      if (state.view === 'home') render();
      toast('حُفظ إسناد المساعدين');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر الحفظ');
    });
  }
  function saveAssistSlot(k, t, id, cur) {
    var ids = assistOf(k, t).slice();
    if (cur) { var i = ids.indexOf(cur); if (i >= 0) ids.splice(i, 1); }
    if (id && ids.indexOf(id) < 0) ids.push(id);
    writeAssist(k, t, ids);
  }
  /* شارت المساعدين: نفس شكل شارت الشهر، عمود لكل يوم بعدد المساعدين مقابل المطلوب */
  function assistNeed() {
    var n = 0;
    (D.ASSIST_SHIFTS || []).forEach(function (t) { n += (D.ASSIST_CAP || {})[t] || 0; });
    return n;
  }
  function assistShiftGroup(t, tk, mi, mdays) {
    var req = (D.ASSIST_CAP || {})[t] || 0;
    var label = SH[t].label;
    var bars = '', met = 0, shortN = 0, overN = 0, worst = null;
    for (var d = 1; d <= mdays; d++) {
      var k = H.key(mi.y, mi.m, d);
      var n = assistOf(k, t).length;
      var ok = req > 0 && n >= req;
      if (req > 0 && n === req) met++; else if (req > 0 && n > req) overN++; else shortN++;
      if (!worst || n < worst.n) worst = { d: d, n: n };
      var miss = Math.max(0, req - n);
      bars += '<button type="button" class="mcol' + (req > 0 && n > req ? ' over' : (req > 0 && n === req ? ' met' : ' short')) + (k === tk ? ' t-today' : '') +
        '" data-action="' + (state.role === 'asup' ? 'assist-day' : 'open-day') + '" data-key="' + k + '" aria-label="' + fmtLong(k) + ' — ' + label + ' — ' + n + ' من ' + req +
        (miss ? ' — فاضل ' + miss : '') + '">' +
        '<span class="mcol-plot"><span class="mcol-v">' +
          '<span class="mcol-n num">' + n + '</span>' +
          '<span class="mbar-fill" style="height:' + (n > 0 ? Math.max(2, Math.round((req ? Math.min(1, n / req) : 0) * 44)) : 0) + 'px"></span>' +
        '</span></span>' +
        '<span class="mcol-d num">' + d + '</span>' +
        '</button>';
    }
    return '<div class="mgrp">' +
      '<div class="mhead"><span class="pill t-' + t + '" style="width:24px;flex:0 0 24px;font-size:11px">' + SH[t].short + '</span>' +
      '<span class="mhead-t">' + label + '</span>' +
      '<span class="mhead-n">المطلوب <b class="num">' + req + '</b></span></div>' +
      '<div class="mwrap"><div class="mscroll"><div class="mtrack" style="width:' + (mdays * 46 + (mdays - 1) * 2) + 'px">' +
        '<div class="mchart">' + bars + '</div></div></div></div>' +
      '<div class="msum"><b class="num">' + met + '</b> مكتمل · <b class="num">' + shortN + '</b> ناقص</div></div>';
  }
  function assistMonthChart() {
    var tk = todayKey(), mi = monthInfo(), mdays = monthDays();
    var groups = '';
    (D.ASSIST_SHIFTS || []).forEach(function (t) { groups += assistShiftGroup(t, tk, mi, mdays); });
    return '<div class="card" id="assistChart"><div class="sec-head"><span class="sec-title">مساعدو التمريض</span>' +
      '<span class="sec-note"><span class="mscroll-hint">اسحب ←</span> · لكل شفت على حدة</span></div>' +
      groups + '</div>';
  }
  /* اشتراك شهر واحد على توزيعات المساعدين — للشارت فقط.
     يشتغل لمسؤول المساعدين والمساعدين ورئيس التمريض والمشرفين بس:
     التمريض العادي مش بيعرض لهم أي حاجة من توزيع المساعدين، فالاشتراك كان قرايات على الفاضي. */
  var assistSub = { unsub: null, from: '' };
  function assistMonthWanted() {
    var r = state.role;
    return r === 'asup' || r === 'assistant' || r === 'head' || r === 'supervisor';
  }
  function subscribeAssistMonth(force) {
    if (!assistMonthWanted()) {
      if (assistSub.unsub) { try { assistSub.unsub(); } catch (e0) { } assistSub.unsub = null; }
      assistSub.from = '';
      return;
    }
    var mi = monthInfo(), mdays = monthDays();
    var from = H.key(mi.y, mi.m, 1), to = H.key(mi.y, mi.m, mdays);
    if (!force && assistSub.unsub && assistSub.from === from) return;
    if (assistSub.unsub) { try { assistSub.unsub(); } catch (e) { } assistSub.unsub = null; }
    assistSub.from = from;
    try {
      assistSub.unsub = db.collection('dists')
        .where(firebase.firestore.FieldPath.documentId(), '>=', from)
        .where(firebase.firestore.FieldPath.documentId(), '<=', to)
        .onSnapshot(function (snap) {
          var map = {};
          snap.forEach(function (doc) {
            var v = doc.data() || {};
            map[doc.id] = { assist: v.assist || {} };
          });
          state.assistDays = map;
          if (state.view === 'home' || state.view === 'dist') render();
        }, function (e) { if (window.console) console.error(e); });
    } catch (e) { if (window.console) console.error(e); }
  }
  function renderDistMine(k) {
    var el = document.getElementById('view-dist');
    if (!el) return;
    var rooms = (state.dist && state.dist.rooms) || {};
    var tasks = (state.dist && state.dist.tasks) || {};
    var types = myShiftsOn(k);
    var places = [];
    SLOT_LIST.forEach(function (slot) {
      var rc = rooms[slot] || {};
      if (slotHas(rc, state.me)) places.push({ label: slot, task: isTaskSlot(slot) });
    });
    /* المساعدون ومشرفتهم: مكانهم موضعهم في توزيع المساعدين، لا غرفة في توزيع التمريض */
    if (isAssistRole()) {
      (D.ASSIST_SHIFTS || []).forEach(function (t) {
        var i = assistOf(k, t).indexOf(state.me);
        if (i >= 0) places.push({ label: D.assistSlotLabel(t, i) + ' · ' + SH[t].label, task: true });
      });
    }
    (tasks[state.me] || []).forEach(function (c) {
      if (SLOT_LIST.indexOf(c) < 0) places.push({ label: c, task: true });
    });
    /* اللي على النايت: بيشوف بيستلم من مين على اللونج */
    var myRow = distRows(k).filter(function (r) { return r.id === state.me; })[0];
    if (isNightOnlyRow(myRow)) {
      var nfMe = nightFromOf(k, state.me);
      places.push({ label: 'يستلم من: ' + (nfMe ? distNurseName(nfMe) : 'لسه مش محدَّد'), task: false });
    }
    var shiftHTML = types.length
      ? types.map(function (t) {
          var pend = pendingCancelFor(k, t);
          return '<div class="pick-row" style="cursor:default">' +
            '<span class="pill t-' + t + '" style="width:26px;flex:0 0 26px">' + SH[t].short + '</span>' +
            '<span class="pick-main"><span class="pick-t">' + SH[t].label + '</span>' +
            '<span class="pick-s"><span class="num rng">' + timeLabel(t) + '</span>' +
            (SH[t].overnight ? ' · حتى صباح اليوم التالي' : '') + '</span></span>' +
            (pend
              ? '<span class="cancel-mark">بانتظار موافقة الإلغاء</span>'
              : (isAssistRole() ? '' : '<button type="button" class="cancel-mini" data-action="cancel-ask" data-key="' + k + '" data-type="' + t + '">طلب إلغاء</button>')) +
            '</div>';
        }).join('')
      : '<div class="dist-empty">لا يوجد شفت لك في هذا اليوم — تظهر هنا بعد نشر التوزيع.</div>';
    var placeHTML = places.length
      ? places.map(function (p) {
          return '<span class="case-pill ' + (p.task ? 'task' : 'room') + '">' + esc(p.label) + '</span>';
        }).join('')
      : '<div class="dist-empty">لم تُحدَّد لك غرفة أو مهمة بعد.</div>';
    var absentMe = (state.dist && (state.dist.absent || []).indexOf(state.me) >= 0);

    /* التوزيعة كاملة للقراءة فقط: الغرف، المهام، النايت، الغياب — بلا أي زرار تعديل */
    var roTile = function (slot) {
      var list = slotNurses(rooms[slot]);
      var names = list.map(function (id) { return distNurseName(id).split(' ').slice(0, 2).join(' '); }).join('، ');
      var mine = list.indexOf(state.me) >= 0;
      return '<div class="ro-tile' + (list.length ? ' on' : '') + (mine ? ' mine' : '') + '">' +
        '<span class="ro-room num">' + esc(slot) + '</span>' +
        '<span class="ro-name">' + (names ? esc(names) : '—') + '</span>' +
        (list.length > 1 ? '<span class="ro-count num">' + list.length + '</span>' : '') +
        '</div>';
    };
    var absList = absentList(k);
    var absHTML = absList.length
      ? absList.map(function (id) {
          return '<span class="abs-chip">' + esc(distNurseName(id).split(' ').slice(0, 2).join(' ')) + '</span>';
        }).join('')
      : '<span class="ro-none">مفيش غياب مسجّل النهاردة</span>';
    var nightRows = distRows(k).filter(function (r) { return isNightOnlyRow(r); });
    var nightHTML = nightRows.length
      ? nightRows.map(function (r) {
          var nf = nightFromOf(k, r.id);
          var mineN = r.id === state.me;
          return '<div class="ro-tile ro-night' + (mineN ? ' mine' : '') + '">' +
            '<span class="ro-name ro-who">' + esc(distNurseName(r.id).split(' ').slice(0, 2).join(' ')) + '</span>' +
            '<span class="ro-arrow">يستلم من</span>' +
            '<span class="ro-name ro-from">' + (nf ? esc(distNurseName(nf).split(' ').slice(0, 2).join(' ')) : '—') + '</span>' +
            '</div>';
        }).join('')
      : '<span class="ro-none">مفيش حد على النايت النهاردة</span>';
    var filledRooms = DIST_ROOMS.filter(function (r) { return slotNurses(rooms[r]).length; }).length;

    el.innerHTML = '<div class="dist-wrap">' +
      (absentMe ? '<div class="card absent-banner"><b>أنت مسجّل غايب النهاردة</b>' +
        '<span>مكانك اتفضّى لحد تاني. لو ده مش صح كلّم الإشراف.</span></div>' : '') +
      '<div class="dist-date">' +
        '<button type="button" class="dist-nav" data-action="dist-prev" aria-label="اليوم السابق">‹</button>' +
        '<div class="dist-date-mid"><div class="dist-date-t">' + fmtLong(k) + '</div>' +
        '<div class="dist-date-s">' + esc((nurseById(state.me) || {}).name || '') + ' · التوزيعة كاملة</div></div>' +
        '<button type="button" class="dist-nav" data-action="dist-next" aria-label="اليوم التالي">›</button>' +
      '</div>' +
      '<div class="card"><div class="sec-head"><span class="sec-title">شفتك</span></div>' + shiftHTML + '</div>' +
      '<div class="card"><div class="sec-head"><span class="sec-title">مكانك اليوم</span></div>' +
        '<div class="c-cases">' + placeHTML + '</div>' +
        '<div class="permit-line">إذونات الشهر: <b class="num">' + permitCount(state.me, permitMonthOf(k)) + '</b> من <b class="num">' + PERMIT_CAP + '</b></div></div>' +
      '<div class="card ro-card">' +
        '<div class="sec-head"><span class="sec-title">توزيعة اليوم</span>' +
        '<span class="sec-note">للقراءة فقط · <span class="num">' + filledRooms + '</span> من <span class="num">' + DIST_ROOMS.length + '</span> غرفة</span></div>' +
        '<div class="ro-sub">الغرف</div>' +
        '<div class="ro-grid">' + DIST_ROOMS.map(roTile).join('') + '</div>' +
        '<div class="ro-sub">المهام</div>' +
        '<div class="ro-grid ro-grid-tasks">' + DIST_TASKS.map(roTile).join('') + '</div>' +
        '<div class="ro-sub">النايت</div>' +
        '<div class="ro-grid ro-grid-tasks">' + nightHTML + '</div>' +
        '<div class="ro-sub ro-sub-absent">الغياب · <span class="num">' + absList.length + '</span> من <span class="num">' + ABSENT_CAP + '</span></div>' +
        '<div class="ro-absent">' + absHTML + '</div>' +
      '</div>' +
      /* الرئيس يرى إسناد المساعدين في كل يوم، لا فقط في الأيام التي فيها مساعدون */
      ((types.length || state.role === 'asup' || state.role === 'assistant' || state.role === 'head') ? assistCardHTML(k, canEditAssist() && k >= todayKey()) : '') +
      '</div>';
  }

  /* مزامنة رغبات المساعدين المقبولة في روسترهم: «قبول الكل» القديم كان يعلّمها مقبولة
     ومنفَّذة دون كتابتها في dists.assist، فتغيب عن الروستر. تُطبَّق هنا مرة لكل شهر. */
  function assistSyncedMap() {
    try { return JSON.parse(localStorage.getItem('wd.assistSync') || '{}') || {}; } catch (e) { return {}; }
  }
  function assistSyncedMark(mk) {
    try { var m = assistSyncedMap(); m[mk] = 1; localStorage.setItem('wd.assistSync', JSON.stringify(m)); } catch (e) { }
  }
  function syncAssistWishes(mk) {
    if (!mk) return;
    if (state.role !== 'head' && state.role !== 'supervisor') return;
    if (assistSyncedMap()[mk]) return;
    db.collection('wishes').where('month', '==', mk).limit(500).get().then(function (snap) {
      var byDate = {};
      snap.forEach(function (doc) {
        var w = doc.data(); w.id = doc.id;
        if (w.status !== 'approved' || !w.applied) return;
        var n = nurseById(w.nurseId);
        if (!n || (n.role !== 'assistant' && n.role !== 'asup')) return;
        (byDate[w.dateKey] = byDate[w.dateKey] || []).push(w);
      });
      var dates = Object.keys(byDate);
      /* v231-reads: كان الشهر يُعلَّم فقط إذا وُجد ما يُطبَّق، فالشهر الذي لا رغبات
         مقبولة فيه يُقرأ بكامله (حتى ٥٠٠ وثيقة) في كل فتح لكل جهاز. يُعلَّم الآن
         بعد نجاح القراءة مهما كانت النتيجة؛ القبول نفسه يكتب dists مباشرة. */
      if (!dates.length) { assistSyncedMark(mk); return; }
      return Promise.all(dates.map(function (k) {
        var cur = assistMapOf(k) || {};
        var next = { day: (cur.day || []).slice(), night: (cur.night || []).slice() };
        var changed = false;
        byDate[k].forEach(function (w) {
          var ts = w.type === 'both' ? ['day', 'night'] : [w.type];
          ts.forEach(function (t) {
            if (next[t].indexOf(w.nurseId) === -1) { next[t].push(w.nurseId); changed = true; }
          });
        });
        if (!changed) return null;
        return db.collection('dists').doc(k).set({ assist: next }, { merge: true }).then(function () { return k; });
      })).then(function (res) {
        var done = res.filter(function (x) { return !!x; });
        if (done.length) logChange('assist', 'مزامنة رغبات مساعدين مقبولة في ' + done.length + ' يوم', {});
        assistSyncedMark(mk);
      });
    }).catch(function (e) {
      /* لا نعلّم الشهر كمُزامن لو فشل — تُعاد المحاولة في الفتح القادم */
      if (window.console) console.error(e);
    });
  }

  function renderDist() {
    var k = distKey();
    loadPermits(permitMonthOf(k));
    if (!canDist()) { renderDistMine(k); return; }
    syncAssistWishes(monthKeyOf(monthInfo().y, monthInfo().m));
    if (k && k.length >= 7) syncAssistWishes(k.slice(0, 7));
    var canEdit = canDist() && k >= todayKey();
    var rooms = (state.dist && state.dist.rooms) || {};
    var tasks = (state.dist && state.dist.tasks) || {};

    var strip = SLOT_LIST.map(function (room) {
      var rec = rooms[room] || {};
      var nlist = slotNurses(rec);
      var short = nlist.map(function (x) { return distNurseName(x).split(' ').slice(0, 2).join(' '); }).join(' · ');
      return '<span class="room-chip' + (isTaskSlot(room) ? ' task' : '') + (nlist.length ? ' on' : '') + '"' + (canEdit ? ' data-action="room-edit" data-room="' + esc(room) + '"' : '') + '>' +
        esc(room) + (nlist.length ? ' <small>' + esc(short) + '</small>' : '') + '</span>';
    }).join('');

    var rows = distRows(k).map(function (r) {
      var list = tasks[r.id] || [];
      var chips = [], fromName = '';
      SLOT_LIST.forEach(function (slot) {
        var rc = rooms[slot] || {};
        if (!slotHas(rc, r.id)) return;
        chips.push('<span class="case-pill ' + (isTaskSlot(slot) ? 'task' : 'room') + (canEdit ? ' tap' : '') + '"' +
          (canEdit ? ' data-action="slot-clear" data-slot="' + esc(slot) + '" role="button" tabindex="0"' : '') + '>' + esc(slot) + '</span>');
        if (!isTaskSlot(slot) && rc.from && !fromName) fromName = rc.from;
      });
      list.forEach(function (c) { if (SLOT_LIST.indexOf(c) < 0) chips.push('<span class="case-pill task">' + esc(c) + '</span>'); });
      if (fromName) chips.push('<span class="case-pill from">من: ' + esc(fromName) + '</span>');
      var nightOnly = isNightOnlyRow(r);
      if (nightOnly) {
        var nfId = nightFromOf(k, r.id);
        chips.push('<span class="case-pill from' + (canEdit ? ' tap' : '') + '"' +
          (canEdit ? ' data-action="nightfrom-open" data-key="' + esc(k) + '" data-nurse="' + esc(r.id) + '" role="button" tabindex="0"' : '') + '>' +
          'يستلم من: ' + (nfId ? esc(distNurseName(nfId)) : 'اختار') + '</span>');
      }
      var mine = (r.id === state.me);
      var absent = isAbsent(k, r.id);
      var rowCls = ((mine ? 'me ' : '') + (absent ? 'absent-row' : '')).trim();
      return '<tr' + (rowCls ? ' class="' + rowCls + '"' : '') + '>' +
        '<td class="c-name">' + esc(distNurseName(r.id)) + (mine ? ' <span class="dist-you">أنت</span>' : '') +
          (absent ? ' <span class="absent-tag">غايب</span>' : '') + '</td>' +
        '<td><span class="dist-codes"><span class="dist-code c-' + esc(r.code) + '" style="width:30px;height:30px;font-size:11px">' + esc(r.code) + '</span>' + extraShiftHTML(k, r) + '</span>' +
          (function () {
            var pc = permitCount(r.id, permitMonthOf(k));
            return '<button type="button" class="permit-chip' + (pc ? ' on' : '') + '" data-action="permit-open" data-nurse="' + esc(r.id) + '" data-key="' + esc(k) + '" title="إذونات الشهر">إذن <span class="num">' + pc + '</span>/<span class="num">' + PERMIT_CAP + '</span></button>';
          })() + '</td>' +
        '<td><div class="c-cases">' + (chips.length ? chips.join('') : '<span class="dist-empty">—</span>') + '</div></td>' +
        (canEdit ? '<td>' + (nightOnly ? '' : '<button type="button" class="dist-edit" data-action="dist-edit" data-key="' + esc(r.id) + '">تعديل</button>') + '</td>' : '') +
        '</tr>';
    }).join('');

    var html = '<div class="dist-wrap">' +
      '<div class="dist-date">' +
        '<button type="button" class="dist-nav" data-action="dist-prev" aria-label="اليوم السابق">‹</button>' +
        '<div class="dist-date-mid"><div class="dist-date-t">' + fmtLong(k) + '</div>' +
        '<div class="dist-date-s">' + (canEdit ? 'الغرف وأعضاء الطاقم' : 'للقراءة فقط') +
        '</div></div>' +
        '<button type="button" class="dist-nav" data-action="dist-next" aria-label="اليوم التالي">›</button>' +
        '<button type="button" class="btn btn-ghost dist-print-btn' + (absentList(k).length ? ' absent-btn' : '') + '" style="grid-column:1/-1;min-height:38px;font-size:12px;margin-top:8px" data-action="absent-open" data-key="' + esc(k) + '">غياب' +
          (absentList(k).length ? ' · ' + absentList(k).length + ' من ' + ABSENT_CAP : '') + '</button>' +
        '<button type="button" class="btn btn-ghost dist-print-btn" style="grid-column:1/-1;min-height:38px;font-size:12px;margin-top:8px" data-action="dist-print">طباعة التوزيعة</button>' +
        ((state.role === 'head' || state.role === 'supervisor')
          ? '<button type="button" class="btn btn-ghost dist-print-btn" style="grid-column:1/-1;min-height:38px;font-size:12px;margin-top:8px" data-action="open-report">التقرير</button>'
          : '') +
      '</div>' +
      '<div class="room-strip">' + strip + '</div>' +
      assistCardHTML(k, canEditAssist()) +
      (rows ? '<table class="dist-table"><thead><tr><th>عضو الطاقم</th><th>الشفت</th><th>الحالات</th>' +
        (canEdit ? '<th></th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table>'
        : '<div class="dist-row one"><div class="dist-main" style="width:100%"><div class="dist-empty">لا يوجد توزيع شفتات لهذا اليوم بعد.</div></div></div>') +
      '</div>';

    var el = document.getElementById('view-dist');
    if (el) el.innerHTML = html;
  }

  /* ---------- طباعة التوزيعة: غرف ومهام فقط، بلا أي بيانات مرضى ---------- */
  function printDist() {
    var k = distKey();
    var rooms = (state.dist && state.dist.rooms) || {};
    var absPrint = absentList(k);
    var rows = distRows(k).map(function (r) {
      var chips = [];
      SLOT_LIST.forEach(function (slot) {
        if (slotHas(rooms[slot], r.id)) chips.push(slot);
      });
      var pcP = permitCount(r.id, permitMonthOf(k));
      if (r.code === 'N') {
        var nfP = nightFromOf(k, r.id);
        chips.push('يستلم من: ' + (nfP ? distNurseName(nfP) : '—'));
      }
      return { name: distNurseName(r.id) + (absPrint.indexOf(r.id) >= 0 ? ' (غايب)' : '') +
        (pcP ? ' (إذن ' + pcP + ')' : ''), code: r.code, chips: chips };
    });
    var body = rows.map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td class="c">' + esc(r.code) + '</td><td>' +
        (r.chips.length ? esc(r.chips.join(' · ')) : '—') + '</td></tr>';
    }).join('');
    var el = document.getElementById('printArea');
    if (!el) { el = document.createElement('div'); el.id = 'printArea'; document.body.appendChild(el); }
    el.innerHTML = '<div class="p-head"><div class="p-dept">' + esc(D.DEPT) + '</div>' +
      '<div class="p-date">عندنا شفت — ' + esc(fmtLong(k)) + '</div></div>' +
      '<table class="p-table"><thead><tr><th>عضو الطاقم</th><th>الشفت</th><th>الغرف والمهام</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="3">لا يوجد توزيع لهذا اليوم</td></tr>') + '</tbody></table>' +
      '<div class="p-foot">' + esc(D.DEPT) + ' — طُبع في ' + esc(stampNow()) + '</div>';
    window.print();
  }

  function openRoomEdit(room) {
    var k = distKey();
    if (isMultiSlot(room)) { openMultiEdit(room); return; }
    var isTask = isTaskSlot(room);
    var rec = ((state.dist || {}).rooms || {})[room] || {};
    /* اللي على النايت مش بياخد غرف: بيستلم حالات حد من اللونج بدل كده */
    var rows = distRows(k).filter(function (r) { return !isNightOnlyRow(r); });
    var picker = rows.map(function (r) {
      var on = slotHas(rec, r.id);
      var otherRoom = null;
      var rooms = (state.dist || {}).rooms || {};
      Object.keys(rooms).forEach(function (rr) { if (rr !== room && slotHas(rooms[rr], r.id)) otherRoom = rr; });
      var disabled = !!otherRoom;
      return '<button type="button" class="pick-row' + (on ? ' on' : '') + (disabled ? ' dim' : '') + '"' +
        (disabled ? ' disabled' : ' data-action="room-pick" data-room="' + esc(room) + '" data-nurse="' + esc(r.id) + '"') + '>' +
        '<span class="pick-main"><span class="pick-t">' + esc(distNurseName(r.id)) + '</span>' +
        '<span class="pick-s">' + esc(r.code) + (disabled ? ' · في غرفة ' + esc(otherRoom) : '') + '</span></span></button>';
    }).join('');
    openSheet(sheetHead((isTask ? 'مهمة ' : 'غرفة ') + room, fmtLong(k)) +
      (isTask ? '<div class="dist-empty" style="margin-bottom:8px">تُسند لعضو واحد فقط، وتُقفل بعد الإسناد.</div>' :
      '<label class="gate-lbl">اسم المستلم منه (Night)</label>' +
      '<input class="gate-in" id="roomFrom" value="' + esc(rec.from || '') + '" placeholder="الاسم">' +
      '<button type="button" class="btn btn-primary btn-block" style="margin:10px 0" data-action="room-save-from" data-room="' + esc(room) + '">حفظ اسم المستلم منه</button>') +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-bottom:10px" data-action="room-clear" data-room="' + esc(room) + '">إفراغ الغرفة</button>' +
      picker);
  }
  /* متوسطة: ورقة واحدة تعرض الموجودين (بإزالة لكل واحد) والباقي للإضافة لحد ٣ */
  function openMultiEdit(room) {
    var k = distKey();
    var rooms = (state.dist || {}).rooms || {};
    var rec = rooms[room] || {};
    var cur = slotNurses(rec);
    var full = cur.length >= MULTI_CAP;
    var rows = distRows(k).filter(function (r) { return !isNightOnlyRow(r); });
    var onRows = cur.map(function (id) {
      return '<button type="button" class="pick-row on" data-action="multi-remove" data-room="' + esc(room) + '" data-nurse="' + esc(id) + '">' +
        '<span class="pick-main"><span class="pick-t">' + esc(distNurseName(id)) + '</span>' +
        '<span class="pick-s">' + esc(distCodeOf(id) || '') + ' · إزالة من ' + esc(room) + '</span></span></button>';
    }).join('');
    var others = rows.filter(function (r) { return cur.indexOf(r.id) < 0; }).map(function (r) {
      var otherRoom = null;
      Object.keys(rooms).forEach(function (rr) { if (rr !== room && slotHas(rooms[rr], r.id)) otherRoom = rr; });
      var disabled = !!otherRoom || full;
      return '<button type="button" class="pick-row' + (disabled ? ' dim' : '') + '"' +
        (disabled ? ' disabled' : ' data-action="multi-add" data-room="' + esc(room) + '" data-nurse="' + esc(r.id) + '"') + '>' +
        '<span class="pick-main"><span class="pick-t">' + esc(distNurseName(r.id)) + '</span>' +
        '<span class="pick-s">' + esc(r.code) + (otherRoom ? ' · في ' + esc(otherRoom) : (full ? ' · ' + esc(room) + ' مكتملة' : '')) + '</span></span></button>';
    }).join('');
    openSheet(sheetHead(room, fmtLong(k) + ' · ' + cur.length + ' من ' + MULTI_CAP) +
      '<div class="small muted" style="margin-bottom:8px">' + esc(room) + ' تاخد لحد ' + MULTI_CAP + ' أشخاص. أي غرفة (1401–1420) ولينك وعلاجات لعضو واحد بس.</div>' +
      (full ? '<div class="an-full-note" style="margin-bottom:8px">' + esc(room) + ' مكتملة (' + cur.length + ' من ' + MULTI_CAP + ') — شيل حد الأول لو عايز تبدّله.</div>' : '') +
      (onRows || '<div class="dist-empty" style="margin-bottom:8px">لا أحد على ' + esc(room) + ' بعد.</div>') +
      (others || '') +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:10px" data-action="room-clear" data-room="' + esc(room) + '">إفراغ ' + esc(room) + '</button>');
  }
  function removeFromMulti(room, id) {
    var k = distKey();
    var ref = db.collection('dists').doc(k);
    return ref.get().then(function (doc) {
      var data = doc.exists ? (doc.data() || {}) : {};
      var rooms = data.rooms || {};
      var cur = rooms[room] || {};
      var list = slotNurses(cur).filter(function (x) { return x !== id; });
      rooms[room] = list.length ? slotRecOf(list, cur) : emptySlotRec(cur.task);
      return ref.set({ rooms: rooms }, { merge: true }).then(function () { return rooms; });
    }).then(function (rooms) {
      if (!state.dist) state.dist = { rooms: {}, tasks: {} };
      state.dist.rooms = rooms;
      state.dist.carried = false;
      logChange('dist', 'توزيعة ' + k + ' — ' + room + ': إزالة ' + distNurseName(id), { day: k });
      renderDist();
      openMultiEdit(room);
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  function saveRoom(room, nurseId, fromText) {
    var k = distKey();
    var ref = db.collection('dists').doc(k);
    var force = window.__roomForce === room;
    window.__roomForce = null;
    return ref.get().then(function (doc) {
      var data = doc.exists ? (doc.data() || {}) : {};
      var rooms = data.rooms || {};
      /* مفيش رجوع تلقائي لغرف اليوم المترحّل: أي إفراغ بيد المشرف يفضل مفرّغ. */
      var cur = rooms[room] || {};
      if (isMultiSlot(room)) {
        var mlist = slotNurses(cur);
        if (!nurseId) { rooms[room] = emptySlotRec(cur.task); }
        else if (mlist.indexOf(nurseId) >= 0) { /* موجود بالفعل */ }
        else if (mlist.length >= MULTI_CAP) { throw new Error('SLOT_FULL'); }
        else { mlist.push(nurseId); rooms[room] = slotRecOf(mlist, cur); }
      } else {
        if (cur.nurse && nurseId && cur.nurse !== nurseId && !force) {
          throw new Error('ROOM_TAKEN');
        }
        if (!nurseId) {
          rooms[room] = emptySlotRec(cur.task);   /* الإفراغ يمسح nurses كمان */
        } else {
          var rec = { nurse: nurseId, nurses: [nurseId], from: '', task: !!cur.task };
          if (fromText !== undefined && fromText !== null) rec.from = fromText;
          else if (cur.from) rec.from = cur.from;
          rooms[room] = rec;
        }
      }
      return ref.set({ rooms: rooms }, { merge: true }).then(function () { return rooms; });
    }).then(function (rooms) {
      if (!state.dist) state.dist = { rooms: {}, tasks: {} };
      state.dist.rooms = rooms;
      state.dist.carried = false;
      logChange('dist', 'توزيعة ' + k + ' — ' + room + ': ' + (nurseId ? distNurseName(nurseId) : 'فارغة'), { day: k });
      try { closeSheet(); } catch (e1) {}
      renderDist();
      if (isMultiSlot(room) && nurseId) openMultiEdit(room);
    }).catch(function (e) {
      if (e && e.message === 'SLOT_FULL') { toast(room + ' مكتملة (' + MULTI_CAP + ' من ' + MULTI_CAP + ') — شيل حد الأول لو عايز تضيف غيره'); }
      else if (e && e.message === 'ROOM_TAKEN') { toast('مسندة بالفعل لغيرها — غيّرها من صفها'); }
      else { if (window.console) console.error(e); try { closeSheet(); } catch (e2) {} toast(e && e.code === 'permission-denied' ? 'اليوم مقفول — لا يمكن الحفظ فيه' : 'تعذّر الحفظ'); }
    });
  }

  function openDistEdit(nurseId) {
    var k = distKey();
    var rooms = (state.dist && state.dist.rooms) || {};
    var opts = SLOT_LIST.map(function (slot) {
      var owner = (rooms[slot] || {}).nurse || '';
      var mine = owner === nurseId;
      var taken = !!owner && !mine;
      return '<button type="button" class="case-pill' + (isTaskSlot(slot) ? ' task' : ' room') + (mine ? ' on' : '') + (taken ? ' dim' : '') + '"' +
        (taken ? ' disabled' : ' data-action="slot-take" data-slot="' + esc(slot) + '" data-nurse="' + esc(nurseId) + '"') + '>' +
        esc(slot) + (taken ? ' · ' + esc(distNurseName(owner).split(' ')[0]) : '') + '</button>';
    }).join('');
    openSheet(sheetHead('إسناد ' + distNurseName(nurseId), fmtLong(k)) +
      '<div class="dist-empty" style="margin-bottom:8px">كل غرفة ومهمة تُسند مرة واحدة. ما هو مسند لغيرها يظهر مقفولاً.</div>' +
      '<div class="case-grid">' + opts + '</div>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:10px" data-action="view-profile" data-id="' + esc(nurseId) + '">بيانات ' + esc(String(distNurseName(nurseId)).split(' ')[0]) + '</button>');
  }
  function saveDist(nurseId, list) {
    var k = distKey();
    var tasks = JSON.parse(JSON.stringify((state.dist && state.dist.tasks) || {}));
    tasks[nurseId] = list;
    db.collection('dists').doc(k).set({ tasks: tasks }, { merge: true }).then(function () {
      if (!state.dist) state.dist = { rooms: {}, tasks: {} };
      state.dist.tasks = tasks;
      logChange('dist', 'مهام ' + k + ' — ' + distNurseName(nurseId) + ': ' + (list.join(', ') || 'بدون'), { day: k });
      try { closeSheet(); } catch (e1) {}
      renderDist();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  function toggleDistCase(nurseId, code) {
    if (!state.dist) state.dist = { rooms: {}, tasks: {} };
    if (!state.dist.tasks) state.dist.tasks = {};
    var cur = (state.dist.tasks[nurseId] || []).slice();
    var i = cur.indexOf(code);
    if (i >= 0) cur.splice(i, 1); else cur.push(code);
    state.dist.tasks[nurseId] = cur;
    saveDist(nurseId, cur);
    openDistEdit(nurseId);
  }
  function removeDistCase(nurseId, code) {
    var cur = ((state.dist && state.dist.tasks && state.dist.tasks[nurseId]) || []).filter(function (c) { return c !== code; });
    saveDist(nurseId, cur);
  }


  /* ---------- السمة: فاتحة افتراضياً، مع حفظ اختيار المستخدم ---------- */
  (function () {
    var t = 'light';
    try { t = localStorage.getItem('rota-theme') || 'light'; } catch (e) {}
    document.documentElement.setAttribute('data-theme', t);
    window.__setTheme = function (v) {
      document.documentElement.setAttribute('data-theme', v);
      try { localStorage.setItem('rota-theme', v); } catch (e) {}
    };
  })();

  /* التطبيق اشتغل فعلاً — يوقف حرس الشاشة البيضا */
  window.__wdBooted = true;

  /* ---------- خلفية متحركة بسيطة ---------- */
  (function () {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var el = document.getElementById('bgfx');
    if (!el) { el = document.createElement('div'); el.id = 'bgfx'; document.body.insertBefore(el, document.body.firstChild); }
    /* كتل ضوئية مرئية خلف الزجاج: تُعطي الـ backdrop-filter شيئاً يكسره */
    ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'].forEach(function (c) {
      var i = document.createElement('i'); i.className = 'orb ' + c; el.appendChild(i);
    });
    if (reduce) return;
    var tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
    function tick() {
      cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
      el.style.transform = 'translate3d(' + cx.toFixed(2) + 'px,' + cy.toFixed(2) + 'px,0) scale(1.06)';
      if (Math.abs(tx - cx) > 0.1 || Math.abs(ty - cy) > 0.1) raf = requestAnimationFrame(tick); else raf = null;
    }
    function kick() { if (!raf) raf = requestAnimationFrame(tick); }
    window.addEventListener('pointermove', function (e) {
      tx = (e.clientX / window.innerWidth - 0.5) * -18;
      ty = (e.clientY / window.innerHeight - 0.5) * -14;
      kick();
    }, { passive: true });
    window.addEventListener('scroll', function () {
      ty = Math.max(-24, Math.min(24, -window.scrollY * 0.03));
      kick();
    }, { passive: true });
    window.__bgReady = 1;
  })();
  function renderCalendar() {
    var me = state.me;
    var mi = monthInfo(), days = monthDays();
    var first = H.key(mi.y, mi.m, 1);
    var offset = (H.parseKey(first).getDay() + 1) % 7; /* السبت = 0 */

    var counts = { day: 0, night: 0 }, hours = 0, dutyCount = 0;
    var cells = '';
    for (var b = 0; b < offset; b++) cells += '<span class="day blank" aria-hidden="true"></span>';

    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      var types = shiftsOn(k, me);
      var type = types.length ? types[0] : null;
      var dutyT = dutyShiftOn(k, me);
      var cls = 'day';
      if (isToday(k)) cls += ' today';
      for (var ti = 0; ti < types.length; ti++) { counts[types[ti]]++; hours += SH[types[ti]].hours; }
      if (types.length) cls += ' worked';
      if (dutyT) { cls += ' duty'; dutyCount++; }
      if (isDraft(k)) cls += ' draft';
      if (isLocked(k)) cls += ' locked';
      var inner = '<span class="day-num num">' + d + '</span>';
      if (isLocked(k)) inner += '<span class="lockglyph" aria-hidden="true">🔒</span>';
      for (var tj = 0; tj < types.length; tj++) inner += pill(types[tj]);
      if (types.length > 1) inner += '<span class="dupm">×2</span>';
      if (dutyT) inner += '<span class="duty-pill" title="إشراف الشفت">' + 'م·' + SH[dutyT].short + '</span>';
      cells += '<button type="button" class="' + cls + '" data-action="open-day" data-key="' + k +
        '" aria-label="' + fmtLong(k) + (type ? ' — شفت ' + SH[type].label : '') +
        (dutyT ? ' — إشراف الشفت ' + SH[dutyT].label : '') + '">' + inner + '</button>';
    }

    var nowKey = todayKey();
    var upcoming = [];
    var keys = Object.keys(state.assignments).sort();
    for (var i = 0; i < keys.length && upcoming.length < 4; i++) {
      if (keys[i] < nowKey) continue;
      var t = myShiftOn(keys[i], me);
      var dt = dutyShiftOn(keys[i], me);
      if (t) upcoming.push({ k: keys[i], t: t, duty: false });
      else if (dt) upcoming.push({ k: keys[i], t: dt, duty: true });
    }

    var headNote = '';
    var isHead = me === D.HEAD.id;
    if (state.role === 'supervisor') {
      headNote = '<div class="card card-tight" style="display:flex;gap:10px;align-items:center">' +
        '<div style="flex:1;min-width:0">' +
          '<div class="sec-title">هذا الحساب مسجّل كإشراف</div>' +
          '<div class="small muted">هذا الحساب يطّلع على توزيع القسم والتقارير. التعديل والنشر لإدارة التمريض.</div>' +
        '</div>' +
        '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="go-dept">القسم</button>' +
      '</div>';
    }
    if (isHead) {
      headNote = '<div class="card card-tight" style="display:flex;gap:10px;align-items:center">' +
        '<div style="flex:1;min-width:0">' +
          '<div class="sec-title">هذا الحساب لإدارة التمريض</div>' +
          '<div class="small muted">إدارة التمريض لا تُدرَج في جدول الشفتات. يمكن متابعة القسم أو تعديل المسودة.</div>' +
        '</div>' +
        '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="go-dept">القسم</button>' +
      '</div>';
    }

    var html = demoNote() + headNote + legend() +
      '<div class="stats">' +
        '<div class="stat t-day"><div class="stat-num num">' + counts.day + '</div><div class="stat-lbl">Long</div></div>' +
        '<div class="stat t-night"><div class="stat-num num">' + counts.night + '</div><div class="stat-lbl">Night</div></div>' +
        '<div class="stat"><div class="stat-num num">' + hours + '</div><div class="stat-lbl">ساعات</div></div>' +
        (state.role === 'supervisor'
          ? '<div class="stat t-duty"><div class="stat-num num">' + dutyCount + '</div><div class="stat-lbl">إشراف الشفت</div></div>'
          : '') +
      '</div>' +
      '<div class="card">' +
        '<div class="sec-head"><span class="sec-title">' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
        '<span class="sec-note">الضغط على أي يوم يعرض التفاصيل</span></div>' +
        '<div class="week-head">' + WEEK_HEAD.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
        '<div class="month-grid">' + cells + '</div>' +
      '</div>' + calCard();

    if (upcoming.length) {
      html += '<div class="card"><div class="sec-head"><span class="sec-title">شفتاتي القادمة</span>' +
        '<span class="sec-note">' + upcoming.length + ' شفت</span></div>' +
        upcoming.map(function (u) {
          return '<button type="button" class="pick-row" data-action="open-day" data-key="' + u.k + '">' +
            '<span class="pill t-' + u.t + '" style="width:26px;flex:0 0 26px">' + (u.duty ? 'م' : SH[u.t].short) + '</span>' +
            '<span class="pick-main"><span class="pick-t">' + fmtLong(u.k) + '</span>' +
            '<span class="pick-s">' + (u.duty ? 'إشراف الشفت · ' : '') + SH[u.t].label + ' · <span class="num rng">' + timeLabel(u.t) + '</span>' +
            (SH[u.t].overnight ? ' (حتى صباح اليوم التالي)' : '') + '</span></span>' +
            '<span class="pick-chev">›</span></button>';
        }).join('') + '</div>';
    }

    $('#view-calendar').innerHTML = html;
  }
  /* ---------- الرئيسية: لوحة المعلومات ---------- */
  function dashCoverage(k) {
    var day = dayOf(k), got = 0, need = 0;
    for (var i = 0; i < ORDER.length; i++) {
      var req = (D.REQUIREMENT || {})[ORDER[i]] || 0;
      if (!req) continue;
      need += req;
      got += Math.min((day[ORDER[i]] || []).length, req);
    }
    return { got: got, need: need, short: Math.max(0, need - got) };
  }

  function dashIco(path) {
    return '<span class="dc-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg></span>';
  }

  function dashSkeleton() {
    return '<div class="dash-skel" aria-hidden="true">' +
      '<div class="skel wide"></div><div class="skel"></div><div class="skel"></div>' +
      '<div class="skel"></div><div class="skel"></div><div class="skel wide"></div></div>';
  }

  function quickRow() {
    var items = [
      ['calendar', 'تقويمي'],
      ['wish', (state.role === 'head' || state.role === 'supervisor') ? 'الرغبات' : 'رغباتي'],
      ['dept', 'القسم'],
      ['swap', 'التبديلات']
    ];
    var pend = pendingFor(state.me).length;
    var isHead = (state.role === 'head' || state.role === 'supervisor');
    var wishPend = isHead ? (state.wishes || []).filter(function (w) { return w.status === 'pending'; }).length : 0;
    var mk = function (n) { return n > 0 ? '<span class="quick-badge">' + n + '</span>' : ''; };
    return '<div class="quick-row">' + items.map(function (it) {
      var b = '';
      if (it[0] === 'swap') b = mk(pend);
      if (it[0] === 'wish') b = mk(wishPend);
      return '<button type="button" class="quick-chip" data-action="qv" data-view="' + it[0] + '">' + it[1] + b + '</button>';
    }).join('') + '</div>';
  }

  /* ---------- الرئيسية للعضو: شفتها هي الواجهة ----------
     لوحة التغطية والأرقام تخصّ الإدارة. عضو الطاقم يرى هنا شفته القادمة وتقويم شهرها. */
  function nurseNextShift() {
    var tk = todayKey();
    var keys = Object.keys(state.assignments).sort();
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] < tk) continue;
      var t = myShiftOn(keys[i], state.me);
      if (t) return { k: keys[i], t: t };
    }
    return null;
  }

  function renderNurseHome(box) {
    var tk = todayKey();
    var me = nurseById(state.me);
    var hh = new Date().getHours();
    var hi = (hh >= 5 && hh < 12) ? 'صباح الخير'
           : (hh >= 12 && hh < 17) ? 'طاب يومك'
           : (hh >= 17 && hh < 22) ? 'مساء الخير'
           : 'سهرة طيبة';

    /* شفتك القادمة */
    var nx = nurseNextShift();
    var nextCard;
    if (nx) {
      var isNow = nx.k === tk;
      var tps0 = myShiftsOn(nx.k);
      var when = isNow ? 'اليوم' : (nx.k === H.shiftKey(tk, 1) ? 'غداً' : dowName(nx.k));
      nextCard = '<div class="nurse-next t-' + nx.t + '">' +
        '<div class="nn-eyebrow">' + (isNow ? 'شفتك اليوم' : 'شفتك القادمة') + '</div>' +
        '<div class="nn-row">' +
          '<span class="nn-badge t-' + nx.t + '">' + SH[nx.t].short + '</span>' +
          '<div class="nn-info">' +
            '<div class="nn-type">' + SH[nx.t].label + '</div>' +
            '<div class="nn-time num rng">' + timeLabel(nx.t) +
              (SH[nx.t].overnight ? ' <span class="nn-plus">+1</span>' : '') + '</div>' +
          '</div>' +
          '<div class="nn-when"><b>' + when + '</b><span>' + fmtShort(nx.k) + '</span></div>' +
        '</div>' +
        '<div class="nn-duty">إشراف الشفت: <b>' + (dutyOf(nx.k, nx.t) ? esc(dutyName(dutyOf(nx.k, nx.t))) : 'غير محددة') + '</b></div>' +
        (function () {
          var mates = ((isAssistRole() ? (assistMapOf(nx.k)[nx.t] || []) : (dayOf(nx.k)[nx.t] || []))).filter(function (id) { return id !== state.me; });
          var show = mates.slice(0, 5).map(function (id) {
            var nm = (nurseById(id) || {}).name || '';
            return '<span class="lead-av" title="' + esc(nm) + '">' + esc(String(nm).trim().charAt(0) || '؟') + '</span>';
          }).join('');
          var rest = mates.length - Math.min(5, mates.length);
          return '<div class="lead-team nn-team"><div class="lead-avs">' + show +
            (rest > 0 ? '<span class="lead-av lead-more num">+' + rest + '</span>' : '') + '</div>' +
            '<div class="lead-team-t">معاك في الشفت <b class="num">' + (mates.length + 1) + '</b></div></div>';
        })() +
        (tps0.length > 1 ? '<div class="nn-note">عليك أكثر من شفت في هذا اليوم</div>' : '') +
        '<div class="nn-actions">' +
          '<button type="button" class="nn-btn" data-action="open-day" data-key="' + nx.k + '">تفاصيل اليوم</button>' +
          (pendingCancelFor(nx.k, nx.t)
            ? '<span class="cancel-mark">بانتظار موافقة الإلغاء</span>'
            : (isAssistRole() ? '' : '<button type="button" class="nn-btn nn-cancel" data-action="cancel-ask" data-key="' + nx.k + '" data-type="' + nx.t + '">طلب إلغاء</button>')) +
        '</div>' +
      '</div>';
    } else {
      nextCard = '<div class="nurse-next">' +
        '<div class="nn-eyebrow">شفتك القادمة</div>' +
        '<div class="nn-empty">لا يوجد شفت مسجّل لك حتى الآن. تظهر هنا فور نشر التوزيع.</div>' +
      '</div>';
    }

    /* تقويم الشهر: شفتاتها وحدها */
    var mi = monthInfo(), mdays = monthDays();
    var offset = (H.parseKey(H.key(mi.y, mi.m, 1)).getDay() + 1) % 7;
    var cells = '', mine = 0, hours = 0;
    for (var b = 0; b < offset; b++) cells += '<span class="day blank" aria-hidden="true"></span>';
    for (var d = 1; d <= mdays; d++) {
      var k = H.key(mi.y, mi.m, d);
      var tps = myShiftsOn(k);
      var cls = 'day';
      if (isToday(k)) cls += ' today';
      if (tps.length) cls += ' worked';
      if (isDraft(k)) cls += ' draft';
      if (isLocked(k)) cls += ' locked';
      for (var q = 0; q < tps.length; q++) { mine++; hours += SH[tps[q]].hours; }
      var inner = '<span class="day-num num">' + d + '</span>';
      for (var w = 0; w < tps.length; w++) inner += pill(tps[w]);
      if (tps.length > 1) inner += '<span class="dupm">×2</span>';
      cells += '<button type="button" class="' + cls + '" data-action="open-day" data-key="' + k +
        '" aria-label="' + fmtLong(k) + (tps.length ? ' — شفت ' + SH[tps[0]].label : '') + '">' + inner + '</button>';
    }

    box.innerHTML = quickRow() +
      nextCard +
      '<div class="card">' +
        '<div class="sec-head"><span class="sec-title">' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
        '<span class="sec-note">' + (mine
          ? '<span class="num">' + mine + '</span> شفت · <span class="num">' + hours + '</span> ساعة'
          : 'لا شفتات هذا الشهر') + '</span></div>' +
        '<div class="week-head">' + WEEK_HEAD.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' +
        '<div class="month-grid">' + cells + '</div>' +
      '</div>' + walletCardHTML();
  }

  /* شارت الشهر: شفت النهار فوق شفت الليل، على نفس محور الأيام */
  function monthShiftGroup(shift, tk, mi, mdays) {
    var req = (D.REQUIREMENT || {})[shift] || 0;
    var label = shift === 'night' ? 'Night' : 'Long';
    var bars = '', met = 0, short = 0, over = 0, worst = null;
    for (var d = 1; d <= mdays; d++) {
      var k = H.key(mi.y, mi.m, d);
      var n = (dayOf(k)[shift] || []).length;
      var ok = req > 0 && n >= req;
      if (req > 0 && n === req) met++; else if (req > 0 && n > req) over++; else short++;
      if (!worst || n < worst.n) worst = { d: d, n: n };
      var miss = Math.max(0, req - n);
      bars += '<button type="button" class="mcol' + (req > 0 && n > req ? ' over' : (req > 0 && n === req ? ' met' : ' short')) + (k === tk ? ' t-today' : '') +
        '" data-action="open-day" data-key="' + k + '" aria-label="' + fmtLong(k) + ' — ' + label + ' — ' + n + ' من ' + req +
        (miss ? ' — فاضل ' + miss : '') + '">' +
        '<span class="mcol-plot"><span class="mcol-v">' +
          '<span class="mcol-n num">' + n + '</span>' +
          '<span class="mbar-fill" style="height:' +
            (n > 0 ? Math.max(2, Math.round((req ? Math.min(1, n / req) : 0) * 44)) : 0) + 'px"></span>' +
        '</span></span>' +
        '<span class="mcol-d num">' + d + '</span>' +
        '</button>';
    }
    return '<div class="mgrp">' +
      '<div class="mhead"><span class="mhead-t">الشفت ' + label + '</span>' +
      '<span class="mhead-n">المطلوب <b class="num">' + req + '</b></span></div>' +
      '<div class="mwrap"><div class="mscroll"><div class="mtrack" style="width:' + (mdays * 46 + (mdays - 1) * 2) + 'px">' +
        '<div class="mchart">' + bars + '</div></div></div></div>' +
      '<div class="msum"><b class="num">' + met + '</b> مكتمل · <b class="num">' + short + '</b> ناقص' + (over ? ' · <b class="num">' + over + '</b> زيادة' : '') + '</div></div>';
  }

  function monthChartHTML(tk) {
    var mi = monthInfo(), mdays = monthDays();
    return '<div class="card" id="monthChart">' +
      '<div class="sec-head"><span class="sec-title">أيام ' + MONTH_NAMES[mi.m - 1] + ' مقابل المطلوب</span>' +
      '<span class="sec-note"><span class="mscroll-hint">اسحب ←</span> · لكل شفت على حدة</span></div>' +
      monthShiftGroup('day', tk, mi, mdays) +
      monthShiftGroup('night', tk, mi, mdays) + '</div>';
  }

  function markScrollEnd(list) {
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var atEnd = Math.abs(el.scrollLeft) >= el.scrollWidth - el.clientWidth - 2;
      if (atEnd) el.classList.add('at-end'); else el.classList.remove('at-end');
    }
  }

  /* ---------- المحفظة: سعر واحد للشفت وأرباح الشفتات المنتهية (للرئيسة فقط) ---------- */
  function isAssistRole() { return state.role === 'assistant' || state.role === 'asup'; }
  function onShiftFor(k, t) {
    if (isAssistRole()) {
      var rec = (state.assistDays || {})[k] || {};
      var as = rec.assist || rec.ashift || {};
      return (as[t] || []).indexOf(state.me) !== -1;
    }
    var arr = (state.assignments[k] || {})[t] || [];
    return arr.indexOf(state.me) !== -1 || dutyShiftOn(k, state.me) === t;
  }
  function walletPrice() {
    return Math.max(0, Math.round(Number((state.price || 0)) || 0));
  }
  function shiftEndsAt(k, t) {
    var sh = SH[t] || {};
    var p = String(k).split('-');
    var e = String(sh.end || '21:00').split(':');
    var d = new Date(+p[0], +p[1] - 1, +p[2], Number(e[0]) || 0, Number(e[1]) || 0, 0, 0);
    if (sh.overnight) d.setDate(d.getDate() + 1);
    return d;
  }
  function myShiftsInMonth(mi, mdays) {
    var now = new Date(), out = [];
    for (var d = 1; d <= mdays; d++) {
      var k = H.key(mi.y, mi.m, d);
      for (var i = 0; i < ORDER.length; i++) {
        var t = ORDER[i];
        var list = (state.assignments[k] || {})[t] || [];
        var mine = onShiftFor(k, t);
        if (!mine) continue;
        if (shiftEndsAt(k, t) > now) continue;
        out.push({ key: k, t: t });
      }
    }
    return out;
  }
  function walletTotals() {
    var price = walletPrice();
    var mi = monthInfo(), mdays = monthDays();
    var month = myShiftsInMonth(mi, mdays);
    var count = 0, now = new Date();
    var keys = Object.keys(state.assignments);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      for (var q = 0; q < ORDER.length; q++) {
        var t = ORDER[q];
        var list = (state.assignments[k] || {})[t] || [];
        var mine = onShiftFor(k, t);
        if (!mine) continue;
        if (shiftEndsAt(k, t) > now) continue;
        count++;
      }
    }
    var mk = mi.y + '-' + (mi.m < 10 ? '0' + mi.m : mi.m);
    var pen = (state.penalties || []).filter(function (p) {
      return p.nurseId === state.me && p.status !== 'cancelled' && penMonthKey(p) === mk;
    });
    var penHours = 0;
    for (var z = 0; z < pen.length; z++) penHours += Number(pen[z].hours || 0) || 0;
    var penMoney = penMoneyOf(penHours, price);
    var allPenHours = 0;
    for (var y2 = 0; y2 < (state.penalties || []).length; y2++) {
      var pp = state.penalties[y2];
      if (pp.nurseId !== state.me || pp.status === 'cancelled') continue;
      allPenHours += Number(pp.hours || 0) || 0;
    }
    var allPenMoney = penMoneyOf(allPenHours, price);
    return { month: month, monthMoney: month.length * price, all: count * price - allPenMoney, count: count, price: price,
      pen: pen, penHours: penHours, penMoney: penMoney, allPenHours: allPenHours, allPenMoney: allPenMoney };
  }
  function money(n) { return (Math.round(Number(n) || 0)).toLocaleString('en-US'); }
  function money1(n) { return (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('en-US'); }
  function penMoneyOf(hours, price) { return Math.round((Number(hours) || 0) * (Number(price) || 0) / 12); }
  function walletCardHTML() {
    var w = walletTotals();
    return '<div class="card wallet-card" id="walletCard">' +
      '<div class="sec-head"><span class="sec-title">المحفظة</span>' +
      '<span class="sec-note">تُحسب بعد انتهاء الشفت</span></div>' +
      '<div class="wallet-top">' +
        '<div class="wallet-amt"><div class="wallet-n num">' + money(w.all) + '</div>' +
        '<div class="wallet-l">الرصيد · <span class="num">' + w.count + '</span> شفت × <span class="num">' + money(w.price) + '</span> ج.م' +
        (w.allPenMoney ? ' − خصم <span class="num">' + money(w.allPenMoney) + '</span>' : '') + '</div></div>' +
        '<div class="wallet-side"><div class="wallet-n2 num">' + money(w.monthMoney - w.penMoney) + '</div>' +
        '<div class="wallet-l">' + MONTH_NAMES[monthInfo().m - 1] + ' · <span class="num">' + w.month.length + '</span> شفت' +
        (w.penMoney ? ' · خصم <span class="num">' + money(w.penMoney) + '</span>' : '') + '</div></div>' +
      '</div>' +
      '<div class="wallet-pen"><div class="wp-h">الجزاءات هذا الشهر</div>' +
        (w.pen.length ? w.pen.map(function (p) {
          return '<div class="wpen-row"><span class="wpen-r">' + esc(p.reason || penLabel(p.type)) +
            '<i class="wpen-by">وقّعها ' + esc(p.createdByName || '—') + '</i></span>' +
            '<span class="wpen-h num">' + (Number(p.hours || 0) || 0) + ' ساعة · ' + money(penMoneyOf(p.hours, w.price)) + ' ج.م</span></div>';
        }).join('') + '<div class="wpen-sum">مجموع الساعات المخصومة <b class="num">' + w.penHours + '</b> ساعة · الخصم <b class="num">' + money(w.penMoney) + '</b> ج.م (الساعة = السعر ÷ ١٢)</div>'
          : '<div class="small muted">لا جزاءات هذا الشهر</div>') +
      '</div>' +
      '<div class="wallet-prices"><div class="wp-h">سعر الشفت</div>' +
        '<label class="wp-row"><span class="wp-l">لكل شفت</span>' +
        '<input class="wp-in num" id="walletPrice" type="number" inputmode="numeric" min="0" step="1" value="' + (w.price || '') + '" placeholder="0">' +
        '<span class="wp-u">ج.م</span></label>' +
        '<button type="button" class="btn btn-primary btn-block" data-action="wallet-save">حفظ السعر</button></div>' +
      '<button type="button" class="btn btn-ghost btn-block wallet-print" data-action="wallet-print">طباعة شفتاتي</button>' +
      '</div>';
  }
  function saveWallet() {
    var inp = document.getElementById('walletPrice');
    var price = Math.max(0, Math.round(Number(inp ? inp.value : 0) || 0));
    state.price = price;
    render();
    db.collection('wallet').doc(state.uid).set({ price: price, updatedAt: nowTs() }, { merge: true }).then(function () {
      toast('حُفظ سعر الشفت');
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  function loadWallet() {
    if (!state.uid || state.walletLoaded) return;
    state.walletLoaded = true;
    if (isAssistRole()) { try { subscribeAssistMonth(); } catch (e0) {} }
    db.collection('wallet').doc(state.uid).get().then(function (d) {
      var v = (d.exists && d.data()) || {};
      state.price = Math.max(0, Math.round(Number(v.price || 0) || 0));
      render();
    }).catch(function (e) { if (window.console) console.error(e); });
  }
  function printWallet() {
    var mi = monthInfo(), mdays = monthDays();
    var from = H.key(mi.y, mi.m, 1), to = H.key(mi.y, mi.m, mdays);
    db.collection('dists')
      .where(firebase.firestore.FieldPath.documentId(), '>=', from)
      .where(firebase.firestore.FieldPath.documentId(), '<=', to)
      .get().then(function (snap) {
        var map = {};
        snap.forEach(function (doc) { map[doc.id] = doc.data() || {}; });
        renderWalletPrint(mi, mdays, map);
      }).catch(function (e) {
        if (window.console) console.error(e);
        renderWalletPrint(mi, mdays, {});
      });
  }

  function walletDistFor(map, k, id) {
    var d = map[k] || {}, out = [];
    var rooms = d.rooms || {};
    Object.keys(rooms).forEach(function (slot) {
      if (slotHas(rooms[slot], id)) out.push(slot);
    });
    var tasks = d.tasks || {};
    (tasks[id] || []).forEach(function (c) { if (out.indexOf(c) === -1) out.push(c); });
    return out;
  }

  function renderWalletPrint(mi, mdays, distMap) {
    var price = walletPrice();
    var list = myShiftsInMonth(mi, mdays);
    var total = list.length * price;
    var mk = mi.y + '-' + (mi.m < 10 ? '0' + mi.m : mi.m);
    var pen = (state.penalties || []).filter(function (p) {
      return p.nurseId === state.me && p.status !== 'cancelled' && penMonthKey(p) === mk;
    });
    var penHours = 0, penBody = '';
    for (var z = 0; z < pen.length; z++) {
      penHours += Number(pen[z].hours || 0) || 0;
      penBody += '<tr><td>' + esc(pen[z].reason || penLabel(pen[z].type)) + '</td><td class="c">' + esc(pen[z].createdByName || '—') + '</td><td class="c">' + esc(fmtLong(pen[z].dateKey)) + '</td><td class="c">' + (Number(pen[z].hours || 0) || 0) + '</td><td class="c">' + money(penMoneyOf(pen[z].hours, price)) + '</td></tr>';
    }
    var body = list.map(function (s) {
      var dt = H.parseKey(s.key);
      var where = walletDistFor(distMap, s.key, state.me);
      return '<tr><td>' + esc(fmtLong(s.key)) + '</td><td class="c">' + esc(DOW[dt.getDay()]) + '</td>' +
        '<td class="c">' + esc(SH[s.t].label) + '</td><td class="c">' + esc(String(SH[s.t].hours)) + '</td>' +
        '<td class="d">' + (where.length ? esc(where.join(' · ')) : 'بدون توزيعة') + '</td>' +
        '<td class="c">' + esc(money(price)) + '</td></tr>';
    }).join('');
    var el = document.getElementById('printArea');
    if (!el) { el = document.createElement('div'); el.id = 'printArea'; document.body.appendChild(el); }
    el.innerHTML = '<div class="p-head"><div class="p-dept">' + esc(D.DEPT) + '</div>' +
      '<div class="p-date">شفتاتي — ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</div></div>' +
      '<div class="p-sum"><span>عدد الشفتات: <b>' + list.length + '</b></span>' +
      '<span>سعر الشفت: <b>' + money(price) + ' ج.م</b></span>' +
      '<span>إجمالي الشفتات: <b>' + money(total) + ' ج.م</b></span></div>' +
      '<table class="p-table"><thead><tr><th>التاريخ</th><th>اليوم</th><th>الشفت</th><th>ساعات</th><th>التوزيعة</th><th>المبلغ</th></tr></thead><tbody>' +
      (body || '<tr><td colspan="6">لا شفتات منتهية هذا الشهر</td></tr>') + '</tbody></table>' +
      '<div class="p-sum" style="margin-top:12px"><span>ساعات الجزاء: <b>' + penHours + '</b></span>' +
      '<span>خصم الجزاء: <b>' + money(penMoneyOf(penHours, price)) + ' ج.م</b></span>' +
      '<span>الصافي: <b>' + money(total - penMoneyOf(penHours, price)) + ' ج.م</b></span></div>' +
      '<table class="p-table"><thead><tr><th>الجزاء</th><th>مَن وقّعه</th><th>التاريخ</th><th>الساعات</th><th>الخصم</th></tr></thead><tbody>' +
      (penBody || '<tr><td colspan="5">لا جزاءات هذا الشهر</td></tr>') + '</tbody></table>' +
      '<div class="p-foot">' + esc(D.DEPT) + ' — طُبع في ' + esc(stampNow()) + '</div>';
    window.print();
  }

  /* ---------- الشفت القادم: أول بطاقة في الرئيسية ---------- */
  function leadShiftCard() {
    var tk = todayKey(), keys = Object.keys(state.assignments || {}).sort(), hit = null;
    for (var i = 0; i < keys.length && !hit; i++) {
      var k = keys[i];
      if (k < tk) continue;
      var d = state.assignments[k] || {};
      var mine = myShiftOn(k, state.me);
      if (mine) { hit = { k: k, t: mine, team: (d[mine] || []).slice() }; break; }
      if (d.supervisor === state.me) {
        var t2 = ((d.day || []).length >= (d.night || []).length) ? 'day' : 'night';
        hit = { k: k, t: t2, team: (d[t2] || []).slice() };
        break;
      }
    }
    if (!hit) {
      return '<section class="card lead"><div class="lead-head"><span class="lead-eyebrow">شفتك القادم</span></div>' +
        '<div class="lead-empty-t">مفيش شفت قادم ليك في التوزيعة</div>' +
        '<div class="lead-empty-s">أول ما ينزل التوزيع هتلاقي شفتك هنا</div></section>';
    }
    var days = Math.round((H.parseKey(hit.k) - H.parseKey(tk)) / 86400000);
    var when = days === 0 ? 'النهاردة' : days === 1 ? 'بكرة' : days === 2 ? 'بعد بكرة' : 'بعد ' + days + ' أيام';
    var team = hit.team.filter(function (id) { return id !== state.me; });
    var shown = team.slice(0, 5);
    var av = shown.map(function (id) {
      var nm = (nurseById(id) || {}).name || '';
      return '<span class="lead-av" title="' + esc(nm) + '">' + esc(String(nm).trim().charAt(0) || '؟') + '</span>';
    }).join('');
    var more = team.length - shown.length;
    var sh = SH[hit.t] || {};
    return '<section class="card lead" data-action="open-day" data-key="' + hit.k + '" role="button" tabindex="0">' +
      '<div class="lead-head"><span class="lead-eyebrow">شفتك القادم</span>' +
        '<span class="lead-when">' + when + '</span></div>' +
      '<div class="lead-main">' +
        '<div class="lead-when-big"><span class="lead-dow">' + dowName(hit.k) + '</span>' +
        '<span class="lead-date">' + fmtShort(hit.k) + '</span></div>' +
        '<div class="lead-shift"><span class="pill t-' + hit.t + ' lead-pill">' + (sh.short || '') + '</span>' +
        '<span class="lead-time num">' + timeLabel(hit.t) + '</span></div>' +
      '</div>' +
      '<div class="lead-team"><div class="lead-avs">' + av +
        (more > 0 ? '<span class="lead-av lead-more num">+' + more + '</span>' : '') + '</div>' +
        '<div class="lead-team-t">معاك في الشفت <b class="num">' + (team.length + 1) + '</b></div></div>' +
      '</section>';
  }

  function renderHome() {
    var box = $('#view-home');
    if (!box) return;
    if (!state.ready) { box.innerHTML = dashSkeleton(); return; }
    /* عضو الطاقم: شفته وحدها. الإدارة والإشراف: لوحة القسم كما هي. */
    if (state.role !== 'head' && state.role !== 'supervisor') { renderNurseHome(box); return; }

    var tk = todayKey();
    var me = nurseById(state.me);
    var hh = new Date().getHours();
    var hi = (hh >= 5 && hh < 12) ? 'صباح الخير'
           : (hh >= 12 && hh < 17) ? 'طاب يومك'
           : (hh >= 17 && hh < 22) ? 'مساء الخير'
           : 'سهرة طيبة';

    /* شفتات اليوم */
    var today = dayOf(tk), todayTotal = 0, todayBits = [];
    for (var i = 0; i < ORDER.length; i++) {
      var n = (today[ORDER[i]] || []).length;
      todayTotal += n;
      todayBits.push('<span class="pill t-' + ORDER[i] + '" style="width:20px;flex:0 0 20px;font-size:10px">' + SH[ORDER[i]].short + '</span><span class="num" style="font-size:10.5px">' + n + '</span>');
    }

    /* التغطية */
    var cov = dashCoverage(tk);
    var pct = cov.need ? Math.min(100, Math.round(cov.got / cov.need * 100)) : 0;

    /* الأسبوع القادم */
    var chart = '', max = 1, weekTotal = 0, chartDays = [];
    for (var c = 0; c < 7; c++) {
      var ck = H.shiftKey(tk, c), cn = assignedCount(ck);
      chartDays.push({ k: ck, n: cn });
      if (cn > max) max = cn;
      weekTotal += cn;
    }
    chart = chartDays.map(function (d) {
      var p = (d.n > 0 ? Math.max(3, Math.round((max ? d.n / max : 0) * 90)) : 0);
      return '<button type="button" class="dbar' + (d.k === tk ? ' t-today' : '') + '" data-action="open-day" data-key="' + d.k +
        '" aria-label="' + fmtLong(d.k) + ' — ' + d.n + ' إسناد">' +
        '<span class="dbar-num num">' + d.n + '</span>' +
        '<span class="dbar-fill" style="height:' + p + 'px"></span>' +
        '<span class="dbar-lbl">' + DOW[H.parseKey(d.k).getDay()] + '</span></button>';
    }).join('');

    /* تغطية الشهر */
    var mi = monthInfo(), mdays = monthDays();
    var offset = (H.parseKey(H.key(mi.y, mi.m, 1)).getDay() + 1) % 7;
    var heat = '';
    for (var b = 0; b < offset; b++) heat += '<span class="dcell blank" aria-hidden="true"></span>';
    var full = 0, part = 0;
    for (var d = 1; d <= mdays; d++) {
      var dk = H.key(mi.y, mi.m, d), c2 = dashCoverage(dk);
      var r = c2.need ? c2.got / c2.need : 0;
      var cls = 'dcell';
      if (r >= 1) { cls += ' full'; full++; }
      else if (r > 0) { cls += ' part'; part++; }
      if (dk === tk) cls += ' today';
      heat += '<button type="button" class="' + cls + '" data-action="open-day" data-key="' + dk +
        '" aria-label="' + fmtLong(dk) + '">' + d + '</button>';
    }

    /* شفتاتي القادمة */
    var mine = [], keys = Object.keys(state.assignments).sort();
    for (var u = 0; u < keys.length && mine.length < 3; u++) {
      if (keys[u] < tk) continue;
      var t = myShiftOn(keys[u], state.me);
      if (t) mine.push({ k: keys[u], t: t });
    }
    var calHTML = ('<button type="button" class="cal-cta" data-action="ics-open">' +
      '<span class="cal-ico">' + dashIco('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M12 14v3"/>') + '</span>' +
      '<span class="cal-tx"><span class="cal-t">نبّهني قبل شفتاتي</span>' +
      '<span class="cal-s">أضف شفتاتك لتقويم هاتفك — تنبيه مضمون وبيشتغل بدون نت</span></span>' +
      '<span class="cal-go">إضافة</span></button>');

    var mineHTML = mine.length ? '<div class="card"><div class="sec-head"><span class="sec-title">شفتاتي القادمة</span>' +
      '<span class="sec-note">' + mine.length + ' شفت</span></div>' +
      mine.map(function (m) {
        return '<button type="button" class="pick-row" data-action="open-day" data-key="' + m.k + '">' +
          '<span class="pill t-' + m.t + '" style="width:26px;flex:0 0 26px">' + SH[m.t].short + '</span>' +
          '<span class="pick-main"><span class="pick-t">' + fmtLong(m.k) + '</span>' +
          '<span class="pick-s">' + SH[m.t].label + ' · <span class="num rng">' + timeLabel(m.t) + '</span></span></span>' +
          '<span class="pick-chev">›</span></button>';
      }).join('') + '</div>' : '';

    box.innerHTML = quickRow() +

      leadShiftCard() +
      presenceCard() +

      '<div class="cal-cta-wrap">' + calHTML + '</div>' +

      '<div class="dash-stats">' +

        '<div class="dcard feature ' + (cov.short > 0 ? 't-warn' : 't-ok') + '">' +
          '<div class="dc-top">' + dashIco('<path d="M4 18V9M10 18V5M16 18v-6M22 18H2"/>') +
          '<span class="dc-tag">' + dowName(tk) + ' ' + fmtShort(tk) + '</span></div>' +
          '<div class="dc-feat-row">' +
            '<div class="dc-num big num">' + pct + '<span class="dc-pct">%</span></div>' +
            '<div class="dc-feat-meta">' +
              '<div class="dc-lbl">تغطية اليوم</div>' +
              '<div class="dc-sub num">' + cov.got + ' من ' + cov.need + ' مطلوبة' + (cov.short > 0 ? ' · ناقص ' + cov.short : '') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="dc-bar"><i style="width:' + pct + '%"></i></div></div>' +

        '<div class="dcard">' + dashIco('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.5 14.6c2.6-.4 5 1.4 5 4.4"/>') +
          '<div class="dc-num num">' + D.STAFF.length + '</div><div class="dc-lbl">إجمالي الطاقم</div>' +
          '<div class="dc-sub">حسابات مسجّلة في القسم</div></div>' +

        '<div class="dcard">' + dashIco('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>') +
          '<div class="dc-num num">' + todayTotal + '</div><div class="dc-lbl">إسنادات اليوم</div>' +
          '<div class="dc-sub dc-bits">' + todayBits.join('') + '</div></div>' +

        '<div class="dcard">' + dashIco('<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8.5"/>') +
          '<div class="dc-num num">' + weekTotal + '</div><div class="dc-lbl">إسنادات الأسبوع</div>' +
          '<div class="dc-sub">من اليوم حتى ٧ أيام</div></div>' +

        '<div class="dcard">' + dashIco('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/><path d="M12 14v3"/>') +
          '<div class="dc-num num">' + part + '</div><div class="dc-lbl">أيام ناقصة</div>' +
          '<div class="dc-sub">من ' + mdays + ' يوماً هذا الشهر</div></div>' +
      '</div>' +

      '<div class="card"><div class="sec-head"><span class="sec-title">إسنادات الأسبوع</span>' +
        '<span class="sec-note">الضغط على العمود يفتح اليوم</span></div>' +
        '<div class="dash-chart">' + chart + '</div></div>' +

      assistMonthChart() +
      monthChartHTML(tk) +
      '<div class="card"><div class="sec-head"><span class="sec-title">تغطية ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
        '<span class="sec-note"><span class="num">' + full + '</span> يوم مكتمل</span></div>' +
        '<div class="dash-month">' + heat + '</div>' +
        '<div class="dash-legend"><span><i style="background:rgba(80,217,201,.7)"></i>مكتمل</span>' +
        '<span><i style="background:rgba(240,169,90,.7)"></i>ناقص</span>' +
        '<span><i style="background:var(--fill-4)"></i>فارغ</span></div></div>' +

      mineHTML +
      walletCardHTML();

    if (!box.__ptr) {
      box.__ptr = 1;
      box.addEventListener('pointermove', function (e) {
        var c = e.target && e.target.closest ? e.target.closest('.dcard,.dash-hero,.card') : null;
        if (!c) return;
        var r = c.getBoundingClientRect();
        c.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
        c.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
      }, { passive: true });
    }
    if (!box.__msync) {
      box.__msync = 1;
      box.addEventListener('scroll', function (e) {
        var s = e.target;
        if (!s || !s.classList || !s.classList.contains('mscroll')) return;
        var all = box.querySelectorAll('.mscroll');
        for (var i = 0; i < all.length; i++) {
          if (all[i] !== s && all[i].scrollLeft !== s.scrollLeft) all[i].scrollLeft = s.scrollLeft;
        }
        markScrollEnd(all);
      }, true);
    }
    var msc = box.querySelectorAll('.mscroll');
    for (var msi = 0; msi < msc.length; msi++) msc[msi].scrollLeft = 0;
    markScrollEnd(msc);

  }

  /* ---------- القسم ---------- */
  var dept = { q: '', type: 'all', day: null };

  function shortDay(k) {
    var day = dayOf(k), short = false;
    for (var i = 0; i < ORDER.length; i++) {
      var _n = D.REQUIREMENT[ORDER[i]] || 0;
      if (_n && (day[ORDER[i]] || []).length < _n) short = true;
    }
    return short;
  }

  function renderDept() {
    var mi = monthInfo(), days = monthDays();
    var sel = dept.day;
    if (!sel || sel.slice(0, 7) !== H.key(mi.y, mi.m, 1).slice(0, 7)) {
      sel = (D.TODAY.y === mi.y && D.TODAY.m === mi.m) ? todayKey() : H.key(mi.y, mi.m, 1);
      dept.day = sel;
    }
    var q = dept.q.trim();
    var typeFilter = dept.type;

    /* شريط تغطية الشهر */
    var strip = '';
    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      var cls = 'cov-chip' + (shortDay(k) ? ' bad' : '') + (k === sel ? ' sel' : '') + (isToday(k) ? ' today' : '');
      strip += '<button type="button" class="' + cls + '" data-action="dept-day" data-key="' + k + '">' +
        '<span class="cd-num num">' + d + '</span>' +
        '<span class="cd-dow">' + SHORT_DOW[H.parseKey(k).getDay()] + '</span>' +
        '<span class="cd-cov num">' + assignedCount(k) + '</span></button>';
    }

    var head = '<div class="card card-tight" style="margin-bottom:10px">' +
      '<div class="sec-head"><span class="sec-title">القسم — ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
      '<span class="sec-note"><span class="num">' + D.STAFF.length + '</span> عضو</span></div>' +
      '<div class="search-row">' +
        '<input class="f-in" id="deptSearch" type="search" inputmode="search" placeholder="بحث بالاسم…" value="' + esc(dept.q) + '">' +
      '</div>' +
      '<div class="chips">' +
        ['all'].concat(ORDER).map(function (t) {
          var on = dept.type === t;
          var lbl = t === 'all' ? 'كل الشفتات' : SH[t].label;
          return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-action="dept-type" data-type="' + t + '">' + lbl + '</button>';
        }).join('') +
      '</div>' +
      '<div class="day-strip">' + strip + '</div>' +
    '</div>';

    var selLong = fmtLong(sel);
    var body = '';

    if (q) {
      /* نتائج البحث بالاسم */
      var needle = q.replace(/[\u064B-\u0652]/g, '');
      var matches = D.STAFF.filter(function (n) {
        var nm = n.name.replace(/[\u064B-\u0652]/g, '');
        return nm.indexOf(needle) !== -1;
      });
      if (typeFilter !== 'all') {
        matches = matches.filter(function (n) { return myShiftOn(sel, n.id) === typeFilter; });
      }
      var rows = matches.slice(0, 40).map(function (n) {
        var t = myShiftOn(sel, n.id);
        var next = [];
        var keys = Object.keys(state.assignments).sort();
        for (var i = 0; i < keys.length && next.length < 2; i++) {
          if (keys[i] <= sel) continue;
          var nt = myShiftOn(keys[i], n.id);
          if (nt) next.push(fmtShort(keys[i]) + ' · ' + SH[nt].label);
        }
        return '<button type="button" class="pick-row" data-action="open-day" data-key="' + sel + '">' +
          '<span class="pa" style="width:30px;height:30px;flex:0 0 30px">' + initials(n.name) + '</span>' +
          '<span class="pick-main"><span class="pick-t">' + esc(n.name) + '</span>' +
          '<span class="pick-s">' + esc(n.job) + (next.length ? ' · ' + next.join(' · ') : '') + '</span></span>' +
          (t ? '<span class="pill ' + t + '">' + SH[t].short + '</span>' : '<span class="small muted">لا شفت</span>') +
          '</button>';
      }).join('');
      body = '<div class="card" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">نتائج البحث</span>' +
        '<span class="sec-note">' + fmtLong(sel) + ' · <span class="num">' + matches.length + '</span></span></div>' +
        (rows || '<div class="empty-state"><b>لا توجد نتيجة</b>يمكن البحث بجزء من الاسم</div>') +
        '</div>';
    } else {
      /* شفتات اليوم المختار */
      body = ORDER.map(function (t) {
        if (typeFilter !== 'all' && typeFilter !== t) return '';
        var list = (dayOf(sel)[t] || []);
        var need = D.REQUIREMENT[t] || 0;
        var okCls = (need && list.length >= need) ? 'ok' : 'short';
        var people = list.map(function (id) {
          var n = nurseById(id);
          return '<span class="person' + (id === state.me ? ' me' : '') + '">' +
            '<span class="pa">' + initials(n.name) + '</span>' + esc(n.name.split(' ').slice(0, 2).join(' ')) +
            dupTag(sel, id) + '</span>';
        }).join('');
        return '<div class="shift-block ' + t + '" style="margin-bottom:10px">' +
          '<div class="sb-head">' +
            '<span class="sb-badge ' + t + '">' + SH[t].short + '</span>' +
            '<span><span class="sb-name">' + SH[t].label + '</span>' +
            '<span class="sb-time num rng" style="display:block">' + timeLabel(t) + (SH[t].overnight ? ' (+1)' : '') + '</span></span>' +
            '<span class="sb-count ' + okCls + ' num">' + list.length + ' / ' + (need || '—') + '</span>' +
            ((need && list.length >= need) ? '<span class="sb-full">مكتمل</span>' : '') +
          '</div>' +
          '<div class="duty-wrap">' + dutyRowHTML(sel, t, false) + '</div>' +
          '<div class="roster-list">' + (people || '<span class="small muted">لا يوجد تعيين</span>') + '</div>' +
        '</div>';
      }).join('');
      body = '<div class="card">' +
        '<div class="sec-head"><span class="sec-title">' + selLong + '</span>' +
        '<span class="sec-note">إجمالي <span class="num">' + assignedCount(sel) + '</span> من <span class="num">' + requiredCount() + '</span>' +
        (isDraft(sel) ? ' · مسودة' : '') + '</span></div>' + body + '</div>';
    }

    $('#view-dept').innerHTML = demoNote() + head + body +
      '<div class="dept-hint">الأحمر في الشريط يعني يوماً أقل من الحد الأدنى للتغطية · الضغط على اليوم يعرضه</div>';

    var selChip = $('#view-dept .cov-chip.sel');
    if (selChip && selChip.scrollIntoView) {
      try { selChip.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { }
    }

    var inp = $('#deptSearch');
    if (inp) {
      inp.addEventListener('input', function () {
        dept.q = inp.value;
        renderDept();
        var again = $('#deptSearch');
        if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
      });
    }
  }
  /* ---------- الإدارة ---------- */
  var SHORT_DOW = ['أحد', 'اثن', 'ثلا', 'أرب', 'خمي', 'جمع', 'سبت'];

  function dayStatus(k) {
    var day = dayOf(k), ok = true, any = false;
    for (var i = 0; i < ORDER.length; i++) {
      var c = day[ORDER[i]].length;
      if (c) any = true;
      var _nn = D.REQUIREMENT[ORDER[i]] || 0;
      if (_nn && c < _nn) ok = false;
    }
    return { full: ok && any, any: any };
  }


  /* ---------- إعدادات القسم (تُحرَّر من التطبيق ولا تُثبَّت في الكود) ---------- */
  function loadDeptSettings() {
    return db.collection('settings').doc('dept').get().then(function (doc) {
      if (!doc.exists) { ensureStaff(true); return; }
      var st = doc.data() || {};
      state.staffVer = st.staffVer || 0;
      state.lockVer = st.lockVer || 0;
      /* أول مرة: رئيسة التمريض تُثبّت الختم مرة واحدة، فتُقرأ قائمة الطاقم من ذاكرة
         الجهاز بعدها حتى يتغيّر الطاقم. (الكتابة على settings محصورة بالرئيسة) */
      if (!st.staffVer && state.role === 'head') {
        var v0 = Date.now();
        state.staffVer = v0;
        try { db.collection('settings').doc('dept').set({ staffVer: v0 }, { merge: true }).catch(function () { }); } catch (e) { }
      }
      if (st.name) D.setDept(st.name);
      if (st.shifts) D.setShifts(st.shifts);
      D.setLimits(st.min, st.max);
      if (st.rest !== undefined && st.rest !== null) D.setRest(st.rest);
      if (st.maxNights !== undefined && st.maxNights !== null) D.setMaxNights(st.maxNights);
      if (st.maxWeek !== undefined && st.maxWeek !== null) D.setMaxWeek(st.maxWeek);
      render();
      ensureStaff();
      ensureLocks();
    }).catch(function (e) { if (window.console) console.error(e); ensureStaff(true); ensureLocks(true); });
  }

  /* ---------- سجل التغييرات: قراءة فقط من التطبيق ---------- */
  function logChange(kind, detail, extra) {
    var who = nurseById(state.me) || {};
    var doc = {
      at: nowTs(),
      by: state.me,
      byUid: state.uid,
      byName: who.name || '',
      kind: kind,
      detail: detail || ''
    };
    if (extra) { Object.keys(extra).forEach(function (k) { doc[k] = extra[k]; }); }
    db.collection('changelog').add(doc).catch(function () {});
  }
  function openChangeLog() {
    var box = 'changeLogRows';
    openSheet(sheetHead('سجل التغييرات', 'قراءة فقط') +
      '<div style="display:flex;gap:8px;margin-bottom:8px">' +
        '<select class="gate-in" id="clWho" style="flex:1;min-width:0">' +
          '<option value="">كل الأشخاص</option>' +
          ((D.STAFF || []).map(function (n) { return '<option value="' + esc(n.id) + '">' + esc(n.name) + '</option>'; }).join('')) +
          '<option value="' + esc(D.HEAD.id) + '">' + esc(D.HEAD.name) + '</option>' +
        '</select>' +
        '<input class="gate-in" id="clDay" type="date" style="flex:0 0 130px">' +
      '</div>' +
      '<div id="' + box + '"><div class="small muted">جارٍ التحميل…</div></div>');
    var sel = document.getElementById('clWho'), dayEl = document.getElementById('clDay');
    if (sel) sel.onchange = loadChangeLog;
    if (dayEl) dayEl.onchange = loadChangeLog;
    loadChangeLog();
  }
  function loadChangeLog() {
    var box = document.getElementById('changeLogRows');
    if (!box) return;
    var who = (document.getElementById('clWho') || {}).value || '';
    var day = (document.getElementById('clDay') || {}).value || '';
    db.collection('changelog').orderBy('at', 'desc').limit(200).get().then(function (qs) {
      var rows = [];
      qs.forEach(function (d) {
        var v = d.data() || {};
        if (who && v.by !== who) return;
        if (day) {
          var t = v.at && v.at.toDate ? v.at.toDate() : null;
          if (!t) return;
          var k = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
          if (k !== day) return;
        }
        var t2 = v.at && v.at.toDate ? v.at.toDate() : null;
        var when = t2 ? (t2.toLocaleDateString('ar-EG') + ' · ' + clock12Date(t2)) : '';
        rows.push('<div class="pick-row" style="cursor:default"><span class="pick-main">' +
          '<span class="pick-t">' + esc(v.detail || v.kind || '') + '</span>' +
          '<span class="pick-s">' + esc(v.byName || v.by || '') + ' · ' + esc(when) + '</span></span></div>');
      });
      box.innerHTML = rows.length ? rows.join('') : '<div class="small muted">لا يوجد شيء في هذا النطاق</div>';
    }).catch(function (e) {
      if (window.console) console.error(e);
      box.innerHTML = '<div class="small muted">تعذّر تحميل السجل</div>';
    });
  }
  function deptSettingsCard() {
    return '<div class="card card-tight" style="margin-bottom:10px;display:flex;gap:10px;align-items:center">' +
      '<div style="flex:1;min-width:0"><div class="sec-title">إعدادات القسم</div>' +
      '<div class="small muted">الاسم وساعات الشفتات والحد الأدنى والأقصى والراحة</div></div>' +
      '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="dept-settings">تعديل</button></div>';
  }

  function accountsCard() {
    return '<div class="card card-tight" style="margin-bottom:10px;display:flex;gap:10px;align-items:center">' +
      '<div style="flex:1;min-width:0"><div class="sec-title">إدارة الحسابات</div>' +
      '<div class="small muted">من له حساب، وإنشاء حساب، وإعادة تعيين كلمة المرور</div></div>' +
      '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="accounts-open">إدارة</button></div>';
  }

  /* ---------- إدارة الحسابات ---------- */
  function openAccounts() {
    openSheet(sheetHead('إدارة الحسابات', 'إنشاء الحساب أو كلمة مرور مؤقتة جديدة') +
      '<input class="gate-in" id="accSearch" placeholder="بحث بالاسم أو الكود" style="margin-bottom:10px">' +
      '<div class="small muted" style="margin-bottom:8px">«إعادة تعيين» تُنشئ كلمة مرور مؤقتة جديدة تظهر مرة واحدة على هذه الشاشة، ويُطلب تغييرها في أول دخول.</div>' +
      '<div id="accList"><div class="dist-empty">جارٍ التحميل…</div></div>');
    var inp = document.getElementById('accSearch');
    if (inp) inp.addEventListener('input', function () { renderAccounts(inp.value.trim()); });
    loadCodes().then(function () { renderAccounts(''); });
  }

  var __codes = null;
  function loadCodes() {
    return db.collection('codes').get().then(function (qs) {
      __codes = {};
      qs.forEach(function (d) { __codes[d.id] = d.data() || {}; });
      return __codes;
    }).catch(function (e) { if (window.console) console.error(e); __codes = {}; return __codes; });
  }

  /* كل من له سجل كادر: أعضاء الطاقم والإشراف */
  /* ---------- من المتصل الآن ----------
     مصدر الحضور معزول هنا: لو احتجناه لاحقاً على Firestore بدل Realtime Database
     يتغيّر هذا الجزء وحده، ولوحة العرض لا تتغيّر.
     الحضور بمفتاح uid: presence/{uid} = {staffId, online, last}.
     كتابتان في الجلسة: واحدة عند الاتصال وواحدة عند الانقطاع (onDisconnect). */
  var PRES = { by: {}, ready: false, on: false };
  /* متصل = آخر نبضة أقل من خمس دقائق. النبضة كل أربع دقائق أثناء فتح التطبيق. */
  var PRES_WIN = 5 * 60 * 1000, PRES_BEAT = 4 * 60 * 1000;

  function presenceRef() { return rtdb.ref('presence/' + state.uid); }

  function startPresence() {
    if (!rtdb || !state.uid || PRES.on) return;
    PRES.on = true;
    rtdb.ref('.info/connected').on('value', function (s) {
      if (s.val() !== true) return;
      var ref = presenceRef();
      ref.onDisconnect().set({
        staffId: state.me, online: false, last: firebase.database.ServerValue.TIMESTAMP
      }).then(function () {
        ref.set({ staffId: state.me, online: true, last: firebase.database.ServerValue.TIMESTAMP });
      }).catch(function () { });
    });
    var beat = function () {
      if (document.hidden) return;
      presenceRef().set({ staffId: state.me, online: true, last: firebase.database.ServerValue.TIMESTAMP }).catch(function () { });
    };
    setInterval(beat, PRES_BEAT);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) beat(); });
    window.addEventListener('focus', beat);
    rtdb.ref('presence').on('value', function (s) {
      var v = s.val() || {}, out = {};
      Object.keys(v).forEach(function (k) {
        var p = v[k] || {};
        if (!p.staffId) return;
        var last = p.last || 0;
        out[p.staffId] = { online: !!p.online && (Date.now() - last) < PRES_WIN, last: last };
      });
      PRES.by = out;
      var el = document.getElementById('view-staff');
      if (el && el.offsetParent !== null && (state.role === 'head' || state.role === 'supervisor')) renderStaff();
    }, function () { });
  }

  function relTime(ms) {
    if (!ms) return 'ما دخلش';
    var diff = Date.now() - ms;
    if (diff < 60000) return 'الآن';
    var m = Math.floor(diff / 60000);
    if (m < 60) {
      if (m === 1) return 'من دقيقة';
      if (m === 2) return 'من دقيقتين';
      if (m <= 10) return 'من ' + m + ' دقايق';
      return 'من ' + m + ' دقيقة';
    }
    var h = Math.floor(m / 60);
    if (h < 24) {
      if (h === 1) return 'من ساعة';
      if (h === 2) return 'من ساعتين';
      return 'من ' + h + ' ساعات';
    }
    var d = new Date(ms), n = new Date(), y = new Date(n.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return 'امبارح ' + clock12Date(d);
    var dd = Math.floor(h / 24);
    if (dd < 7) return 'من ' + dd + ' أيام';
    return d.getDate() + '/' + (d.getMonth() + 1) + ' · ' + clock12Date(d);
  }

  /* شفت العضو اليوم، لعرضه بجانب اسمه في قائمة المتصلين */
  function shiftToday(id) {
    var tk = todayKey(), day = dayOf(tk), F = ['day', 'morning', 'afternoon', 'night'];
    for (var i = 0; i < F.length; i++) {
      var arr = day[F[i]] || [];
      if (arr.indexOf(id) >= 0) {
        var sh = SH[ORDER[i]] || {};
        return sh.short || sh.label || '';
      }
    }
    return '';
  }

  /* شفت العضو اليوم بأي دور: ممرض من أيام الشفتات، مساعد من توزيعة المساعدين */
  function shiftTodayAny(n) {
    var id = n && n.id;
    if (!id) return '';
    var sh = shiftToday(id);
    if (sh) return sh;
    var a = assistMapOf(todayKey()) || {};
    if ((a.day || []).indexOf(id) >= 0) return (SH.day || {}).short || 'L';
    if ((a.night || []).indexOf(id) >= 0) return (SH.night || {}).short || 'N';
    return '';
  }

  function presenceRows() {
    var people = (D.SUPERVISORS || []).concat(D.STAFF || []).concat(D.ASSISTANTS || []).concat(D.ASUPS || []);
    if (D.HEAD) people = people.concat([D.HEAD]);
    var rows = people.map(function (n) {
      var p = PRES.by[n.id] || null;
      return { n: n, on: !!(p && p.online), last: (p && p.last) || 0 };
    });
    rows.sort(function (x, y) {
      if (x.on !== y.on) return x.on ? -1 : 1;
      if (y.last !== x.last) return y.last - x.last;
      return String(x.n.name || '').localeCompare(String(y.n.name || ''), 'ar');
    });
    return rows;
  }

  function presInitial(name) {
    var t = String(name || '?').trim();
    return t.charAt(0);
  }

  function presenceCard() {
    if (state.role !== 'head' && state.role !== 'supervisor') return '';
    var rows = presenceRows();
    var on = rows.filter(function (r) { return r.on; });
    var av = on.slice(0, 4).map(function (r) {
      return '<span class="pav">' + esc(presInitial(r.n.name)) + '</span>';
    }).join('');
    if (on.length > 4) av += '<span class="pav more num">+' + (on.length - 4) + '</span>';
    return '<button type="button" class="card pres-card" data-action="presence">' +
      '<span class="pres-ico"><span class="pres-dot"></span></span>' +
      '<span class="pres-main"><span class="pres-t">متصل الآن</span>' +
      '<span class="pres-s"><span class="num">' + on.length + '</span> من <span class="num">' + rows.length + '</span> في القسم</span></span>' +
      '<span class="pres-av">' + (av || '<span class="pav empty">—</span>') + '</span>' +
      '<span class="pick-chev">›</span></button>';
  }

  function openPresenceSheet() {
    var rows = presenceRows();
    var on = rows.filter(function (r) { return r.on; });
    var off = rows.filter(function (r) { return !r.on; });
    var row = function (r) {
      var sh = shiftTodayAny(r.n);
      var right = r.on
        ? '<span class="pres-live">متصل الآن</span>'
        : '<span class="num pres-when">' + esc(relTime(r.last)) + '</span>';
      return '<div class="pick-row pres-row">' +
        '<span class="pav1 ' + (r.on ? 'on' : '') + '">' + esc(presInitial(r.n.name)) + '</span>' +
        '<span class="pick-main"><span class="pick-t">' + esc(r.n.name || '') + '</span>' +
        (sh ? '<span class="pick-s">شفت ' + esc(sh) + '</span>' : '') + '</span>' + right + '</div>';
    };
    openSheet(sheetHead('مين معانا دلوقتي',
      '<span class="num">' + on.length + '</span> متصل من <span class="num">' + rows.length + '</span>') +
      (on.length
        ? '<div class="sheet-sec">متصل الآن</div>' + on.map(row).join('')
        : '<div class="empty-state"><b>مفيش حد متصل دلوقتي</b></div>') +
      (off.length ? '<div class="sheet-sec">آخر ظهور</div>' + off.map(row).join('') : ''));
  }

  function staffPool() {
    return (D.SUPERVISORS || []).concat(D.STAFF || []);
  }
  /* شاشة الحسابات: الطاقم والإشراف والمساعدون ومشرفهم */
  function accountPool() {
    return (D.SUPERVISORS || []).concat(D.STAFF || []).concat(D.ASSISTANTS || []).concat(D.ASUPS || []);
  }
  function roleBadge(n) {
    if (n.role === 'supervisor') return '<span class="sup-badge">' + gsel(n.id, 'مشرف', 'مشرفة', 'إشراف') + '</span>';
    if (n.role === 'assistant') return '<span class="sup-badge">' + gsel(n.id, 'مساعد', 'مساعدة', 'مساعد') + '</span>';
    if (n.role === 'asup') return '<span class="sup-badge">' + gsel(n.id, 'مشرف مساعدين', 'مشرفة مساعدين', 'مشرف مساعدين') + '</span>';
    return '';
  }
  function roleLabelShort(n) {
    if (n && n.role === 'supervisor') return gsel(n.id, 'مشرف', 'مشرفة', 'إشراف');
    if (n && n.role === 'asup') return gsel(n.id, 'مشرف مساعدين', 'مشرفة مساعدين', 'إشراف مساعدين');
    if (n && n.role === 'assistant') return gsel(n.id, 'مساعد', 'مساعدة', 'عضو');
    return gsel(n && n.id, 'ممرض', 'ممرضة', 'عضو');
  }

  function renderAccounts(q) {
    var box = document.getElementById('accList');
    if (!box) return;
    var byStaff = {};
    Object.keys(__codes || {}).forEach(function (code) {
      var v = __codes[code] || {};
      if (v.staffId) byStaff[v.staffId] = code;
    });
    var match = function (n) {
      if (!q) return true;
      return (n.name || '').indexOf(q) >= 0 || (n.id || '').indexOf(q) >= 0 || (byStaff[n.id] || '').indexOf(q) >= 0;
    };
    var groups = [
      { title: 'فريق التمريض', people: (D.SUPERVISORS || []).concat(D.STAFF || []).filter(match) },
      { title: 'مساعدو التمريض', people: (D.ASSISTANTS || []).filter(match) },
      { title: 'مشرف المساعدين', people: (D.ASUPS || []).filter(match) }
    ];
    var rowsOf = function (n) {
      var code = byStaff[n.id];
      return '<div class="acc-row">' +
        '<div class="acc-main"><div class="acc-name">' + esc(n.name) + roleBadge(n) + '</div>' +
        '<div class="acc-sub">' + (code ? 'الحساب: ' + esc(code) + ' · ' + esc((__codes[code] || {}).email || '') : 'بلا حساب') + '</div></div>' +
        '<button type="button" class="btn btn-ghost" style="min-height:34px;font-size:11.5px" data-action="view-profile" data-id="' + esc(n.id) + '">بيانات</button>' +
        (code
          ? '<button type="button" class="btn btn-ghost" style="min-height:34px;font-size:11.5px" data-action="acc-reset" data-staff="' + esc(n.id) + '">إعادة تعيين</button>'
          : '<button type="button" class="btn btn-primary" style="min-height:34px;font-size:11.5px" data-action="acc-create" data-staff="' + esc(n.id) + '">إنشاء حساب</button>') +
        '</div>';
    };
    var html = groups.map(function (g) {
      if (!g.people.length) return '';
      return '<div class="acc-group"><div class="acc-group-h">' + g.title +
        ' <span class="num">' + g.people.length + '</span></div>' +
        g.people.map(rowsOf).join('') + '</div>';
    }).join('');
    box.innerHTML = html || '<div class="dist-empty">لا نتائج</div>';
  }

  /* ---------- الحسابات: إنشاء كامل في خطوة واحدة ----------
     الحساب = مستخدم مصادقة + وثيقة كود + وثيقة users مربوطة بسجل الكادر + ربط الكادر بالـ uid.
     ناقص أي جزء = حساب لا يستطيع الدخول. */
  function tempPassword() {
    return 'r' + Math.random().toString(36).slice(2, 8) + Math.floor(Math.random() * 90 + 10);
  }
  function creatorApp() {
    try { return firebase.app('accCreator'); }
    catch (e) { return firebase.initializeApp(window.FIREBASE_CONFIG, 'accCreator'); }
  }
  function accountSheet(title, sub, code, pass, note) {
    openSheet(sheetHead(title, esc(sub)) +
      '<div class="gate-lbl">الكود</div><div class="acc-out num">' + esc(code) + '</div>' +
      '<div class="gate-lbl">كلمة المرور المؤقتة</div><div class="acc-out num">' + esc(pass) + '</div>' +
      '<div class="dist-empty" style="margin:8px 0">' + note + '</div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="accounts-open">تم</button>');
  }

  /* دور الحساب في users يجب أن يطابق دور سجل الكادر حرفياً:
     head / supervisor / assistant / asup، وأي شيء آخر = nurse.
     كان يُختصر إلى supervisor أو nurse، فإعادة تعيين حساب مساعد أو مشرف مساعد
     تُنشئ الحساب بدور nurse وتُفقد صلاحياته (رغبات المساعدين، شاشة الإشراف المساعد). */
  function appRoleOf(n) {
    var r = n && n.role;
    if (r === 'head' || r === 'supervisor' || r === 'assistant' || r === 'asup') return r;
    return 'nurse';
  }

  function createAccount(staffId, rec) {
    var n = rec || nurseById(staffId);
    var code = n.code || staffId;
    var email = code + '@rota.local';
    var role = appRoleOf(n);
    var pass = tempPassword();
    var sec = creatorApp(), uid = '';
    return sec.auth().createUserWithEmailAndPassword(email, pass).then(function (cred) {
      uid = cred.user.uid;
      return sec.auth().signOut();
    }).then(function () {
      var batch = db.batch();
      batch.set(db.collection('codes').doc(code), { staffId: staffId, email: email }, { merge: true });
      batch.set(db.collection(USERS).doc(uid), {
        nurseId: staffId, role: role, email: email, name: n.name,
        mustChangePassword: true, notify: false
      }, { merge: true });
      batch.set(db.collection(STAFF).doc(staffId), { uid: uid, email: email, code: code }, { merge: true });
      return batch.commit();
    }).then(function () {
      bumpStaffVer();
      logChange('account', 'إنشاء حساب ' + n.name + ' (' + code + ')', {});
      accountSheet('تم إنشاء الحساب', n.name + ' · ' + roleLabelShort(n), code, pass,
        'تُسلَّم مرة واحدة فقط، ويُطلب تغييرها في أول دخول.');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast(e && e.code === 'auth/email-already-in-use'
        ? 'البريد مستخدم بالفعل — استخدام «كلمة مرور جديدة»'
        : 'تعذّر إنشاء الحساب');
    });
  }

  /* كلمة مرور جديدة: الواجهة لا تستطيع تغيير كلمة مرور حساب آخر ولا حذفه،
     فتُنشأ بيانات دخول جديدة ببريد جديد، وتُعاد توجيه وثيقة الكود وسجل الكادر إليها،
     ويُحذف ملف users القديم. الحساب القديم يبقى بلا كود يشير إليه فلا يُستخدم. */
  function reissueAccount(staffId) {
    var n = nurseById(staffId);
    var code = n.code || staffId;
    var oldEmail = (__codes && __codes[code] && __codes[code].email) || (code + '@rota.local');
    var email = code + '.' + Date.now().toString(36) + '@rota.local';
    var role = appRoleOf(n);
    var pass = tempPassword();
    var oldUid = n.uid || '';
    var sec = creatorApp(), uid = '';
    return sec.auth().createUserWithEmailAndPassword(email, pass).then(function (cred) {
      uid = cred.user.uid;
      return sec.auth().signOut();
    }).then(function () {
      var batch = db.batch();
      batch.set(db.collection('codes').doc(code), { staffId: staffId, email: email }, { merge: true });
      batch.set(db.collection(USERS).doc(uid), {
        nurseId: staffId, role: role, email: email, name: n.name,
        mustChangePassword: true, notify: false
      }, { merge: true });
      batch.set(db.collection(STAFF).doc(staffId), { uid: uid, email: email, code: code }, { merge: true });
      if (oldUid && oldUid !== uid) batch.delete(db.collection(USERS).doc(oldUid));
      return batch.commit();
    }).then(function () {
      bumpStaffVer();
      logChange('account', 'كلمة مرور جديدة ' + n.name + ' (' + code + ')', {});
      accountSheet('كلمة مرور جديدة', n.name + ' · ' + roleLabelShort(n), code, pass,
        'بيانات الدخول القديمة (' + esc(oldEmail) + ') لم يعد يشير إليها أي كود، فلا مدخل لها في التطبيق.');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر إنشاء كلمة مرور جديدة');
    });
  }

  function backupCard() {
    return '<div class="card card-tight" style="margin-bottom:10px;display:flex;gap:10px;align-items:center">' +
      '<div style="flex:1;min-width:0"><div class="sec-title">النسخ الاحتياطي</div>' +
      '<div class="small muted">نسخة من الجدول والتوزيعة والإعدادات</div></div>' +
      '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="backup-open">إدارة</button></div>';
  }
  function changeLogCard() {
    return '<div class="card card-tight" style="margin-bottom:10px;display:flex;gap:10px;align-items:center">' +
      '<div style="flex:1;min-width:0"><div class="sec-title">سجل التغييرات</div>' +
      '<div class="small muted">من غيّر ماذا ومتى — للقراءة فقط</div></div>' +
      '<button type="button" class="btn btn-ghost" style="min-height:40px;font-size:12.5px;padding:0 12px" data-action="changelog-open">عرض</button></div>';
  }

  /* ---------- النسخ الاحتياطي والاستعادة ---------- */
  var BACKUP_MAX = 5;
  var BACKUP_CHUNK = 550000;

  function openBackupSheet() {
    db.collection('backups').orderBy('at', 'desc').limit(BACKUP_MAX).get().then(function (qs) {
      var rows = [];
      qs.forEach(function (d) {
        var v = d.data() || {};
        rows.push('<div class="dist-row" style="grid-template-columns:1fr auto;margin-bottom:8px">' +
          '<div class="dist-main"><div class="dist-main-t">' + esc(fmtStamp(v.at)) + '</div>' +
          '<div class="dist-empty">' + (v.counts ? (v.counts.days + ' يوم · ' + v.counts.dists + ' توزيعة') : '') + '</div></div>' +
          '<button type="button" class="btn btn-ghost" style="min-height:38px;font-size:12px" data-action="backup-restore" data-id="' + d.id + '">استعادة</button></div>');
      });
      openSheet(sheetHead('النسخ الاحتياطي', 'آخر ' + BACKUP_MAX + ' نسخ') +
        '<button type="button" class="btn btn-primary btn-block" style="margin-bottom:12px" data-action="backup-create">إنشاء نسخة الآن</button>' +
        (rows.length ? rows.join('') : '<div class="dist-empty">لا توجد نسخ بعد.</div>'));
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر تحميل النسخ'); });
  }

  function stampNow() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' — ' + clock12Date(d);
  }
  function fmtStamp(ts) {
    try {
      var d;
      if (ts && ts.toDate) d = ts.toDate();
      else if (ts && typeof ts.seconds === 'number') d = new Date(ts.seconds * 1000);
      else d = new Date(ts);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' — ' + clock12Date(d);
    } catch (e) { return '—'; }
  }

  function createBackup() {
    toast('جارٍ إنشاء النسخة…');
    return Promise.all([
      db.collection('days').get(),
      db.collection('dists').get(),
      db.collection('settings').get(),
      db.collection('cases').doc('current').get(),
      db.collection('permits').get()
    ]).then(function (res) {
      var payload = { days: {}, dists: {}, settings: {}, cases: {}, permits: {}, at: Date.now() };
      res[0].forEach(function (d) { payload.days[d.id] = d.data(); });
      res[1].forEach(function (d) { payload.dists[d.id] = d.data(); });
      res[2].forEach(function (d) { payload.settings[d.id] = d.data(); });
      /* الحالات بيانات مرضى: لازم تكون في النسخة، مش الشيء الوحيد اللي بلا نسخة */
      if (res[3] && res[3].exists) payload.cases.current = res[3].data();
      res[4].forEach(function (d) { payload.permits[d.id] = d.data(); });
      var json = JSON.stringify(payload);
      var parts = [];
      for (var i = 0; i < json.length; i += BACKUP_CHUNK) parts.push(json.slice(i, i + BACKUP_CHUNK));
      var ref = db.collection('backups').doc();
      var meta = {
        at: nowTs(), by: state.uid, byName: (nurseById(state.me) || {}).name || '',
        size: json.length, chunks: parts.length,
        counts: { days: Object.keys(payload.days).length, dists: Object.keys(payload.dists).length, settings: Object.keys(payload.settings).length, cases: Object.keys(payload.cases).length, permits: Object.keys(payload.permits).length }
      };
      var writes = [ref.set(meta)];
      parts.forEach(function (txt, i) {
        writes.push(ref.collection('parts').doc('p' + i).set({ t: txt }));
      });
      return Promise.all(writes).then(function () { return ref.id; });
    }).then(function (id) {
      logChange('backup', 'نسخة احتياطية جديدة', {});
      return db.collection('backups').orderBy('at', 'desc').get().then(function (qs) {
        var ids = [];
        qs.forEach(function (d) { ids.push(d.id); });
        var old = ids.slice(BACKUP_MAX);
        return Promise.all(old.map(function (x) {
          return db.collection('backups').doc(x).collection('parts').get().then(function (ps) {
            return Promise.all([].map.call(ps.docs, function (p) { return p.ref.delete(); }));
          }).then(function () { return db.collection('backups').doc(x).delete(); });
        })).then(function () { return id; });
      });
    }).then(function () {
      toast('تم إنشاء النسخة');
      openBackupSheet();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر إنشاء النسخة'); });
  }

  function loadBackup(id) {
    return db.collection('backups').doc(id).get().then(function (d) {
      if (!d.exists) throw new Error('NO_BACKUP');
      var meta = d.data() || {};
      var ps = [];
      for (var i = 0; i < (meta.chunks || 0); i++) ps.push(d.ref.collection('parts').doc('p' + i).get());
      return Promise.all(ps).then(function (docs) {
        var json = docs.map(function (x) { return (x.data() || {}).t || ''; }).join('');
        return { meta: meta, data: JSON.parse(json) };
      });
    });
  }

  function openRestoreConfirm(id) {
    loadBackup(id).then(function (b) {
      var c = b.meta.counts || {};
      var ops = Object.keys(b.data.days || {}).length + Object.keys(b.data.dists || {}).length + Object.keys(b.data.settings || {}).length + Object.keys(b.data.cases || {}).length + Object.keys(b.data.permits || {}).length;
      openSheet(sheetHead('تأكيد الاستعادة', fmtStamp(b.meta.at)) +
        '<div class="dist-empty" style="margin-bottom:10px">ستُستبدل البيانات الحالية بالنسخة: ' +
        esc(String(c.days || 0)) + ' يوم، ' + esc(String(c.dists || 0)) + ' توزيعة، ' + esc(String(c.settings || 0)) + ' إعداد' +
        (c.cases ? '، ولوحة الحالات' : '') + (c.permits ? '، ' + esc(String(c.permits)) + ' تصريح' : '') + '. ' +
        'العملية تُنفَّذ دفعة واحدة، فلا تُطبَّق نصفها. الأيام السابقة لا تُستعاد لأن القواعد تحميها من التعديل.</div>' +
        (ops > 450 ? '<div class="dist-empty" style="color:#b91c1c">النسخة أكبر من حد العملية الواحدة — لن تُطبَّق.</div>'
          : '<button type="button" class="btn btn-primary btn-block" data-action="backup-restore-go" data-id="' + esc(id) + '">نعم، استعيدي هذه النسخة</button>') +
        '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="close-sheet">إلغاء</button>');
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر قراءة النسخة'); });
  }

  function runRestore(id) {
    loadBackup(id).then(function (b) {
      var batch = db.batch();
      var n = 0;
      var skippedDays = 0;
      Object.keys(b.data.days || {}).forEach(function (k) {
        if (k < todayKey()) { skippedDays++; return; }
        batch.set(db.collection('days').doc(k), b.data.days[k] || {}); n++;
      });
      var skipped = 0;
      Object.keys(b.data.dists || {}).forEach(function (k) {
        if (k < todayKey()) { skipped++; return; }
        batch.set(db.collection('dists').doc(k), b.data.dists[k] || {}); n++;
      });
      Object.keys(b.data.settings || {}).forEach(function (k) { batch.set(db.collection('settings').doc(k), b.data.settings[k] || {}); n++; });
      if (b.data.cases && b.data.cases.current) { batch.set(db.collection('cases').doc('current'), b.data.cases.current); n++; }
      Object.keys(b.data.permits || {}).forEach(function (k) { batch.set(db.collection('permits').doc(k), b.data.permits[k] || {}); n++; });
      if (n > 450) { toast('النسخة أكبر من حد العملية الواحدة'); return; }
      return batch.commit().then(function () {
        logChange('backup', 'استعادة نسخة', {});
        closeSheet();
        toast('تمت الاستعادة' + ((skipped + skippedDays) ? ' — تُرك ' + (skipped + skippedDays) + ' يوماً سابقاً كما هو' : ''));
        render();
      });
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّرت الاستعادة'); });
  }

  function openDeptSettings() {
    var sh = D.SHIFTS;
    var f = function (id, label, val, type) {
      return '<label class="gate-lbl">' + label + '</label>' +
        '<input class="gate-in" id="' + id + '" type="' + (type || 'text') + '" value="' + esc(String(val)) + '">';
    };
    openSheet(sheetHead('إعدادات القسم', 'تُطبَّق على كل الشاشات') +
      f('setName', 'اسم القسم', D.DEPT) +
      f('setDayStart', 'بداية Long', sh.day.start, 'time') +
      f('setDayEnd', 'نهاية Long', sh.day.end, 'time') +
      f('setNightStart', 'بداية Night', sh.night.start, 'time') +
      f('setNightEnd', 'نهاية Night', sh.night.end, 'time') +
      f('setMinDay', 'عدد Long المطلوب (سقف الشفت)', D.REQUIREMENT.day, 'number') +
      f('setMinNight', 'عدد Night المطلوب (سقف الشفت)', D.REQUIREMENT.night, 'number') +
      f('setMaxDay', 'أكثر عدد Long', D.MAXPER.day, 'number') +
      f('setMaxNight', 'أكثر عدد Night', D.MAXPER.night, 'number') +
      f('setRest', 'ساعات الراحة بين الشفتات', (D.REST === undefined ? 0 : D.REST), 'number') +
      f('setMaxNights', 'أقصى عدد ليالٍ متتالية', (D.MAXNIGHTS === undefined ? 0 : D.MAXNIGHTS), 'number') +
      f('setMaxWeek', 'أقصى ساعات في الأسبوع', (D.MAXWEEK === undefined ? 0 : D.MAXWEEK), 'number') +
      '<div class="small muted" style="margin:-6px 2px 12px">0 في أي خانة = إيقاف هذا التنبيه. القيم الثلاث على 0 معناها الإسناد بلا أي تنبيه. صفر في عدد الشفت = الشفت بلا سقف، والعدد المكتوب هو آخر حد يُقبل في الشفت.</div>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:12px" data-action="dept-save">حفظ الإعدادات</button>');
  }
  function saveDeptSettings() {
    var g = function (id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; };
    var payload = {
      name: g('setName'),
      shifts: {
        day: { start: g('setDayStart'), end: g('setDayEnd') },
        night: { start: g('setNightStart'), end: g('setNightEnd') }
      },
      min: { day: +g('setMinDay') || 0, night: +g('setMinNight') || 0 },
      max: { day: +g('setMaxDay') || 0, night: +g('setMaxNight') || 0 },
      rest: +g('setRest') || 0,
      maxNights: +g('setMaxNights') || 0,
      maxWeek: +g('setMaxWeek') || 0,
      updatedAt: nowTs(),
      updatedBy: state.me
    };
    db.collection('settings').doc('dept').set(payload, { merge: true }).then(function () {
      db.collection('changelog').add({
        at: nowTs(), by: state.me, byUid: state.uid, byName: (nurseById(state.me) || {}).name || '',
        kind: 'settings', detail: 'تعديل إعدادات القسم'
      }).catch(function () {});
      if (payload.name) D.setDept(payload.name);
      D.setShifts(payload.shifts);
      D.setLimits(payload.min, payload.max);
      D.setRest(payload.rest);
      D.setMaxNights(payload.maxNights);
      D.setMaxWeek(payload.maxWeek);
      closeSheet();
      toast('تم حفظ الإعدادات');
      render();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }
  /* أسبوع اليوم المختار: لحساب ساعات كل عضو كما تُعرض في صفوف الإسناد */
  function adminWeekHours(sel) {
    var base = H.parseKey(sel), back = (base.getDay() + 1) % 7, out = {};
    var wk = [];
    for (var i = 0; i < 7; i++) wk.push(shiftKey(sel, -back + i));
    D.STAFF.forEach(function (n) {
      var h = 0;
      wk.forEach(function (k) {
        var dd = state.assignments[k] || {};
        ORDER.forEach(function (t) { if ((dd[t] || []).indexOf(n.id) >= 0) h += (SH[t] && SH[t].hours) || 12; });
      });
      out[n.id] = h;
    });
    return out;
  }

  /* أربع كتل قابلة للطي: كل واحدة تعرض العدد والمطلوب وأسماء من عليها،
     ثم صفوفاً واضحة للإسناد والإزالة، وبعدها الباقي في صفوف واسعة باسم وكود وساعات الأسبوع. */
  /* ---------- مساعدو التمريض: إسناد الشفت في إعداد التوزيع ----------
     منفصل عن مواضع المساعدين (assist): ده مين على الشفت، وده دوره في الموضع. */
  function ashiftOf() {
    var a = state.ashift || {};
    return { day: (a.day || []).slice(), night: (a.night || []).slice() };
  }
  function loadAshift(k) {
    state.ashiftKey = k;
    return db.collection('dists').doc(k).get().then(function (doc) {
      var v = (doc.exists && doc.data()) || {};
      var a = v.assist || {};
      state.ashift = { day: (a.day || []).slice(), night: (a.night || []).slice() };
      var box = document.getElementById('assistBlocks');
      if (box && state.adminDay === k) box.innerHTML = assistBlocksHTML(k);
    }).catch(function (e) { if (window.console) console.error(e); });
  }
  function toggleAssistShift(k, t, id) {
    if (state.role === 'asup' && k < todayKey()) { toast('يوم منتهٍ — لا يمكن التعديل فيه'); return; }
    var cur = ashiftOf();
    var i = cur[t].indexOf(id);
    if (i >= 0) cur[t].splice(i, 1);
    else {
      if (assistCapOf(t) && cur[t].length >= assistCapOf(t)) {
        shiftFullNotice(k, t, cur[t].length, assistCapOf(t), true); return;
      }
      cur[t].push(id);
    }
    return db.collection('dists').doc(k).set({ assist: cur }, { merge: true }).then(function () {
      state.ashift = cur;
      var box = document.getElementById('assistBlocks');
      if (box) box.innerHTML = assistBlocksHTML(k);
      toast(i >= 0 ? 'أُزيل من شفت المساعدين' : 'أُضيف إلى شفت المساعدين');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر الحفظ');
    });
  }
  function assistBlocksHTML(sel) {
    var aq = (state.adminQ || '').trim().toLowerCase();
    var cur = ashiftOf();
    var pool = assistPool();
    var matchA = function (n) {
      if (!aq) return true;
      return String(n.name || '').indexOf(aq) !== -1 || String(n.code || '').toLowerCase().indexOf(aq) !== -1;
    };
    return (D.ASSIST_SHIFTS || []).map(function (t) {
      var list = cur[t] || [];
      var need = (D.ASSIST_CAP || {})[t] || 0;
      var okCls = list.length >= need ? 'ok' : 'short';
      var full = need > 0 && list.length >= need;
      var assigned = list.map(function (id) { return { id: id, name: assistName(id) }; });
      var free = pool.filter(function (n) { return list.indexOf(n.id) === -1 && matchA(n); });
      var shown = aq ? assigned.filter(matchA) : assigned;
      var rows = shown.map(function (n) {
        return '<button type="button" class="an-row on t-' + t + '" data-action="toggle-assist" data-key="' + sel +
          '" data-type="' + t + '" data-nurse="' + esc(n.id) + '" aria-pressed="true">' +
          '<span class="an-name">' + esc(n.name) + '</span>' +
          '<span class="an-code num">' + esc(n.id) + '</span>' +
          '<span class="an-x" aria-hidden="true">✕</span></button>';
      }).join('');
      var freeRows = free.map(function (n) {
        return '<button type="button" class="an-row' + (full ? ' lock' : '') + '" data-action="toggle-assist" data-key="' + sel +
          '" data-type="' + t + '" data-nurse="' + esc(n.id) + '" aria-pressed="false">' +
          '<span class="an-name">' + esc(n.name) + '</span>' +
          '<span class="an-code num">' + esc(n.code || n.id) + '</span></button>';
      }).join('');
      var openA = (state.adminOpenAssist === t) || !!aq;
      var namesA = assigned.slice(0, 3).map(function (x) { return x.name; }).join('، ');
      var moreA = assigned.length > 3 ? ' +' + (assigned.length - 3) : '';
      return '<div class="shift-block ' + t + (openA ? ' open' : '') + (full ? ' full' : '') + '">' +
        '<button type="button" class="sb-head" data-action="admin-assist-block" data-type="' + t + '">' +
          '<span class="sb-badge ' + t + '">' + SH[t].short + '</span>' +
          '<span class="sb-tx"><span class="sb-name">' + SH[t].label + '</span>' +
            '<span class="sb-time num rng">' + timeLabel(t).replace(' – ', '–') + (SH[t].overnight ? '<sup class="sb-plus">+1</sup>' : '') + '</span></span>' +
          (openA ? '' : '<span class="sb-names-inline">' + (assigned.length ? esc(namesA + moreA) : 'لا أحد بعد') + '</span>') +
          '<span class="sb-count ' + okCls + ' num">' + list.length + ' / ' + need + '</span>' +
          (full ? '<span class="sb-full">مكتمل</span>' : '') +
          '<span class="sb-chev">' + (openA ? '▾' : '▸') + '</span>' +
        '</button>' +
        (openA ? '<div class="an-grid">' +
          (full ? '<div class="an-full-note">الشفت مكتمل (' + list.length + ' من ' + need + ') — الإضافة مقفولة. شيل حد الأول لو عايز تبدّله.</div>' : '') +
          (rows || '') + freeRows + '</div>' : '') +
      '</div>';
    }).join('');
  }

  function adminBlocksHTML(sel) {
    var day = dayOf(sel);
    var aq = (state.adminQ || '').trim().toLowerCase();
    var wkH = adminWeekHours(sel);
    /* الأربع شفتات للكل: المشرفة كانت بتشوف Long وNight بس، فماكانتش تقدر تضيف صباحي أو ضهر */
    var blocksFor = ORDER;
    var matchN = function (n) {
      if (!aq) return true;
      return n.name.indexOf(aq) !== -1 || String(n.code || '').toLowerCase().indexOf(aq) !== -1;
    };
    var blocks = blocksFor.map(function (t) {
      var list = day[t];
      var need = D.REQUIREMENT[t];
      var okCls = list.length >= need ? 'ok' : 'short';
      var full = need > 0 && list.length >= need;
      var assigned = list.map(function (id) { return nurseById(id); });
      var pool = D.STAFF.filter(function (n) { return list.indexOf(n.id) === -1 && matchN(n); });
      var shown = aq ? assigned.filter(matchN) : assigned;
      /* كتلة واحدة مفتوحة في كل مرة؛ والبحث يفتح الكتل التي فيها نتيجة */
      var open = aq ? (shown.length + pool.length > 0) : (state.adminOpen === t);
      var shortNames = assigned.slice(0, 3).map(function (n) { return n.name.split(' ').slice(0, 2).join(' '); }).join('، ');
      var more = assigned.length > 3 ? ' +' + (assigned.length - 3) : '';
      var assignedRows = shown.map(function (n) {
        return '<button type="button" class="an-row' + (n.missing ? ' pend' : ' on') + ' t-' + t + '" data-action="toggle-nurse" data-key="' + sel +
          '" data-type="' + t + '" data-nurse="' + n.id + '" aria-pressed="true">' +
          '<span class="an-name">' + esc(n.name.split(' ').slice(0, 2).join(' ')) + '</span>' +
          '<span class="an-code num">' + esc(n.code || n.id) + '</span>' +
          '<span class="an-x" aria-hidden="true">✕</span></button>';
      }).join('');
      var free = pool.map(function (n) {
        var otherShift = null;
        for (var i = 0; i < ORDER.length; i++) {
          if (ORDER[i] !== t && day[ORDER[i]].indexOf(n.id) !== -1) otherShift = ORDER[i];
        }
        return '<button type="button" class="an-row' + (otherShift ? ' dup' : '') + (full ? ' lock' : '') + '" data-action="toggle-nurse" data-key="' + sel +
          '" data-type="' + t + '" data-nurse="' + n.id + '" aria-pressed="false">' +
          '<span class="an-name">' + esc(n.name.split(' ').slice(0, 2).join(' ')) + '</span>' +
          '<span class="an-code num">' + esc(n.code || n.id) + '</span>' +
          '<span class="an-h num">' + (wkH[n.id] || 0) + 'س</span>' +
          (otherShift ? '<span class="an-dup">×2</span>' : '') + '</button>';
      }).join('');
      return '<div class="shift-block ' + t + (open ? ' open' : '') + (full ? ' full' : '') + '">' +
        '<button type="button" class="sb-head" data-action="admin-block" data-type="' + t + '">' +
          '<span class="sb-badge ' + t + '">' + SH[t].short + '</span>' +
          '<span class="sb-tx"><span class="sb-name">' + SH[t].label + '</span>' +
            '<span class="sb-time num rng">' + timeLabel(t).replace(' – ', '–') + (SH[t].overnight ? '<sup class="sb-plus">+1</sup>' : '') + '</span></span>' +
          (open ? '' : '<span class="sb-names-inline">' + (assigned.length ? esc(shortNames + more) : 'لا أحد بعد') + '</span>') +
          '<span class="sb-count ' + okCls + ' num">' + list.length + ' / ' + need + '</span>' +
          (full ? '<span class="sb-full">مكتمل</span>' : '') +
          '<span class="sb-chev">' + (open ? '▾' : '▸') + '</span>' +
        '</button>' +
        (open ? '<div class="duty-wrap">' + dutyRowHTML(sel, t, canEditRota()) + '</div>' +
          '<div class="an-grid">' +
            (full ? '<div class="an-full-note">الشفت مكتمل (' + list.length + ' من ' + need + ') — الإضافة مقفولة. شيل حد الأول لو عايز تبدّله.</div>' : '') +
            (assignedRows || '') + free + '</div>' : '') +
      '</div>';
    }).join('');
    var note = D.STAFF.length ? '' :
      '<div class="an-empty-note">قائمة الطاقم لسه بتتحمّل — الأسماء هتظهر أول ما توصل. لو فضلت كده، اضغط «إعادة المحاولة» فوق.</div>';
    return note + blocks;
  }

  function canEditRota() { return canDist(); }

  /* شاشة الإشراف: لوحة العدالة وإسناد الشفتات. بلا إعدادات قسم، بلا حسابات، بلا نشر. */
  /* حالة يوم من توزيع المساعدين: مكتمل / جزئي / فارغ */
  function assistDayStatus(k) {
    var cap = D.ASSIST_CAP || {}, any = false, full = true;
    (D.ASSIST_SHIFTS || []).forEach(function (t) {
      var n = assistOf(k, t).length, need = cap[t] || 0;
      if (n) any = true;
      if (need && n < need) full = false;
    });
    return { full: full && any, any: any };
  }

  /* مشرفة المساعدين: إعداد توزيع المساعدين ولوحة عددهم في الشهر — ولا شيء عن التمريض */
  function renderAdminAsup() {
    var mi = monthInfo(), days = monthDays();
    if (!state.adminDay || state.adminDay.slice(0, 7) !== H.key(mi.y, mi.m, 1).slice(0, 7)) {
      state.adminDay = H.key(mi.y, mi.m, Math.min(D.TODAY.d, days));
    }
    var sel = state.adminDay;
    var strip = '';
    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      var st = assistDayStatus(k);
      var cls = 'chip-day';
      if (st.full) cls += ' full'; else if (st.any) cls += ' part';
      if (k === sel) cls += ' sel';
      if (isToday(k)) cls += ' today';
      strip += '<button type="button" class="' + cls + '" data-action="pick-day" data-key="' + k + '">' +
        '<span class="d-num num">' + d + '</span>' +
        (st.full ? '<span class="d-tag">مكتمل</span>' : '<span class="d-dow">' + SHORT_DOW[H.parseKey(k).getDay()] + '</span>') +
        '<span class="d-bar"></span></button>';
    }
    var capD = (D.ASSIST_CAP || {}).day || 0, capN = (D.ASSIST_CAP || {}).night || 0;
    $('#view-admin').innerHTML =
      '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">إعداد توزيع المساعدين</span>' +
        '<span class="sec-note">الضغط على الاسم يضيفه أو يزيله</span></div>' +
        '<div class="day-strip" id="dayStrip">' + strip + '</div>' +
      '</div>' +
      '<div class="card" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">' + fmtLong(sel) + '</span>' +
        '<span class="sec-note">' + (sel < todayKey() ? 'يوم منتهٍ — للقراءة فقط' : 'التعديل مباشر') + '</span></div>' +
        '<div class="search-row"><input class="f-in" id="adminSearch" type="search" placeholder="بحث بالاسم أو الكود للإضافة…" value="' + esc(state.adminQ || '') + '">' +
        '<div class="small muted" style="margin:6px 2px 0">المطلوب <b class="num">' + capD + '</b> على Long و<b class="num">' + capN + '</b> على Night · <b class="num">' + assistPool().length + '</b> مساعد</div></div>' +
        '<div id="assistBlocks">' + assistBlocksHTML(sel) + '</div>' +
      '</div>' +
      assistMonthChart();
    loadAshift(sel);
    var ai = $('#adminSearch');
    if (ai) {
      ai.addEventListener('input', function () {
        state.adminQ = ai.value;
        var abx = $('#assistBlocks');
        if (abx) abx.innerHTML = assistBlocksHTML(state.adminDay);
      });
    }
    var chip = $('#dayStrip [data-key="' + sel + '"]');
    if (chip && chip.scrollIntoView) { try { chip.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { } }
  }

  function renderAdminSup() {
    var mi = monthInfo(), days = monthDays();
    if (!state.adminDay || state.adminDay.slice(0, 7) !== H.key(mi.y, mi.m, 1).slice(0, 7)) {
      state.adminDay = H.key(mi.y, mi.m, Math.min(D.TODAY.d, days));
    }
    var sel = state.adminDay;
    var strip = '';
    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      var st = dayStatus(k);
      var cls = 'chip-day';
      if (st.full) cls += ' full'; else if (st.any) cls += ' part';
      if (k === sel) cls += ' sel';
      if (isToday(k)) cls += ' today';
      strip += '<button type="button" class="' + cls + '" data-action="pick-day" data-key="' + k + '">' +
        '<span class="d-num num">' + d + '</span>' +
        (st.full ? '<span class="d-tag">مكتمل</span>' : '<span class="d-dow">' + SHORT_DOW[H.parseKey(k).getDay()] + '</span>') +
        '<span class="d-bar"></span></button>';
    }
    $('#view-admin').innerHTML =
      '<div class="card card-tight" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:10px">' +
        '<span class="sec-title">إدارة الفريق</span>' +
        '<button type="button" class="btn btn-ghost" data-action="qv" data-view="staff" style="min-height:34px;font-size:12px">الفريق</button>' +
      '</div>' +
      fairnessCard() +
      '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">إعداد التوزيع</span>' +
        '<span class="sec-note">الضغط على الاسم يضيفه أو يزيله</span></div>' +
        '<div class="day-strip" id="dayStrip">' + strip + '</div>' +
      '</div>' +
      '<div class="card" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">' + fmtLong(sel) + '</span>' +
        '<span class="sec-note">' + (isLocked(sel) ? 'يوم منتهٍ — للقراءة فقط' : 'التعديل مباشر') + '</span></div>' +
        '<div class="search-row"><input class="f-in" id="adminSearch" type="search" placeholder="بحث بالاسم أو الكود للإضافة…" value="' + esc(state.adminQ || '') + '">' +
        '<div class="small muted" style="margin:6px 2px 0">الضغط على الاسم يضيفه أو يزيله · <b class="num">' + D.STAFF.length + '</b> عضو</div></div>' +
        '<div id="adminBlocks">' + adminBlocksHTML(sel) + '</div>' +
        '<div class="sec-head" style="margin-top:14px"><span class="sec-title">مساعدو التمريض</span>' +
        '<span class="sec-note"><span class="num">' + (D.ASSISTANTS || []).length + '</span> مساعد · المطلوب 3 في Long و2 في Night</span></div>' +
        '<div id="assistBlocks">' + assistBlocksHTML(sel) + '</div>' +
      '</div>';
    loadAshift(sel);
    var ai = $('#adminSearch');
    if (ai) {
      ai.addEventListener('input', function () {
        state.adminQ = ai.value;
        var box = $('#adminBlocks');
        if (box) box.innerHTML = adminBlocksHTML(state.adminDay);
        var abx = $('#assistBlocks');
        if (abx) abx.innerHTML = assistBlocksHTML(state.adminDay);
        else renderAdminSup();
      });
    }
    var chip = $('#dayStrip [data-key="' + sel + '"]');
    if (chip && chip.scrollIntoView) { try { chip.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { } }
  }

  function renderAdmin() {
    if (state.role === 'asup') { renderAdminAsup(); return; }
    if (state.role === 'supervisor' || (state.role !== 'head' && canDist())) { renderAdminSup(); return; }
    if (state.role !== 'head') { $('#view-admin').innerHTML = ''; return; }
    var mi = monthInfo(), days = monthDays();
    if (!state.adminDay || state.adminDay.slice(0, 7) !== H.key(mi.y, mi.m, 1).slice(0, 7)) {
      state.adminDay = H.key(mi.y, mi.m, Math.min(D.TODAY.d, days));
    }
    var sel = state.adminDay;

    var strip = '';
    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      var st = dayStatus(k);
      var cls = 'chip-day';
      if (st.full) cls += ' full'; else if (st.any) cls += ' part';
      if (isDraft(k)) cls += ' draft';
      if (k === sel) cls += ' sel';
      if (isToday(k)) cls += ' today';
      strip += '<button type="button" class="' + cls + '" data-action="pick-day" data-key="' + k + '">' +
        '<span class="d-num num">' + d + '</span>' +
        (st.full ? '<span class="d-tag">مكتمل</span>' : '<span class="d-dow">' + SHORT_DOW[H.parseKey(k).getDay()] + '</span>') +
        '<span class="d-bar"></span></button>';
    }

    var day = dayOf(sel);
    var blocks = adminBlocksHTML(sel);

    var dirty = isDraft(sel);
    var drafts = state.drafts.length;

    $('#view-admin').innerHTML =
      '<div class="card card-tight" style="margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:10px">' +
        '<span class="sec-title">إدارة الفريق</span>' +
        '<button type="button" class="btn btn-ghost" data-action="qv" data-view="staff" style="min-height:34px;font-size:12px">الفريق</button>' +
      '</div>' +
      deptSettingsCard() + accountsCard() + backupCard() + changeLogCard() +
      fairnessCard() +
      '<div class="card card-tight" style="margin-bottom:10px"><div class="sec-head">' +
        '<span class="sec-title">تجاوزات تنبيهات الشفت</span>' +
        '<span class="sec-note" id="ovCount">…</span></div>' +
        '<div class="small muted">التنبيهات لا تمنع الإضافة، لكن الشفت المكتمل يمنعها. كل تجاوز يُسجَّل بسببه في سجل التغييرات.</div>' +
      '</div>' +
      '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">إعداد التوزيع</span>' +
        '<span class="sec-note">الضغط على الاسم يضيفه أو يزيله</span></div>' +
        '<div class="day-strip" id="dayStrip">' + strip + '</div>' +
      '</div>' +
      '<div class="card" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">' + fmtLong(sel) + '</span>' +
        '<span class="sec-note">' + (isDraft(sel) ? 'مسودة غير منشورة' : 'منشور') + '</span></div>' +
        '<div class="search-row"><input class="f-in" id="adminSearch" type="search" placeholder="بحث بالاسم أو الكود للإضافة…" value="' + esc(state.adminQ || '') + '">' +
        '<div class="small muted" style="margin:6px 2px 0">الضغط على الاسم يضيفه أو يزيله · <b class="num">' + D.STAFF.length + '</b> عضو</div></div>' +
        '<div id="adminBlocks">' + blocks + '</div>' +
        '<div class="sec-head" style="margin-top:14px"><span class="sec-title">مساعدو التمريض</span>' +
        '<span class="sec-note"><span class="num">' + (D.ASSISTANTS || []).length + '</span> مساعد · المطلوب 3 في Long و2 في Night</span></div>' +
        '<div id="assistBlocks">' + assistBlocksHTML(sel) + '</div>' +
      '</div>' +
      '<div class="publish-bar">' +
        '<span class="publish-note">' +
          (dirty ? 'التغييرات على هذا اليوم لم تُنشر بعد' : (drafts ? drafts + ' يوم بانتظار النشر' : 'كل الأيام منشورة')) +
        '</span>' +
        (drafts > 1 ? '<button type="button" class="btn btn-ghost" data-action="publish-all">نشر الكل</button>' : '') +
        '<button type="button" class="btn btn-primary" data-action="publish-day"' + (dirty ? '' : ' disabled') + '>نشر</button>' +
      '</div>';

    loadAshift(sel);
    var ai = $('#adminSearch');
    if (ai) {
      ai.addEventListener('input', function () {
        state.adminQ = ai.value;
        var box = $('#adminBlocks');
        if (box) box.innerHTML = adminBlocksHTML(state.adminDay);
        var abx = $('#assistBlocks');
        if (abx) abx.innerHTML = assistBlocksHTML(state.adminDay);
        else renderAdmin();
      });
    }

    var chip = $('#dayStrip [data-key="' + sel + '"]');
    if (chip && chip.scrollIntoView) {
      try { chip.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { }
    }
  }

  /* ---------- التبديلات ---------- */
  function slotLabel(s) {
    return '<span class="slot"><span class="pill ' + s.type + '">' + SH[s.type].short + '</span>' +
      '<span><span class="sl-date">' + fmtShort(s.dateKey) + '</span>' +
      '<span class="sl-time" style="display:block">' + SH[s.type].label + ' · <span class="num rng">' + timeLabel(s.type) + '</span></span></span></span>';
  }

  /* صف الإلغاء في نفس قائمة الموافقات */
  function cancelCard(s) {
    var n = nurseById(s.nurseId);
    var who = s.nurseName || (n && n.name) || s.nurseId || '';
    var label = { pending: 'بانتظار الموافقة', approved: 'تم الإلغاء', rejected: 'مرفوض', cancelled: 'مسحوب', stale: 'لم يُنفَّذ — الشفت اتغيّر' }[s.status] || s.status;
    var actions = '';
    if (s.status === 'pending') {
      if (state.role === 'head') {
        actions = '<div class="req-actions">' +
          '<button type="button" class="btn btn-ghost" data-action="cancel-reject" data-id="' + s.id + '">رفض</button>' +
          '<button type="button" class="btn btn-primary" data-action="cancel-approve" data-id="' + s.id + '">موافقة الإلغاء</button>' +
          '</div>';
      } else if (s.requesterId === state.me) {
        actions = '<div class="req-actions">' +
          '<button type="button" class="btn btn-ghost btn-block" data-action="cancel-withdraw" data-id="' + s.id + '">سحب الطلب</button>' +
          '</div>';
      }
    }
    return '<div class="req">' +
      '<div class="req-top">' +
        '<span class="req-who">' + esc(String(who).split(' ').slice(0, 2).join(' ')) +
          (s.code ? ' · <span class="num">' + esc(s.code) + '</span>' : '') + '</span>' +
        '<span class="badge cancel">إلغاء</span>' +
      '</div>' +
      '<div class="swap-pair"><div class="swap-side" style="flex:1">' +
        '<div class="ss-name">' + esc(SH[s.shift] ? SH[s.shift].label : String(s.shift || '')) + '</div>' +
        slotLabel({ dateKey: s.dateKey, type: s.shift }) +
      '</div></div>' +
      (s.note ? '<div class="req-note">' + esc(s.note) + '</div>' : '') +
      '<div class="small muted" style="margin-top:8px">' + label + '</div>' +
      actions +
      '</div>';
  }

  function renderSwap() {
    var me = state.me;
    var list = state.swaps.slice().sort(function (a, b) {
      var rank = function (s) {
        if (s.status !== 'pending') return 2;
        return s.targetId === me ? 0 : (s.requesterId === me ? 1 : 2);
      };
      var r = rank(a) - rank(b);
      if (r) return r;
      var _ts = function (s) { return (s && s.createdAt && s.createdAt.seconds) || 0; };
      return _ts(b) - _ts(a);
    });

    var cards = list.map(function (s) {
      if (s.type === 'cancel') return cancelCard(s);
      var req = nurseById(s.requesterId), tgt = nurseById(s.targetId);
      var isGive = s.type === 'give' || !s.to;
      var label = s.status === 'accepted' ? 'بانتظار اعتماد الإشراف'
        : s.status === 'approved' ? (s.applied ? (isGive ? 'تم التسليم' : 'تم التبديل') : 'معتمد — بانتظار التطبيق')
        : ({ pending: 'بانتظار موافقة العضو', declined: 'مرفوض', cancelled: 'ملغى' }[s.status] || s.status);
      var actions = '';
      if (s.status === 'pending') {
        if (s.targetId === me) {
          actions = '<div class="req-actions">' +
            '<button type="button" class="btn btn-ghost" data-action="req-decline" data-id="' + s.id + '">رفض</button>' +
            '<button type="button" class="btn btn-primary" data-action="req-accept" data-id="' + s.id + '">' + (isGive ? 'قبول التسليم' : 'قبول التبديل') + '</button>' +
            '</div>';
        } else if (s.requesterId === me) {
          actions = '<div class="req-actions">' +
            '<button type="button" class="btn btn-ghost btn-block" data-action="req-cancel" data-id="' + s.id + '">إلغاء الطلب</button>' +
            '</div>';
        }
      } else if (s.status === 'accepted' && !s.applied) {
        if ((state.role === 'head' || state.role === 'supervisor') && s.requesterId !== me && s.targetId !== me) {
          actions = '<div class="req-actions">' +
            '<button type="button" class="btn btn-primary btn-block" data-action="req-approve" data-id="' + s.id + '">' + (isGive ? 'اعتماد التسليم على الجدول' : 'اعتماد التبديل على الجدول') + '</button>' +
            '</div>';
        } else if (s.requesterId === me || s.targetId === me) {
          actions = '<div class="small muted" style="margin:0 0 8px">مستني اعتماد الإشراف — الجدول ما اتغيّرش لسه.</div>' +
            (s.requesterId === me ? '<div class="req-actions">' +
              '<button type="button" class="btn btn-ghost btn-block" data-action="req-cancel" data-id="' + s.id + '">إلغاء الطلب</button>' +
              '</div>' : '');
        } else {
          actions = '<div class="small muted" style="margin-top:8px">بانتظار اعتماد الإشراف — الجدول ما اتغيّرش لسه.</div>';
        }
      } else if (s.status === 'approved' && !s.applied) {
        if (state.role === 'head' || state.role === 'supervisor') {
          actions = '<div class="req-actions">' +
            '<button type="button" class="btn btn-primary btn-block" data-action="req-apply" data-id="' + s.id + '">' + (isGive ? 'تطبيق التسليم المعتمد على الجدول' : 'تطبيق التبديل المعتمد على الجدول') + '</button>' +
            '</div>';
        } else {
          actions = '<div class="small muted" style="margin-top:8px">التبديل معتمد — مستني التطبيق على الجدول.</div>';
        }
      }
      return '<div class="req">' +
        '<div class="req-top">' +
          '<span class="req-who">' + esc(req.name.split(' ').slice(0, 2).join(' ')) + ' ← ' +
            esc(tgt.name.split(' ').slice(0, 2).join(' ')) + '</span>' +
          '<span class="badge ' + s.status + '">' + label + '</span>' +
        '</div>' +
        '<div class="swap-pair">' +
          '<div class="swap-side"><div class="ss-name">شفت ' + esc(req.name.split(' ')[0]) + '</div>' + slotLabel(s.from) + '</div>' +
          '<div class="swap-arrow" aria-hidden="true">' + (isGive ? '→' : '⇄') + '</div>' +
          (isGive
            ? '<div class="swap-side"><div class="ss-name">تسليم لـ ' + esc(tgt.name.split(' ')[0]) + '</div>' +
              '<div class="small muted">مفيش شفت مقابل — الشفت بيبقى له لوحده</div></div>'
            : '<div class="swap-side"><div class="ss-name">شفت ' + esc(tgt.name.split(' ')[0]) + '</div>' + slotLabel(s.to) + '</div>') +
        '</div>' +
        (s.note ? '<div class="req-note">' + esc(s.note) + '</div>' : '') +
        actions +
      '</div>';
    }).join('');

    $('#view-swap').innerHTML =
      '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">طلبات التبديل</span>' +
        '<span class="sec-note">' + (pendingFor(me).length + (state.role === 'head' ? pendingCancelsAll().length : 0)) + ' بانتظارك</span></div>' +
        '<p class="small muted" style="margin:0 2px 10px">الطلب يذهب إلى عضو واحد. التبديل ممكن يكون شفت قصاد شفت، أو تسليم: أي زميل يستلم شفتك من غير ما يديك حاجة، طول ما الشفت ده مش عليه. ' +
          'في الحالتين لازم يقبل الزميل الأول، وبعدها تعتمده المشرفة أو رئيسة القسم، والجدول ما بيتغيّرش غير بعد الاعتماد.</p>' +
        '<button type="button" class="btn btn-primary btn-block" data-action="start-swap">+ طلب تبديل جديد</button>' +
      '</div>' +
      (cards || '<div class="empty-state"><b>لا توجد طلبات بعد</b>بدء طلب تبديل شفت مع أحد أعضاء الفريق</div>');
  }

  /* ---------- طلب إلغاء شفت: يعيش في مجموعة التبديلات بنوع «إلغاء» ---------- */
  function cancelById(id) {
    for (var i = 0; i < (state.swaps || []).length; i++) if (state.swaps[i].id === id) return state.swaps[i];
    return null;
  }
  function pendingCancelFor(dateKey, type) {
    var list = state.swaps || [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s.type !== 'cancel' || s.status !== 'pending') continue;
      if (s.nurseId !== state.me) continue;
      if (s.dateKey === dateKey && (!type || s.shift === type)) return s;
    }
    return null;
  }
  function pendingCancelsAll() {
    return (state.swaps || []).filter(function (s) { return s.type === 'cancel' && s.status === 'pending'; });
  }
  function openCancelSheet(dateKey, type) {
    if (!dateKey || !type) return;
    if (isLocked(dateKey)) { toast('هذا اليوم منتهٍ — لا يمكن طلب إلغاء فيه'); return; }
    openSheet(sheetHead('طلب إلغاء شفت', fmtLong(dateKey) + ' · ' + SH[type].label) +
      '<div class="summary">' +
        '<div class="row"><span>الشفت</span><b>' + SH[type].label + ' · <span class="num rng">' + timeLabel(type) + '</span></b></div>' +
        '<div class="row"><span>اليوم</span><b>' + fmtLong(dateKey) + '</b></div>' +
      '</div>' +
      '<p class="small muted" style="margin:10px 2px">تبقى الشفت في التوزيع كما هي حتى موافقة إدارة التمريض. لا تُحذف قبل الموافقة.</p>' +
      '<label class="gate-lbl" for="cancelNote">سبب الإلغاء (اختياري)</label>' +
      '<textarea class="note" id="cancelNote" placeholder="مثال: ظرف طبي…"></textarea>' +
      '<div class="gate-err" id="cancelErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:10px" data-action="cancel-send" data-key="' + dateKey + '" data-type="' + type + '">إرسال طلب الإلغاء</button>');
  }
  function sendCancel(dateKey, type) {
    if (!dateKey || !type) return;
    if (pendingCancelFor(dateKey, type)) { closeSheet(); toast('طلب الإلغاء مُرسل بالفعل'); return; }
    var el = $('#cancelNote');
    var note = el ? el.value.trim().slice(0, 200) : '';
    var me = nurseById(state.me) || {};
    var btn = $('[data-action="cancel-send"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الإرسال…'; }
    db.collection(SWAPS).add({
      type: 'cancel',
      nurseId: state.me,
      nurseName: me.name || '',
      code: me.code || state.me,
      dateKey: dateKey,
      shift: type,
      note: note,
      requesterId: state.me,
      requesterUid: state.uid,
      /* قواعد Firestore تشترط targetId نصاً في كل طلب؛ طلب الإلغاء لا يستهدف عضو */
      targetId: '',
      targetUid: '',
      from: { nurseId: state.me, dateKey: dateKey, type: type },
      status: 'pending',
      applied: false,
      createdAt: nowTs()
    }).then(function () {
      notifyReviewers('swap', (me.name || '').split(' ')[0] + ' طلبت إلغاء شفت ' + SH[type].label + ' · ' + fmtShort(dateKey), dateKey);
      closeSheet();
      render();
      toast('أُرسل طلب الإلغاء — الشفت يبقى حتى الموافقة');
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'إرسال طلب الإلغاء'; }
      var er = $('#cancelErr'); if (er) { er.hidden = false; er.textContent = 'تعذّر الإرسال — يُرجى إعادة المحاولة'; }
    });
  }
  function withdrawCancel(id) {
    db.collection(SWAPS).doc(id).update({ status: 'cancelled', resolvedAt: nowTs() })
      .then(function () { toast('تم سحب طلب الإلغاء'); render(); })
      .catch(function (e) { if (window.console) console.error(e); toast('تعذّر سحب الطلب'); });
  }
  /* الموافقة على الإلغاء تحذفها من شفت اليوم ومن توزيعتها، ثم تُسجَّل */
  function clearDistOf(nurseId, dateKey) {
    var ref = db.collection('dists').doc(dateKey);
    return ref.get().then(function (snap) {
      if (!snap.exists) return null;
      var v = snap.data() || {};
      var rooms = v.rooms || {}, tasks = v.tasks || {};
      var payload = null;
      Object.keys(rooms).forEach(function (slot) {
        var rc = rooms[slot] || {};
        var list = slotNurses(rc);
        if (list.indexOf(nurseId) < 0) return;
        if (!payload) payload = {};
        if (!payload.rooms) payload.rooms = {};
        var rest = list.filter(function (x) { return x !== nurseId; });
        payload.rooms[slot] = rest.length ? slotRecOf(rest, rc) : emptySlotRec(rc.task);
      });
      if (tasks[nurseId]) {
        if (!payload) payload = {};
        payload.tasks = {};
        payload.tasks[nurseId] = [];
      }
      if (!payload) return null;
      payload.updatedAt = nowTs();
      return ref.set(payload, { merge: true });
    }).catch(function (e) { if (window.console) console.error(e); return null; });
  }
  function approveCancel(id) {
    if (state.role !== 'head') { toast('الموافقة على الإلغاء لإدارة التمريض'); return; }
    var s = cancelById(id);
    if (!s || s.status !== 'pending') return;
    if (!guardLocked(s.dateKey)) return;
    var t = s.shift;
    var ref = dayRef(s.dateKey);
    ref.get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var arr0 = v[t] || [];
      /* لا نحذف إلا الشفت التي رُفع عليها الطلب فعلاً. إن تغيّر يومها منذ الطلب لا نلمس شيئاً. */
      if (arr0.indexOf(s.nurseId) === -1) {
        return db.collection(SWAPS).doc(id).update({
          status: 'stale', decidedBy: state.uid, decidedAt: nowTs(), resolvedAt: nowTs()
        }).then(function () {
          logChange('swap', 'طلب إلغاء لم يعد مطابقاً للجدول — ' + s.dateKey + ' · ' + (s.nurseName || s.nurseId), { day: s.dateKey, nurse: s.nurseId });
          if (s.requesterUid) notifyUser(s.requesterUid, 'swap_answer', 'شفتك في ' + fmtShort(s.dateKey) + ' تغيّرت، فلم يُنفَّذ طلب الإلغاء', s.dateKey);
          toast('الشفت اتغيّر منذ الطلب — لم يُحذف شيء');
          render();
        });
      }
      var payload = { status: v.status || 'published', updatedAt: nowTs(), updatedBy: state.uid };
      payload[t] = arr0.filter(function (x) { return x !== s.nurseId; });
      var batch = db.batch();
      batch.set(ref, payload, { merge: true });
      batch.update(db.collection(SWAPS).doc(id), {
        status: 'approved', decidedBy: state.uid, decidedAt: nowTs(), resolvedAt: nowTs()
      });
      return batch.commit();
    }).then(function () { return clearDistOf(s.nurseId, s.dateKey); })
      .then(function () {
        logChange('swap', 'موافقة إلغاء شفت ' + s.dateKey + ' — ' + (s.nurseName || s.nurseId) + ' · ' + ((SH[t] || {}).label || t), { day: s.dateKey, nurse: s.nurseId });
        if (s.requesterUid) notifyUser(s.requesterUid, 'swap_answer', 'تمت الموافقة على إلغاء شفتك ' + ((SH[t] || {}).label || t) + ' في ' + fmtShort(s.dateKey), s.dateKey);
        toast('تمت الموافقة — حُذفت الشفت من التوزيع');
        render();
      })
      .catch(function (e) { if (window.console) console.error(e); toast('تعذّرت الموافقة — يُرجى إعادة المحاولة'); });
  }
  function rejectCancel(id) {
    if (state.role !== 'head') { toast('رفض الإلغاء لإدارة التمريض'); return; }
    var s = cancelById(id);
    if (!s || s.status !== 'pending') return;
    db.collection(SWAPS).doc(id).update({
      status: 'rejected', decidedBy: state.uid, decidedAt: nowTs(), resolvedAt: nowTs()
    }).then(function () {
      logChange('swap', 'رفض إلغاء شفت ' + s.dateKey + ' — ' + (s.nurseName || s.nurseId), { day: s.dateKey, nurse: s.nurseId });
      if (s.requesterUid) notifyUser(s.requesterUid, 'swap_answer', 'تم رفض طلب إلغاء شفتك في ' + fmtShort(s.dateKey), s.dateKey);
      toast('تم رفض طلب الإلغاء');
      render();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الرفض'); });
  }

  /* ---------- الألواح المنبثقة ---------- */
  /* v235: الورقة تنتهي فوق شريط التنقل، لا فوق حافة الشاشة.
     نقيس مكان الشريط الفعلي ونحفظه في متغير CSS، فالورقة لا تدخل تحته أبداً. */
  function syncSheetInset() {
    var gap = 88;
    try {
      var n = document.getElementById('appNav');
      if (n && !n.hidden) {
        var r = n.getBoundingClientRect();
        if (r.height > 0) gap = Math.round(window.innerHeight - r.top) + 8;
      }
    } catch (e) { }
    document.documentElement.style.setProperty('--sheet-inset-bottom', gap + 'px');
  }
  try {
    window.addEventListener('resize', function () {
      if (document.body && document.body.classList.contains('sheet-on')) syncSheetInset();
    });
  } catch (e) { }

  function openSheet(html) {
    var _el = $('#sheet');
    _el.innerHTML = '<div class="sheet-grip"></div>' + html;
    /* v234: الرأس وزر الإغلاق ثابتان فوق الشاشة، والجسم هو اللي بيتحرك جوه الورقة.
       أي ورقة بدون رأس تحصل على رأس بزر إغلاق، فالزر موجود في كل الحالات. */
    var _head = _el.querySelector('.sheet-head');
    if (!_head) {
      _head = document.createElement('div');
      _head.className = 'sheet-head';
      _head.innerHTML = '<div class="sheet-title">إغلاق</div>' +
        '<button type="button" class="x-btn" data-action="close-sheet" aria-label="إغلاق">✕</button>';
      var _grip = _el.querySelector('.sheet-grip');
      if (_grip && _grip.nextSibling) _el.insertBefore(_head, _grip.nextSibling);
      else _el.appendChild(_head);
    }
    var _body = document.createElement('div');
    _body.className = 'sheet-body';
    var _n = _head.nextSibling;
    while (_n) { var _nx = _n.nextSibling; _body.appendChild(_n); _n = _nx; }
    _el.appendChild(_body);
    syncSheetInset();
    $('#sheetRoot').hidden = false;
    document.body.classList.add('sheet-on');document.body.classList.toggle('acct-on',html.indexOf('acct-hero')>=0);
    _body.scrollTop = 0; _el.scrollTop = 0;
  }
  function closeSheet() {
    $('#sheetRoot').hidden = true;
    document.body.classList.remove('sheet-on');document.body.classList.remove('acct-on');
    $('#sheet').innerHTML = '';
    state.wiz = null;
  }
  function sheetHead(title, sub) {
    return '<div class="sheet-head"><div class="sheet-title">' + title +
      (sub ? '<div class="sheet-sub">' + sub + '</div>' : '') + '</div>' +
      '<button type="button" class="x-btn" data-action="close-sheet" aria-label="إغلاق">✕</button></div>';
  }

  function acctRow(label, valueHTML, action, btnTxt) {
    return '<div class="id-item" style="cursor:default">' +
      '<span class="id-tx"><span class="id-r">' + esc(label) + '</span>' +
      '<span class="id-n">' + valueHTML + '</span></span>' +
      (action ? '<button type="button" class="btn btn-ghost" style="min-height:34px;padding:0 12px;font-size:12px" data-action="' + action + '">' + esc(btnTxt) + '</button>' : '') +
      '</div>';
  }

  function runningVer() {
    try {
      var u = [].slice.call(document.scripts).map(function (x) { return x.src || ''; })
        .filter(function (x) { return x.indexOf('app.js') > 0; })[0] || '';
      var m = u.match(/v=(\d+)/);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }
  /* v232: الدالتان كانتا داخل بلوك المحادثة الذي أُزيل، وبقي استدعاؤهما في openAccount،
     فكانت شاشة «حسابي» ترمي ReferenceError ولا تُفتح لأي دور. أُعيدتا كما كانتا. */
  /* كل رغباتها هذا الشهر — لا آخر واحدة فقط */
  function myMonthWish() {
    var mk = monthKeyOf(monthInfo().y, monthInfo().m);
    return (state.wishes || []).filter(function (w) {
      return w.nurseId === state.me && w.month === mk && w.status !== 'withdrawn';
    }).sort(function (a, b) { return String(a.dateKey).localeCompare(String(b.dateKey)); });
  }
  function myWishText() {
    var list = myMonthWish();
    if (!list.length) return 'لا رغبات محددة';
    var parts = list.slice(0, 4).map(function (w) { return fmtShort(w.dateKey) + ' ' + wishShort(w.type); });
    return list.length + (list.length === 1 ? ' رغبة · ' : ' رغبات · ') +
      parts.join('، ') + (list.length > 4 ? ' …' : '');
  }

  function openAccount() {
    var me = nurseById(state.me);
    var isHead = state.role === 'head';
    var isSup = state.role === 'supervisor';
    var isAsup = state.role === 'asup';
    var roleTxt = isHead
      ? gsel(state.me, 'إدارة التمريض — ينشر التوزيع', 'إدارة التمريض — تنشر التوزيع', 'إدارة التمريض — تنشر التوزيع')
      : (isSup ? gsel(state.me, 'إشراف — الاطلاع على التوزيع', 'إشراف — الاطلاع على التوزيع', 'إشراف — الاطلاع على التوزيع')
      : (isAsup ? gsel(state.me, 'مشرف مساعدي التمريض — يعدّل توزيعهم وأيامهم', 'مشرفة مساعدي التمريض — تعدّل توزيعهم وأيامهم', 'إشراف مساعدي التمريض')
      : gsel(state.me, 'ممرض', 'ممرضة', (me.job || 'تمريض'))));
    var myCode = me.code || (state.email || '').split('@')[0];
    var myWishes = myMonthWish();
    openSheet(sheetHead('حسابي', 'الحساب مفتوح الآن') +
      '<div class="acct-hero">' +
        avatarHTML(state.me, 'acct-av') +
        '<div class="acct-hero-tx">' +
          '<div class="acct-name">' + esc(me.name) + '</div>' +
          '<div class="acct-role">' + esc(roleTxt) + '</div>' +
          '<div class="acct-code">كود الدخول <b class="num">' + esc(myCode) + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div class="acct-photo-btns">' +
        '<label class="btn btn-ghost" style="flex:1;text-align:center;cursor:pointer;margin:0">' +
          (me.photo ? 'تغيير الصورة' : 'إضافة صورة') +
          '<input type="file" id="photoInput" accept="image/*" hidden>' +
        '</label>' +
        (me.photo ? '<button type="button" class="btn btn-ghost" style="flex:1" data-action="remove-photo">إزالة الصورة</button>' : '') +
      '</div>' +
      '<div class="acct-rows">' +
        acctRow('الاسم الظاهر', esc(me.name), 'edit-own-name', 'تعديل') +
        acctRow('البيانات الشخصية', 'الموبايل · الاسم الرباعي · الرقم القومي · العنوان', 'open-my-profile', 'عرض') +
        ((isHead || isSup) ? acctRow('اسم المستخدم (كود الدخول)', '<b class="num">' + esc(myCode) + '</b>', 'edit-own-code', 'تعديل') : '') +
        acctRow('كلمة المرور', '••••••••', 'change-pass', 'تغيير') +
        acctRow('رغباتي هذا الشهر', esc(myWishText()), 'go-wish', myWishes.length ? 'عرض' : 'تحديد') +
        acctRow('تقويم هاتفي', 'تنزيل الشفتات مع تنبيه قبلها', 'ics-open', 'خيارات') +
        (PUSH.appId ? acctRow('إشعارات الهاتف', pushStatusText(), 'push-open', 'خيارات') : '') +
        acctRow('الجزاءات', (penIsReviewer() ? 'سجل القسم' : 'جزاءاتي') + ' · <b class="num">' + penCountFor(state.me) + '</b>', 'open-pen', 'عرض') +
        ((isHead || isSup) ? acctRow('الإدارة', 'إعدادات القسم · الحسابات · التوزيع · السجل', 'go-admin', 'فتح') : '') +
      '</div>' +
      (isHead ? '<div class="id-item" style="cursor:default;margin-top:12px">' +
        '<span class="id-av" style="font-size:15px">🏥</span>' +
        '<span class="id-tx"><span class="id-n">اسم القسم</span>' +
        '<span class="id-r">' + esc(D.DEPT) + '</span></span>' +
        '<button type="button" class="btn btn-ghost" style="min-height:36px;padding:0 12px;font-size:12px" data-action="edit-dept">تعديل</button>' +
      '</div>' : '') +
      '<div class="id-item" style="cursor:default;margin-top:12px">' +
        '<span class="id-av" style="font-size:15px">🔔</span>' +
        '<span class="id-tx"><span class="id-n">تنبيهات الشفت</span>' +
        '<span class="id-r" id="notifyState">' + esc(notifyStateLabel()) + '</span></span>' +
        '<button type="button" class="btn btn-ghost" style="min-height:36px;padding:0 12px;font-size:12px" data-action="enable-notify">تفعيل</button>' +
      '</div>' +
      '<div class="id-item" style="cursor:default;margin-top:12px">' +
        '<span class="id-av" style="font-size:15px">⚙️</span>' +
        '<span class="id-tx"><span class="id-n">إصدار التطبيق</span>' +
        '<span class="id-r num">' + esc(runningVer() || '—') + '</span></span>' +
      '</div>' +
      '<button type="button" class="btn btn-danger btn-block" style="margin-top:12px" data-action="sign-out">خروج من الحساب</button>');
    var pi = $('#photoInput');
    if (pi) pi.addEventListener('change', onPhotoPicked);
  }

  /* ---------- صورة الحساب ---------- */
  function onPhotoPicked(ev) {
    var f = ev.target.files && ev.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type || '')) { toast('اختيار ملف صورة'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 256, w = img.width || 1, h = img.height || 1;
        var s = Math.min(1, max / Math.max(w, h));
        w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        var data = c.toDataURL('image/jpeg', 0.72);
        savePhoto(data);
      };
      img.onerror = function () { toast('تعذّر قراءة الصورة'); };
      img.src = reader.result;
    };
    reader.onerror = function () { toast('تعذّر قراءة الملف'); };
    reader.readAsDataURL(f);
  }

  function savePhoto(data) {
    if (!data || data.length > 190000) { toast('الصورة كبيرة — يُرجى اختيار صورة أخرى'); return; }
    db.collection(STAFF).doc(state.me).update({ photo: data }).then(function () {
      bumpStaffVer();
      toast('تم حفظ الصورة');
      closeSheet(); openAccount();
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر حفظ الصورة — يُرجى إعادة المحاولة');
    });
  }

  function removePhoto() {
    db.collection(STAFF).doc(state.me).update({ photo: '' }).then(function () {
      bumpStaffVer();
      toast('تم إزالة الصورة');
      closeSheet(); openAccount();
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر إزالة الصورة');
    });
  }

  /* ---------- إشراف اليوم ---------- */
  function supOf(k) { var a = state.assignments[k]; return (a && a.supervisor) ? a.supervisor : ''; }
  function isSupCode(id) { var S = D.SUPERVISORS || []; for (var i = 0; i < S.length; i++) if (S[i].id === id) return true; return false; }
  function supName2(code) { return code ? nurseById(code).name : ''; }
  function supBlockHTML(k) {
    var code = supOf(k);
    var can = state.role === 'head' || state.role === 'supervisor';
    var body = code
      ? '<span class="person"><span class="pa">' + initials(supName2(code)) + '</span>' + esc(supName2(code)) + '</span>'
      : '<span class="small muted">لم يُحدَّد إشراف لهذا اليوم</span>';
    return '<div class="sup-sec">' +
      '<div class="roster-head"><span class="sb-badge" style="width:24px;height:24px;flex:0 0 24px;font-size:11px;background:#0f766e">م</span>' +
      '<span class="small"><b>إشراف اليوم</b></span>' +
      (can ? '<button type="button" class="btn btn-ghost" style="min-height:28px;padding:0 10px;font-size:11.5px;margin-inline-start:auto" data-action="sup-open" data-key="' + k + '">تغيير</button>' : '') +
      '</div><div class="roster-list">' + body + '</div></div>';
  }
  function openSupSheet(k) {
    var opts = [{ id: '', name: 'بدون إشراف' }].concat((D.SUPERVISORS || []).map(function (s) { return { id: s.id, name: s.name }; }));
    opts.push({ id: D.HEAD.id, name: D.HEAD.name + ' — إدارة التمريض' });
    var cur = supOf(k);
    openSheet(sheetHead('إشراف اليوم', fmtLong(k)) +
      opts.map(function (o) {
        var on = (cur === o.id) || (!cur && !o.id);
        return '<button type="button" class="pick-row' + (on ? ' on' : '') + '" data-action="sup-set" data-key="' + k + '" data-code="' + esc(o.id) + '">' + esc(o.name) + '</button>';
      }).join(''));
  }
  function setSup(k, code) {
    var ref = db.collection('days').doc(k);
    ref.set({ supervisor: code || '', supUpdatedAt: nowTs(), supUpdatedBy: state.uid }, { merge: true }).then(function () {
      if (!state.assignments[k]) state.assignments[k] = H.emptyDay();
      state.assignments[k].supervisor = code || '';
      closeSheet();
      toast(code ? 'تم تعيين إشراف اليوم' : 'تم إلغاء إشراف اليوم');
      render();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }

  /* ---------- إشراف الشفت: واحدة لكل شفت، مستقلة عن الخمسة عشر عضو ---------- */
  function dutyField(t) { return (t === 'night') ? 'dutyNight' : 'dutyDay'; }
  function dutyOf(k, t) { var a = state.assignments[k]; return (a && a[dutyField(t)]) ? a[dutyField(t)] : ''; }
  /* شفت الإشراف في يوم ما: 'day' أو 'night' أو null — مستقلة تماماً عن مصفوفتي أعضاء الطاقم */
  function dutyShiftOn(k, id) {
    if (!id) return null;
    var a = state.assignments[k];
    if (!a) return null;
    if (a.dutyDay === id) return 'day';
    if (a.dutyNight === id) return 'night';
    return null;
  }
  function dutyCountOf(id, keys) {
    var n = 0;
    (keys || []).forEach(function (k) {
      var a = state.assignments[k]; if (!a) return;
      if (a.dutyDay === id) n++;
      if (a.dutyNight === id) n++;
    });
    return n;
  }
  function dutyName(code) { return code ? nurseById(code).name : ''; }
  function dutyRowHTML(k, t, canEdit) {
    if (t !== 'day' && t !== 'night') return '';   /* الإشراف على الشفتين الأساسيتين فقط */
    var code = dutyOf(k, t);
    var nm = code ? esc(dutyName(code)) : 'غير محددة';
    var inner = '<span class="sb-badge" style="width:22px;height:22px;flex:0 0 22px;font-size:10px;background:#7c3aed">م</span>' +
      '<span class="small"><b>إشراف الشفت</b></span>';
    if (canEdit) {
      return '<button type="button" class="duty-line' + (code ? ' on' : '') + '" data-action="duty-open" data-key="' + k + '" data-type="' + t + '">' +
        inner + '<span class="duty-name">' + nm + '</span><span class="duty-edit">تغيير</span></button>';
    }
    return '<div class="duty-line' + (code ? ' on' : '') + '">' + inner + '<span class="duty-name">' + nm + '</span></div>';
  }
  function openDutySheet(k, t) {
    if (!state.assignments[k]) { toast('لا توزيع لهذا اليوم بعد'); return; }
    var cur = dutyOf(k, t);
    var opts = [{ id: '', name: 'بدون إشراف' }].concat((D.SUPERVISORS || []).map(function (s) { return { id: s.id, name: s.name }; }));
    openSheet(sheetHead('إشراف الشفت', fmtLong(k) + ' · ' + SH[t].label) +
      opts.map(function (o) {
        var on = (cur === o.id) || (!cur && !o.id);
        return '<button type="button" class="pick-row' + (on ? ' on' : '') + '" data-action="duty-set" data-key="' + k + '" data-type="' + t + '" data-code="' + esc(o.id) + '">' + esc(o.name) + '</button>';
      }).join(''));
  }
  function setDuty(k, t, code) {
    var f = dutyField(t), payload = {};
    payload[f] = code || '';
    db.collection('days').doc(k).set(payload, { merge: true }).then(function () {
      if (!state.assignments[k]) state.assignments[k] = H.emptyDay();
      state.assignments[k][f] = code || '';
      closeSheet();
      toast(code ? 'تم تعيين إشراف الشفت' : 'تم إلغاء إشراف الشفت');
      render();
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر الحفظ'); });
  }

  function openDay(k) {
    var me = state.me, myType = myShiftOn(k, me), myDuty = dutyShiftOn(k, me);
    var dutyBanner = myDuty
      ? '<div class="duty-mine">إشراف الشفت لهذا الحساب — شفت <b>' + SH[myDuty].label + '</b> · <span class="num rng">' + timeLabel(myDuty) + '</span></div>'
      : '';
    var secs = ORDER.map(function (t) {
      var list = dayOf(k)[t];
      var people = list.map(function (id) {
        var n = nurseById(id);
        return '<span class="person' + (id === me ? ' me' : '') + '">' +
          '<span class="pa">' + initials(n.name) + '</span>' + esc(n.name.split(' ').slice(0, 2).join(' ')) + '</span>';
      }).join('');
      return '<div class="roster-sec">' +
        '<div class="roster-head">' +
          '<span class="sb-badge ' + t + '" style="width:24px;height:24px;flex:0 0 24px;font-size:11px">' + SH[t].short + '</span>' +
          '<span class="small"><b>' + SH[t].label + '</b> · <span class="num rng">' + timeLabel(t) + '</span>' +
          (SH[t].overnight ? ' (اليوم التالي)' : '') + '</span>' +
          '<span class="sec-note" style="margin-inline-start:auto">' + list.length + ' / ' + D.REQUIREMENT[t] + '</span>' +
        '</div>' +
        '<div class="duty-wrap">' + dutyRowHTML(k, t, state.role === 'head' || state.role === 'supervisor') + '</div>' +
        '<div class="roster-list">' + (people || '<span class="small muted">لا يوجد تعيين</span>') + '</div>' +
      '</div>';
    }).join('');

    var actions = '';
    if (isLocked(k)) {
      var headUnlock = state.role === 'head'
        ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="unlock-day" data-key="' + k + '">فتح هذا اليوم للتعديل (مسجَّل)</button>'
        : '';
      openSheet(sheetHead(fmtLong(k), 'إجمالي <span class="num">' + assignedCount(k) + '</span> من <span class="num">' + requiredCount() + '</span> عضو') +
        dutyBanner + lockBanner(k) + secs + headUnlock);
      return;
    }
    if (myType && !isAssistRole()) {
      actions = '<button type="button" class="btn btn-primary btn-block" style="margin-top:4px" ' +
        'data-action="swap-this" data-key="' + k + '" data-type="' + myType + '">طلب تبديل شفتي في هذا اليوم</button>';
    }
    var adminLink = state.role === 'head'
      ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" ' +
        'data-action="edit-day" data-key="' + k + '">تعديل توزيع هذا اليوم</button>' +
        (k < todayKey() ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="relock-day" data-key="' + k + '">إعادة قفل هذا اليوم</button>' : '')
      : '';

    openSheet(sheetHead(fmtLong(k), 'إجمالي <span class="num">' + assignedCount(k) + '</span> من <span class="num">' + requiredCount() + '</span> عضو' +
      (isDraft(k) ? ' · مسودة' : '')) + dutyBanner + secs + actions + adminLink);
  }

  /* ---------- معالج طلب التبديل ---------- */
  function compatibleSlots(targetId, mine) {
    var A = state.assignments, out = [];
    Object.keys(A).sort().forEach(function (k) {
      if (k < todayKey()) return;
      /* التبديل في نفس اليوم مرفوض: الطرفان هيبقوا في شفتين في نفس اليوم */
      if (k === mine.dateKey) return;
      ORDER.forEach(function (t) {
        if (A[k][t].indexOf(targetId) === -1) return;
        var theirs = { nurseId: targetId, dateKey: k, type: t };
        if (!H.canTake(A, targetId, mine.dateKey, mine.type, theirs)) return;
        if (!H.canTake(A, mine.nurseId, k, t, mine)) return;
        out.push(theirs);
      });
    });
    return out;
  }

  function startWizard(mine) {
    state.wiz = { step: mine ? 2 : 1, mine: mine || null, target: null, theirs: null, note: '' };
    renderWizard();
  }

  function renderWizard() {
    var w = state.wiz, me = state.me;
    if (!w) return;
    var bars = '<div class="wsteps">' + [1, 2, 3].map(function (i) {
      return '<span class="wstep' + (i <= w.step ? ' on' : '') + '"></span>';
    }).join('') + '</div>';

    var body = '', nav = '';

    if (w.step === 1) {
      var mineList = [];
      Object.keys(state.assignments).sort().forEach(function (k) {
        if (k < todayKey()) return;
        var t = myShiftOn(k, me);
        if (t) mineList.push({ nurseId: me, dateKey: k, type: t });
      });
      mineList = mineList.slice(0, 14);
      body = '<div class="sec-head"><span class="sec-title">اختيار الشفت</span><span class="sec-note">' + mineList.length + ' شفت قادمة</span></div>' +
        (mineList.map(function (s) {
          return '<button type="button" class="pick-row" data-action="wiz-mine" data-key="' + s.dateKey + '" data-type="' + s.type + '">' +
            '<span class="pill t-' + s.type + '" style="width:26px;flex:0 0 26px">' + SH[s.type].short + '</span>' +
            '<span class="pick-main"><span class="pick-t">' + fmtLong(s.dateKey) + '</span>' +
            '<span class="pick-s">' + SH[s.type].label + ' · <span class="num rng">' + timeLabel(s.type) + '</span></span></span>' +
            '<span class="pick-chev">›</span></button>';
        }).join('') || '<div class="empty-state"><b>لا توجد شفتات قادمة</b></div>');
    }

    if (w.step === 2) {
      if (!w.target) {
        /* التسليم لكل الفريق: أي زميل يقدر يستلم شفتك طول ما الشفت ده مش عليه أصلاً. */
        var mineArr = ((state.assignments[w.mine.dateKey] || {})[w.mine.type] || []);
        var others = D.STAFF.filter(function (n) { return n.id !== me; });
        body = '<div class="sec-head"><span class="sec-title">اختيار عضو الفريق</span><span class="sec-note">' + others.length + ' عضو</span></div>' +
          others.map(function (n) {
            var cnt = compatibleSlots(n.id, w.mine).length;
            var hasMine = mineArr.indexOf(n.id) !== -1;
            var busy = !!shiftOf(w.mine.dateKey, n.id);
            var sub = hasMine
              ? 'عنده الشفت ده بالفعل في نفس اليوم'
              : (cnt ? cnt + ' شفت قابل للتبديل'
                     : (busy ? 'شغال النهاردة · يستلم شفتك' : 'مفيش شفت في اليوم ده — يستلم شفتك'));
            return '<button type="button" class="pick-row' + (hasMine ? ' dim' : '') + '"' +
              (hasMine ? ' disabled' : ' data-action="wiz-target" data-id="' + n.id + '"') + '>' +
              '<span class="id-av" style="width:32px;height:32px;flex:0 0 32px;font-size:12px">' + initials(n.name) + '</span>' +
              '<span class="pick-main"><span class="pick-t">' + esc(n.name) + '</span>' +
              '<span class="pick-s">' + sub + '</span></span>' +
              (hasMine ? '' : '<span class="pick-chev">›</span>') + '</button>';
          }).join('');
        nav = '<div class="wiz-nav"><button type="button" class="btn btn-ghost" data-action="wiz-back">السابق</button></div>';
      } else {
        var tgt = nurseById(w.target);
        var opts = compatibleSlots(w.target, w.mine);
        /* التسليم متاح لكل زميل طول ما الشفت ده مش عليه: الزميل يقدر يستلم شفتك فوق شفته */
        var giveRow = '<button type="button" class="pick-row" data-action="wiz-give">' +
            '<span class="pill t-' + w.mine.type + '" style="width:26px;flex:0 0 26px">' + SH[w.mine.type].short + '</span>' +
            '<span class="pick-main"><span class="pick-t">تسليم من غير ما آخد منه حاجة</span>' +
            '<span class="pick-s">' + esc(tgt.name.split(' ')[0]) + ' يستلم شفتك ومش بيديك شفت</span></span>' +
            '<span class="pick-chev">›</span></button>';
        body = '<div class="sec-head"><span class="sec-title">شفت ' + esc(tgt.name.split(' ')[0]) + '</span>' +
          '<span class="sec-note">' + (opts.length ? opts.length + ' متاحة' : 'مفيش شفت للتبديل') + '</span></div>' + giveRow +
          (opts.map(function (s) {
            return '<button type="button" class="pick-row" data-action="wiz-theirs" data-key="' + s.dateKey + '" data-type="' + s.type + '">' +
              '<span class="pill t-' + s.type + '" style="width:26px;flex:0 0 26px">' + SH[s.type].short + '</span>' +
              '<span class="pick-main"><span class="pick-t">' + fmtLong(s.dateKey) + '</span>' +
              '<span class="pick-s">' + SH[s.type].label + ' · <span class="num rng">' + timeLabel(s.type) + '</span></span></span>' +
              '<span class="pick-chev">›</span></button>';
          }).join(''));
        nav = '<div class="wiz-nav"><button type="button" class="btn btn-ghost" data-action="wiz-back-nurse">عضو آخر</button></div>';
      }
    }

    if (w.step === 3) {
      var t2 = nurseById(w.target);
      body = '<div class="sec-head"><span class="sec-title">تأكيد الطلب</span></div>' +
        '<div class="summary">' +
          '<div class="row"><span>شفتك</span><b>' + fmtShort(w.mine.dateKey) + ' · ' + SH[w.mine.type].label + '</b></div>' +
          (w.give || !w.theirs
            ? '<div class="row"><span>النوع</span><b>تسليم — ' + esc(t2.name.split(' ')[0]) + ' يستلم شفتك ومش بيديك شفت</b></div>'
            : '<div class="row"><span>شفت ' + esc(t2.name.split(' ')[0]) + '</span><b>' + fmtShort(w.theirs.dateKey) + ' · ' + SH[w.theirs.type].label + '</b></div>') +
        '</div>' +
        '<label class="small muted" for="wizNote" style="display:block;margin-bottom:6px">سبب التبديل (اختياري)</label>' +
        '<textarea class="note" id="wizNote" placeholder="مثال: ظرف عائلي، موعد طبي…">' + esc(w.note) + '</textarea>' +
        '<div class="wiz-nav">' +
          '<button type="button" class="btn btn-ghost" data-action="wiz-back">السابق</button>' +
          '<button type="button" class="btn btn-primary" data-action="wiz-send">إرسال الطلب</button>' +
        '</div>';
    }

    openSheet(sheetHead('طلب تبديل شفت', 'الخطوة <span class="num">' + w.step + '</span> من <span class="num">3</span>') + bars + body + nav);
  }
  /* ---------- الفريق (إدارة التمريض) ---------- */
  function shiftCountsFor(nurseId, keys) {
    var c = { day: 0, night: 0, total: 0, hours: 0 };
    for (var i = 0; i < keys.length; i++) {
      var day = state.assignments[keys[i]];
      if (!day) continue;
      for (var j = 0; j < ORDER.length; j++) {
        var t = ORDER[j];
        if ((day[t] || []).indexOf(nurseId) !== -1) { c[t]++; c.total++; c.hours += SH[t].hours; }
      }
    }
    return c;
  }

  /* مساعدو التمريض ومشرفهم: نفس صفوف الفريق ونفس أدوات الحساب */
  function assistStaffRows(people, badge, canEdit, q) {
    return people.filter(function (n) {
      if (!q) return true;
      return String(n.name || '').indexOf(q) !== -1 || String(n.code || n.id).toLowerCase().indexOf(q.toLowerCase()) !== -1;
    }).map(function (n) {
      var inner = '<span class="pa">' + initials(n.name || '') + '</span>' +
        '<span class="pick-main"><span class="pick-t">' + esc(n.name || '') +
        '<span class="sup-badge">' + badge + '</span></span>' +
        '<span class="pick-s"><span class="num">' + esc(n.code || n.id) + '</span></span></span>';
      return canEdit
        ? '<button type="button" class="pick-row" data-action="edit-staff" data-id="' + esc(n.id) + '">' + inner + '</button>'
        : '<div class="pick-row" style="cursor:default">' + inner +
          '<button type="button" class="btn btn-ghost" style="min-height:30px;padding:0 10px;font-size:11px" data-action="view-profile" data-id="' + esc(n.id) + '">بيانات</button></div>';
    }).join('');
  }
  function assistStaffCard(canEdit, q) {
    var list = D.ASSISTANTS || [], sups = D.ASUPS || [];
    var rows = assistStaffRows(list, 'مساعد', canEdit, q);
    var srows = assistStaffRows(sups, 'مشرف مساعدين', canEdit, q);
    if (!rows && !srows) return '';
    return '<div class="card"><div class="sec-head"><span class="sec-title">مساعدو التمريض</span>' +
      '<span class="sec-note"><span class="num">' + list.length + '</span> مساعد</span></div>' +
      (rows || '<div class="empty-state"><b>لا نتيجة</b></div>') + '</div>' +
      (srows ? '<div class="card"><div class="sec-head"><span class="sec-title">مشرف المساعدين</span></div>' + srows + '</div>' : '');
  }

  function renderStaff() {
    if (state.role !== 'head' && state.role !== 'supervisor') { $('#view-staff').innerHTML = ''; return; }
    var canEdit = state.role === 'head';
    var mi = monthInfo(), keys = monthKeys();
    var q = (state.staffQ || '').trim();

    var totals = { day: 0, night: 0, total: 0 };
    var rowsData = staffPool().map(function (n) {
      var c = shiftCountsFor(n.id, keys);
      totals.day += c.day; totals.night += c.night; totals.total += c.total;
      return { n: n, c: c };
    });
    var shortDays = 0;
    for (var d = 0; d < keys.length; d++) if (shortDay(keys[d])) shortDays++;

    var list = rowsData.filter(function (r) {
      if (!q) return true;
      return r.n.name.indexOf(q) !== -1 || String(r.n.code || '').indexOf(q.toLowerCase()) !== -1;
    });

    var avg = D.STAFF.length ? (totals.total / D.STAFF.length).toFixed(1) : '0';

    var head = '<div class="card card-tight" style="margin-bottom:10px">' +
      '<div class="sec-head"><span class="sec-title">الفريق — ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
      '<span class="sec-note"><span class="num">' + staffPool().length + '</span> عضو</span></div>' +
      '<div class="stats">' +
        '<div class="stat"><div class="stat-num num">' + totals.total + '</div><div class="stat-lbl">شفت موزّع</div></div>' +
        '<div class="stat t-day"><div class="stat-num num">' + totals.day + '</div><div class="stat-lbl">Long</div></div>' +
        '<div class="stat t-night"><div class="stat-num num">' + totals.night + '</div><div class="stat-lbl">Night</div></div>' +
      '</div>' +
      '<div class="small muted" style="margin-top:8px">أيام أقل من الحد الأدنى: <b class="num">' + shortDays + '</b> · المتوسط لكل عضو: <b class="num">' + avg + '</b> شفت</div>' +
      '<div class="search-row" style="margin-top:10px"><input class="f-in" id="staffSearch" type="search" placeholder="بحث بالاسم أو الكود…" value="' + esc(state.staffQ || '') + '"></div>' +
      (canEdit ? '<button type="button" class="btn btn-primary btn-block" data-action="new-staff">إضافة عضو أو إشراف</button>' : '') +
      '<button type="button" class="btn btn-primary btn-block" data-action="open-report">تقرير الشهر وطباعته (A4)</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="open-pen">سجل الجزاءات</button>' +
      '</div>';

    var rows = list.map(function (r) {
      var c = r.c;
      var inner = '<span class="pa">' + initials(r.n.name) + '</span>' +
        '<span class="pick-main"><span class="pick-t">' + esc(r.n.name) +
        (r.n.role === 'supervisor' ? '<span class="sup-badge">إشراف</span>' : '') + '</span>' +
        '<span class="pick-s"><span class="num">' + esc(r.n.code || r.n.id) + '</span> · ن <span class="num">' + c.day +
        '</span> · ل <span class="num">' + c.night + '</span></span></span>' +
        (penCountFor(r.n.id) ? '<span class="pen-badge num" title="جزاءات سارية">' + penCountFor(r.n.id) + '</span>' : '') +
        '<span class="staff-total num">' + c.total + '</span>';
      return canEdit
        ? '<button type="button" class="pick-row" data-action="edit-staff" data-id="' + r.n.id + '">' + inner + '</button>'
        : '<div class="pick-row" style="cursor:default">' + inner +
          '<button type="button" class="btn btn-ghost" style="min-height:30px;padding:0 10px;font-size:11px" data-action="view-profile" data-id="' + esc(r.n.id) + '">بيانات</button></div>';
    }).join('');

    $('#view-staff').innerHTML = demoNote() + presenceCard() + head +
      '<div class="card"><div class="sec-head"><span class="sec-title">القائمة</span>' +
      '<span class="sec-note">' + (canEdit ? 'الضغط على الاسم يفتح التعديل' : 'قائمة القسم') + '</span></div>' +
      (rows || '<div class="empty-state"><b>لا نتيجة</b>يمكن البحث بجزء من الاسم أو الكود</div>') + '</div>' +
      assistStaffCard(canEdit, q);

    var si = $('#staffSearch');
    if (si) {
      si.addEventListener('input', function () {
        state.staffQ = si.value;
        renderStaff();
        var a = $('#staffSearch');
        if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
      });
    }
  }

  /* ---------- إضافة عضو أو إشراف: سجل الكادر والحساب في خطوة واحدة ---------- */
  function openNewStaff() {
    if (state.role !== 'head') { toast('الإضافة لإدارة التمريض فقط'); return; }
    state.nsRole = 'nurse';
    openSheet(sheetHead('إضافة عضو أو إشراف', 'سجل الكادر وحساب الدخول معاً') +
      '<label class="gate-lbl" for="nsName">الاسم كما يظهر في التطبيق</label>' +
      '<input class="gate-in" id="nsName" type="text" placeholder="مثال: سارة محمد" autocomplete="off">' +
      '<label class="gate-lbl" for="nsCode">كود الدخول</label>' +
      '<input class="gate-in num" id="nsCode" type="text" placeholder="مثال: s006" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<div class="small muted" style="margin:-6px 2px 12px">حروف إنجليزية صغيرة وأرقام، من 3 إلى 20.</div>' +
      '<label class="gate-lbl">الدور</label>' +
      '<div class="seg" id="nsRole">' +
        '<button type="button" class="seg-btn on" data-action="ns-role" data-role="nurse">عضو</button>' +
        '<button type="button" class="seg-btn" data-action="ns-role" data-role="supervisor">إشراف</button>' +
      '</div>' +
      '<label class="keep-row" style="margin-top:14px"><input type="checkbox" id="nsAcc" checked><span>إنشاء حساب الدخول الآن</span></label>' +
      '<div class="small muted" style="margin:-4px 2px 12px">ستظهر كلمة المرور المؤقتة مرة واحدة بعد الحفظ، ويُطلب تغييرها في أول دخول.</div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-new-staff">حفظ وإضافة</button>');
  }

  function saveNewStaff() {
    if (state.role !== 'head') return;
    var nameEl = $('#nsName'), codeEl = $('#nsCode');
    if (!nameEl || !codeEl) return;
    var name = (nameEl.value || '').trim().replace(/\s+/g, ' ');
    var code = (codeEl.value || '').trim().toLowerCase().replace(/\s+/g, '');
    if (name.length < 3) { toast('الاسم قصير جداً'); return; }
    if (!/^[a-z0-9]{3,20}$/.test(code)) { toast('الكود: من 3 إلى 20 حرفاً إنجليزياً صغيراً أو رقماً'); return; }
    var clash = staffPool().concat([D.HEAD]).filter(function (x) {
      return String(x.code || '') === code || String(x.id) === code;
    });
    if (clash.length) { toast('هذا الكود مستخدم بالفعل'); return; }
    var role = state.nsRole === 'supervisor' ? 'supervisor' : 'staff';
    var order = 1;
    staffPool().forEach(function (x) { if ((x.order || 0) >= order) order = (x.order || 0) + 1; });
    var btn = $('[data-action="save-new-staff"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    var rec = { id: code, name: name, code: code, role: role, order: order, job: role === 'supervisor' ? 'إشراف تمريض' : 'تمريض' };
    db.collection(STAFF).doc(code).set({ name: name, code: code, job: rec.job, role: role, order: order }).then(function () {
      bumpStaffVer();
      logChange('staff', 'إضافة ' + (role === 'supervisor' ? 'إشراف' : 'عضو') + ': ' + name + ' (' + code + ')', {});
      var makeAcc = $('#nsAcc') ? $('#nsAcc').checked : true;
      if (!makeAcc) { closeSheet(); toast('أُضيفت ' + name.split(' ')[0]); return; }
      return createAccount(code, rec);
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ وإضافة'; }
      toast('تعذّر الحفظ — يُرجى إعادة المحاولة');
    });
  }

  function openStaffEdit(id) {
    if (state.role !== 'head') return;
    var n = nurseById(id);
    var pm = (n && n.perms && typeof n.perms === 'object') ? n.perms : {};
    openSheet(sheetHead('تعديل بيانات عضو الفريق', esc(n.name)) +
      '<label class="gate-lbl" for="stName">الاسم كما يظهر في التطبيق</label>' +
      '<input class="gate-in" id="stName" type="text" value="' + esc(n.name) + '">' +
      '<label class="gate-lbl" for="stCode">كود الدخول</label>' +
      '<input class="gate-in num" id="stCode" type="text" value="' + esc(n.code || n.id) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<div class="small muted" style="margin:-6px 2px 14px">حروف إنجليزية صغيرة وأرقام فقط. تغيير الكود يغيّر ما يُكتب عند الدخول، ولا يغيّر كلمة المرور.</div>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-bottom:8px" data-action="view-profile" data-id="' + esc(id) + '">البيانات الشخصية</button>' +
      '<div class="gate-lbl">صلاحيات إضافية</div>' +
      '<label style="display:flex;align-items:center;gap:10px;padding:11px 13px;border:1px solid var(--line,#dbe2ea);border-radius:12px;margin-bottom:8px;font-weight:700;font-size:13px">' +
        '<input type="checkbox" id="permCases"' + (pm.cases ? ' checked' : '') + ' style="width:18px;height:18px;flex:0 0 18px;accent-color:#1d4ed8">' +
        '<span>تعديل الحالات</span></label>' +
      '<label style="display:flex;align-items:center;gap:10px;padding:11px 13px;border:1px solid var(--line,#dbe2ea);border-radius:12px;margin-bottom:8px;font-weight:700;font-size:13px">' +
        '<input type="checkbox" id="permDist"' + (pm.distribution ? ' checked' : '') + ' style="width:18px;height:18px;flex:0 0 18px;accent-color:#1d4ed8">' +
        '<span>تعديل التوزيعة</span></label>' +
      '<div class="small muted" style="margin:-2px 2px 12px">العضو بيفضل في الطاقم بشفتاته وتوزيعته زي ما هو. الصلاحية تُطبَّق في الفتح القادم للتطبيق عنده.</div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-staff" data-id="' + id + '">حفظ</button>');
  }

  function saveStaff(id) {
    if (state.role !== 'head') return;
    var n = nurseById(id);
    var nameEl = $('#stName'), codeEl = $('#stCode');
    if (!nameEl || !codeEl) return;
    var name = (nameEl.value || '').trim().replace(/\s+/g, ' ');
    var code = (codeEl.value || '').trim().toLowerCase().replace(/\s+/g, '');
    if (name.length < 3) { toast('الاسم قصير جداً'); return; }
    if (!/^[a-z0-9]{3,20}$/.test(code)) { toast('الكود: من 3 إلى 20 حرفاً إنجليزياً صغيراً أو رقماً'); return; }
    var clash = D.STAFF.concat([D.HEAD]).filter(function (x) { return x.id !== id && String(x.code || '') === code; });
    if (clash.length) { toast('هذا الكود مستخدم بالفعل'); return; }

    var oldCode = n.code || id;
    var email = n.email || (oldCode + '@rota.local');
    var pc = $('#permCases'), pd = $('#permDist');
    var perms = { cases: !!(pc && pc.checked), distribution: !!(pd && pd.checked) };
    var prevPerms = (n.perms && typeof n.perms === 'object') ? n.perms : {};
    var permsChanged = !!perms.cases !== !!prevPerms.cases || !!perms.distribution !== !!prevPerms.distribution;
    var batch = db.batch();
    batch.set(db.collection(STAFF).doc(id), { name: name, code: code, perms: perms }, { merge: true });
    if (n.uid) batch.set(db.collection(USERS).doc(n.uid), { perms: perms }, { merge: true });
    if (oldCode !== code) {
      batch.set(db.collection('codes').doc(code), { email: email, staffId: id }, { merge: true });
      batch.delete(db.collection('codes').doc(oldCode));
    }
    var btn = $('[data-action="save-staff"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    batch.commit().then(function () {
      if (permsChanged) {
        var on = [];
        if (perms.cases) on.push('الحالات');
        if (perms.distribution) on.push('التوزيعة');
        logChange('perms', 'صلاحيات ' + name + ': ' + (on.length ? on.join('، ') : 'لا شيء'), {});
      }
      bumpStaffVer();
      closeSheet();
      toast('تم حفظ بيانات ' + name.split(' ')[0]);
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ'; }
      toast('تعذّر الحفظ — يُرجى إعادة المحاولة');
    });
  }

  /* ---------- التنبيهات ---------- */
  function notifySupported() { return typeof Notification !== 'undefined'; }
  function notifyStateLabel() {
    if (!notifySupported()) return 'هذا المتصفح لا يدعم التنبيهات';
    if (Notification.permission === 'granted') return 'مفعّلة على هذا الجهاز';
    if (Notification.permission === 'denied') return 'مرفوضة من إعدادات المتصفح';
    return 'غير مفعّلة على هذا الجهاز';
  }
  function enableNotify() {
    if (!notifySupported()) { toast('هذا المتصفح لا يدعم التنبيهات'); return; }
    if (Notification.permission === 'denied') { toast('التنبيهات مرفوضة من إعدادات المتصفح — يُفتح الإذن من هناك'); return; }
    Notification.requestPermission().then(function (p) {
      if (p === 'granted') {
        db.collection(USERS).doc(state.uid).set({ notify: true }, { merge: true }).catch(function () { });
        toast('تم تفعيل التنبيهات على هذا الجهاز');
      } else {
        toast('لم يُسمح بالتنبيهات');
      }
      closeSheet();
      openAccount();
    });
  }
  function notifyNewSwap() {
    try {
      if (!notifySupported() || Notification.permission !== 'granted') return;
      if (!document.hidden) return;
      new Notification('طلب تبديل جديد', { body: 'لديك طلب تبديل شفت بانتظار موافقتك.', dir: 'rtl', lang: 'ar' });
    } catch (e) { }
  }

  /* ---------- التقرير الشهري ---------- */
  function openReport() {
    if (state.role !== 'head' && state.role !== 'supervisor') return;
    renderReport();
    $('#reportRoot').hidden = false;
    if (!document.getElementById('reportPage')) {
      var pg = document.createElement('style');
      pg.id = 'reportPage';
      pg.textContent = '@page{size:A4 landscape;margin:8mm}';
      document.head.appendChild(pg);
    }
    window.scrollTo(0, 0);
  }

  function closeReport() {
    $('#reportRoot').hidden = true;
    var pg = document.getElementById('reportPage');
    if (pg) pg.remove();
  }

  function printReport() {
    window.print();
  }

  /* ---------- روستر الشهر: يوم بيوم، الطاقم كله ---------- */
  function rosterNames(k, t) {
    var a = state.assignments[k] || {};
    return (a[t] || []).map(function (id) { return nurseById(id).name; });
  }
  function rosterCell(list, req) {
    var n = list.length, isShort = (req && n < req);
    return '<td class="rc-sh' + (isShort ? ' rc-short' : '') + '"><b class="rc-n num">' + n + (req ? '/' + req : '') + '</b>' +
      (n ? '<span class="rc-nm">' + esc(list.join(' · ')) + '</span>' : '<span class="rc-none">—</span>') + '</td>';
  }
  function rosterTableHTML(keys) {
    var R = D.REQUIREMENT || {};
    var rows = keys.map(function (k) {
      var d = H.parseKey(k), a = state.assignments[k] || {};
      var duty = [];
      if (a.dutyDay) duty.push(SH.day.label + ': ' + nurseById(a.dutyDay).name);
      if (a.dutyNight) duty.push(SH.night.label + ': ' + nurseById(a.dutyNight).name);
      var st = (state.dayStatus || {})[k] || '';
      var dd = ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2);
      var dateCell = '<td class="rc-date"><b class="num">' + dd + '</b><span>' + DOW[d.getDay()] + '</span>' +
        (st ? '<span class="rc-st' + (st === 'draft' ? ' draft' : '') + '">' + (st === 'draft' ? 'مسودة' : 'منشور') + '</span>' : '') + '</td>';
      var asCell = '<td class="rc-as" id="rcas-' + k + '"><span class="rc-none">—</span></td>';
      var dutyCell = '<td class="rc-duty">' + (duty.length ? esc(duty.join(' · ')) : '<span class="rc-none">—</span>') + '</td>';
      var L1 = rosterNames(k, 'day'), L2 = rosterNames(k, 'morning'), L3 = rosterNames(k, 'afternoon'), L4 = rosterNames(k, 'night');
      if (!L1.length && !L2.length && !L3.length && !L4.length && !duty.length) {
        return '<tr class="rc-blank">' + dateCell + '<td class="rc-empty" colspan="4">بدون توزيع</td>' + asCell + dutyCell + '</tr>';
      }
      return '<tr>' + dateCell +
        rosterCell(L1, R.day) + rosterCell(L2, R.morning) + rosterCell(L3, R.afternoon) + rosterCell(L4, R.night) +
        asCell + dutyCell + '</tr>';
    }).join('');
    return '<div class="rep-sec-t">تفصيل يوم بيوم</div>' +
      '<table class="rep-table rep-roster"><thead><tr>' +
      '<th>التاريخ</th><th>Long</th><th>Morning</th><th>After</th><th>Night</th>' +
      '<th>المساعدون</th><th>إشراف الشفت</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }
  function loadReportAssist(keys) {
    if (!keys || !keys.length) return;
    db.collection('dists')
      .where(firebase.firestore.FieldPath.documentId(), '>=', keys[0])
      .where(firebase.firestore.FieldPath.documentId(), '<=', keys[keys.length - 1])
      .get().then(function (snap) {
        var map = {};
        snap.forEach(function (doc) { map[doc.id] = doc.data() || {}; });
        keys.forEach(function (k) {
          var cell = document.getElementById('rcas-' + k);
          if (!cell) return;
          var as = (map[k] || {}).assist || {}, parts = [];
          ['day', 'night'].forEach(function (t) {
            var ids = as[t] || [];
            if (ids.length) parts.push(SH[t].label + ': ' + ids.map(function (id) { return nurseById(id).name; }).join(' · '));
          });
          cell.innerHTML = parts.length ? esc(parts.join(' | ')) : '<span class="rc-none">—</span>';
        });
      }).catch(function (e) {
        if (window.console) console.error(e);
        keys.forEach(function (k) {
          var cell = document.getElementById('rcas-' + k);
          if (cell) cell.innerHTML = '<span class="rc-none">تعذّر التحميل</span>';
        });
      });
  }

  /* ---------- الروستر الشبكي: شخص × يوم، مجموعات بالدور ---------- */
  var GLET = { day: 'L', morning: 'M', afternoon: 'A', night: 'N' };
  function shiftOf(k, id) {
    var a = state.assignments[k] || {};
    for (var i = 0; i < ORDER.length; i++) {
      var t = ORDER[i];
      if ((a[t] || []).indexOf(id) !== -1) return t;
    }
    if (a.dutyDay === id) return 'day';
    if (a.dutyNight === id) return 'night';
    return '';
  }
  function gridHead(keys) {
    var h = '<tr><th class="g-name">الاسم</th><th class="g-code">الكود</th>';
    keys.forEach(function (k) {
      var d = H.parseKey(k), we = (d.getDay() === 5 || d.getDay() === 6);
      h += '<th class="g-d' + (we ? ' g-we' : '') + '"><b>' + d.getDate() + '</b><i>' + DOW[d.getDay()].slice(0, 3) + '</i></th>';
    });
    return h + '</tr>';
  }
  function gridGroup(title, people, keys, mode, req) {
    if (!people.length) return '';
    var rows = people.map(function (p) {
      var cells = '';
      keys.forEach(function (k) {
        var d = H.parseKey(k), we = (d.getDay() === 5 || d.getDay() === 6) ? ' g-we' : '';
        if (mode === 'assist') {
          cells += '<td class="g-d' + we + '" id="gas-' + p.id + '-' + d.getDate() + '"></td>';
        } else {
          var t = shiftOf(k, p.id);
          cells += '<td class="g-d' + we + '">' + (t ? '<span class="g-s c-' + t + '">' + GLET[t] + '</span>' : '') + '</td>';
        }
      });
      return '<tr><td class="g-name" title="' + esc(p.name) + '">' + esc(p.name) + '</td><td class="g-code num">' + esc(p.code || p.id) + '</td>' + cells + '</tr>';
    }).join('');
    var foot = '';
    if (req) {
      var f = '';
      keys.forEach(function (k) {
        if (mode === 'assist') {
          f += '<td class="g-d g-low" id="gaf-' + H.parseKey(k).getDate() + '"></td>';
          return;
        }
        var n = 0;
        people.forEach(function (p) { if (shiftOf(k, p.id)) n++; });
        f += '<td class="g-d' + ((n < req) ? ' g-low' : '') + '">' + (n || '') + '</td>';
      });
      foot = '<tr class="g-foot"><td class="g-name">عدد الشفتات <i>المطلوب ' + req + '</i></td><td class="g-code"></td>' + f + '</tr>';
    }
    return '<div class="g-block"><div class="g-title">' + esc(title) + ' <span>' + people.length + '</span></div>' +
      '<div class="grid-wrap"><table class="g-t"><thead>' + gridHead(keys) + '</thead><tbody>' + rows + foot + '</tbody></table></div></div>';
  }
  function gridHTML(keys) {
    var mi = monthInfo(), R = D.REQUIREMENT || {};
    var leg = '<div class="g-legend">' + ['day', 'morning', 'afternoon', 'night'].map(function (t) {
      return '<span><b class="g-s c-' + t + '">' + GLET[t] + '</b>' + esc(SH[t].label) + ' ' + esc(SH[t].start) + '–' + esc(SH[t].end) + '</span>';
    }).join('') + '</div>';
    return '<div class="rep-sec-t">روستر الشهر — ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</div>' + leg +
      gridGroup('التمريض', (D.STAFF || []).slice(), keys, 'shift', (R.day || 0) + (R.night || 0)) +
      gridGroup('المساعدون', (D.ASSISTANTS || []).slice(), keys, 'assist', 5) +
      gridGroup('المشرفون', (D.SUPERVISORS || []).concat(D.ASUPS || []), keys, 'shift', 0);
  }
  var GRID_MAP = null, GRID_MKEY = '';
  function applyAssist(keys) {
    if (!GRID_MAP) return;
    keys.forEach(function (k) {
      var day = H.parseKey(k).getDate();
      var as = (GRID_MAP[k] || {}).assist || {};
      var tot = 0;
      ['day', 'night'].forEach(function (t) {
        var arr = as[t] || [];
        tot += arr.length;
        arr.forEach(function (id) {
          var cell = document.getElementById('gas-' + id + '-' + day);
          if (cell) cell.innerHTML = '<span class="g-s c-' + t + '">' + GLET[t] + '</span>';
        });
      });
      var fcell = document.getElementById('gaf-' + day);
      if (fcell) {
        fcell.innerHTML = tot ? tot : '';
        fcell.className = (tot >= 5) ? 'g-d' : 'g-d g-low';
      }
    });
  }
  function fillGridAssist(keys) {
    if (!keys || !keys.length) return;
    var mkey = keys[0];
    if (GRID_MAP && GRID_MKEY === mkey) { applyAssist(keys); return; }
    var map = {}, left = keys.length, done = false;
    keys.forEach(function (k) {
      db.collection('dists').doc(k).get().then(function (snap) {
        if (snap.exists) map[k] = snap.data() || {};
      }).catch(function () { }).then(function () {
        left--;
        if (left <= 0 && !done) {
          done = true; GRID_MAP = map; GRID_MKEY = mkey; applyAssist(keys);
        }
      });
    });
  }

  function renderReport() {
    var mi = monthInfo(), keys = monthKeys(), R0 = D.REQUIREMENT || {};
    var rows = '', t = { day: 0, night: 0, total: 0, hours: 0 };
    D.STAFF.forEach(function (n, i) {
      var c = shiftCountsFor(n.id, keys);
      t.day += c.day; t.night += c.night; t.total += c.total; t.hours += c.hours;
      rows += '<tr>' +
        '<td class="num">' + (i + 1) + '</td>' +
        '<td class="nm">' + esc(n.name) + '</td>' +
        '<td class="num">' + esc(n.code || n.id) + '</td>' +
        '<td class="num">' + c.day + '</td>' +
        '<td class="num">' + c.night + '</td>' +
        '<td class="num"><b>' + c.total + '</b></td>' +
        '<td class="num">' + c.hours + '</td>' +
        '</tr>';
    });
    var shortDays = 0, emptyDays = 0;
    for (var d = 0; d < keys.length; d++) {
      if (shortDay(keys[d])) shortDays++;
      var _ea = state.assignments[keys[d]] || {}, _any = false;
      for (var _q = 0; _q < ORDER.length; _q++) if ((_ea[ORDER[_q]] || []).length) { _any = true; break; }
      if (!_any) emptyDays++;
    }
    var avg = D.STAFF.length ? (t.total / D.STAFF.length).toFixed(1) : '0';
    var today = new Date();
    var stamp = today.getDate() + '/' + (today.getMonth() + 1) + '/' + today.getFullYear();

    $('#reportRoot').innerHTML =
      '<div class="report-bar">' +
        '<span class="rep-title">تقرير ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
        '<button type="button" class="btn btn-ghost" data-action="close-report">إغلاق</button>' +
        '<button type="button" class="btn btn-primary" data-action="print-report">طباعة / PDF</button>' +
      '</div>' +
      '<div class="report-sheet">' +
        '<div class="rep-head">' +
          '<div><h1>تقرير عندنا شفت</h1>' +
          '<div class="rep-sub">' + esc(D.DEPT) + ' · ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</div></div>' +
          '<div class="rep-meta">تاريخ التقرير: <span class="num">' + stamp + '</span><br>عدد أعضاء الطاقم: <span class="num">' + D.STAFF.length + '</span></div>' +
        '</div>' +
        '' +
        '<div class="rep-summary">' +
          '<span>إجمالي الشفتات<b class="num">' + t.total + '</b></span>' +
          '<span>Long<b class="num">' + t.day + '</b></span>' +
          '<span>Night<b class="num">' + t.night + '</b></span>' +
          '<span>إجمالي الساعات<b class="num">' + t.hours + '</b></span>' +
          '<span>المتوسط لكل عضو<b class="num">' + avg + '</b></span>' +
          '<span>أيام بدون توزيع<b class="num">' + emptyDays + '</b></span>' +
          '<span>أيام أقل من الحد الأدنى<b class="num">' + shortDays + '</b></span>' +
        '</div>' +
        '<table class="rep-table">' +
          '<thead><tr>' +
            '<th>#</th><th>عضو الطاقم</th><th>الكود</th><th>Long</th><th>Night</th><th>الإجمالي</th><th>ساعات</th>' +
          '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
          '<tfoot><tr>' +
            '<td colspan="3">الإجمالي</td>' +
            '<td class="num">' + t.day + '</td><td class="num">' + t.night + '</td>' +
            '<td class="num">' + t.total + '</td><td class="num">' + t.hours + '</td>' +
          '</tr></tfoot>' +
        '</table>' +
        gridHTML(keys) +
        '<div class="dbyday">' + rosterTableHTML(keys) + '</div>' +
        '<div class="rep-foot"><span>التغطية المطلوبة في الشفت: Long ' + (R0.day || 0) + ' · Night ' + (R0.night || 0) + '</span><span>عندنا شفت — قسم التمريض</span></div>' +
      '</div>';
    loadReportAssist(keys);
    fillGridAssist(keys);
  }

  /* ---------- حسابي: الاسم وكلمة المرور ---------- */
  function ownErr(msg) {
    var el = $('#ownErr');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function openOwnName() {
    var me = nurseById(state.me);
    openSheet(sheetHead('اسمي في التطبيق', 'يظهر في التوزيع والتقارير') +
      '<label class="gate-lbl" for="ownName">الاسم</label>' +
      '<input class="gate-in" id="ownName" type="text" value="' + esc(me.name) + '">' +
      '<div class="gate-err" id="ownErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-own-name">حفظ</button>');
  }

  function saveOwnName() {
    var el = $('#ownName');
    if (!el) return;
    var name = (el.value || '').trim().replace(/\s+/g, ' ');
    if (name.length < 3) { ownErr('الاسم قصير جداً'); return; }
    var btn = $('[data-action="save-own-name"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    db.collection(STAFF).doc(state.me).set({ name: name }, { merge: true }).then(function () {
      bumpStaffVer();
      closeSheet();
      toast('تم تحديث اسمك');
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ'; }
      ownErr('تعذّر الحفظ — يُرجى إعادة المحاولة');
    });
  }

  /* ---------- حسابي: اسم المستخدم (كود الدخول) ---------- */
  function canOwnCode() { return state.role === 'head' || state.role === 'supervisor'; }

  function openOwnCode() {
    if (!canOwnCode()) return;
    var me = nurseById(state.me);
    var cur = String(me.code || state.me);
    openSheet(sheetHead('اسم المستخدم', 'كود الدخول عند تسجيل الدخول') +
      '<label class="gate-lbl" for="ownCode">كود الدخول</label>' +
      '<input class="gate-in num" id="ownCode" type="text" value="' + esc(cur) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<div class="small muted" style="margin:-6px 2px 12px">حروف إنجليزية صغيرة وأرقام فقط، من 3 إلى 20. تغيير الكود يغيّر ما يُكتب عند الدخول، ولا يغيّر كلمة المرور.</div>' +
      '<div class="gate-err" id="ownErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-own-code">حفظ</button>');
  }

  function saveOwnCode() {
    if (!canOwnCode()) return;
    var el = $('#ownCode');
    if (!el) return;
    var code = (el.value || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!/^[a-z0-9]{3,20}$/.test(code)) { ownErr('الكود: من 3 إلى 20 حرفاً إنجليزياً صغيراً أو رقماً'); return; }
    var me = nurseById(state.me);
    var oldCode = String(me.code || state.me);
    if (code === oldCode) { ownErr('هذا هو كودك الحالي'); return; }
    var clash = D.STAFF.concat([D.HEAD]).filter(function (x) { return x.id !== state.me && String(x.code || '') === code; });
    if (clash.length) { ownErr('هذا الكود مستخدم بالفعل'); return; }
    var email = me.email || (oldCode + '@rota.local');
    var batch = db.batch();
    batch.set(db.collection(STAFF).doc(state.me), { code: code }, { merge: true });
    batch.set(db.collection('codes').doc(code), { email: email, staffId: state.me }, { merge: true });
    batch.delete(db.collection('codes').doc(oldCode));
    var btn = $('[data-action="save-own-code"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    batch.commit().then(function () {
      bumpStaffVer();
      me.code = code;
      closeSheet();
      toast('تم تحديث اسم المستخدم — يُستخدم الكود الجديد عند الدخول');
      openAccount();
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ'; }
      ownErr('تعذّر الحفظ — يُرجى إعادة المحاولة');
    });
  }

  /* ---------- البيانات الشخصية ----------
     وثيقة مستقلة لكل عضو في prof/{id}: لا يراها إلا صاحبها وإدارة التمريض والإشراف.
     تُقرأ عند فتح الشاشة فقط، فلا تضيف قراءة عند فتح التطبيق. */
  var PROF_FIELDS = [
    ['mobile', 'الموبايل', 'tel'],
    ['fullName', 'الاسم الرباعي', 'text'],
    ['gender', 'النوع', 'gender'],
    ['nationalId', 'الرقم القومي', 'text'],
    ['workplace', 'جهة العمل', 'text'],
    ['degree', 'المؤهل الدراسي', 'text'],
    ['address', 'العنوان', 'text']
  ];
  function profDoc(id) { return db.collection('prof').doc(id); }

  /* الحقول المطلوبة في مكان واحد: تعديل هذه القائمة وحدها يغيّر البوابة */
  var PROF_REQUIRED = ['mobile', 'fullName', 'nationalId', 'workplace', 'degree', 'address'];
  var PROF_LABEL = {
    mobile: 'الموبايل', fullName: 'الاسم الرباعي', gender: 'النوع',
    nationalId: 'الرقم القومي', workplace: 'جهة العمل', degree: 'المؤهل الدراسي', address: 'العنوان'
  };
  var PROF_GATE = { locked: false };

  function profMissing(v) {
    return PROF_REQUIRED.filter(function (k) { return !String((v || {})[k] || '').trim(); });
  }

  function profileFieldsHTML(v, canEdit, n) {
    return PROF_FIELDS.map(function (f) {
      var val = (f[0] === 'gender') ? String((n && n.gender) || '') : String(v[f[0]] || '');
      if (f[0] === 'gender') {
        if (!canEdit) return acctRow(f[1], val === 'm' ? 'ذكر' : (val === 'f' ? 'أنثى' : 'لم يُحدَّد'), '', '');
        return '<label class="gate-lbl" for="pf-gender">' + f[1] + '</label>' +
          '<select class="gate-in" id="pf-gender">' +
            '<option value=""' + (val ? '' : ' selected') + '>لم يُحدَّد</option>' +
            '<option value="m"' + (val === 'm' ? ' selected' : '') + '>ذكر</option>' +
            '<option value="f"' + (val === 'f' ? ' selected' : '') + '>أنثى</option>' +
          '</select>';
      }
      if (!canEdit) return acctRow(f[1], val ? esc(val) : '—', '', '');
      var need = PROF_REQUIRED.indexOf(f[0]) >= 0;
      return '<label class="gate-lbl" for="pf-' + f[0] + '">' + f[1] + (need ? ' <span style="color:#dc2626">*</span>' : '') + '</label>' +
        '<input class="gate-in' + (f[0] === 'mobile' || f[0] === 'nationalId' ? ' num' : '') + '" id="pf-' + f[0] +
        '" type="' + f[2] + '" value="' + esc(val) + '"' +
        (f[0] === 'nationalId' ? ' inputmode="numeric" maxlength="14"' : '') +
        ' autocapitalize="off" autocorrect="off" spellcheck="false">';
    }).join('');
  }

  /* بوابة البيانات: تُفتح بعد الدخول لو ناقص أي حقل مطلوب، ولا تُغلق إلا بالحفظ.
     لو تعذّرت قراءة البيانات (شبكة) لا نقفل التطبيق على أحد. */
  function checkProfileGate() {
    if (!state.me) return;
    profDoc(state.me).get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var miss = profMissing(v);
      if (!miss.length) return;
      openProfGate();
    }).catch(function () { });
  }

  function openProfGate() {
    PROF_GATE.locked = true;
    var old = document.getElementById('profGate');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var el = document.createElement('div');
    el.className = 'gate';
    el.id = 'profGate';
    el.style.alignItems = 'flex-start';
    el.style.paddingTop = '16px';
    el.innerHTML = '<div class="gate-card" style="max-width:520px">' +
      '<div style="font-size:19px;font-weight:800;margin:0 2px 6px">' + gsel(state.me, 'كمّل بياناتك', 'كمّلي بياناتك', 'كمّل بياناتك') + '</div>' +
      '<div style="font-size:12.5px;opacity:.75;margin:0 2px 14px;line-height:1.6">البيانات المعلَّمة بـ * مطلوبة مرة واحدة قبل استخدام التطبيق. ' + gsel(state.me, 'تعدّلها', 'تعدّليها', 'تعدّلها') + ' بعد كده من «حسابي».</div>' +
      profileFieldsHTML({}, true, nurseById(state.me)) +
      '<div class="gate-err" id="pfErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-profile" data-id="' + esc(state.me) + '" style="margin-top:14px">حفظ ومتابعة</button>' +
      '<button type="button" class="btn btn-ghost btn-block" data-action="sign-out" style="margin-top:8px">خروج من الحساب</button>' +
      '</div>';
    document.body.appendChild(el);
  }

  function openProfile(id, editable) {
    var n = nurseById(id);
    var canEdit = !!editable && (state.me === id || state.role === 'head');
    profDoc(id).get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var body = profileFieldsHTML(v, canEdit, n);
      openSheet(sheetHead('البيانات الشخصية', esc(n.name) + (canEdit ? ' · تُحفظ لك وحدك' : ' · للقراءة فقط')) +
        body +
        '<div class="gate-err" id="pfErr" hidden></div>' +
        (canEdit ? '<button type="button" class="btn btn-primary btn-block" data-action="save-profile" data-id="' + esc(id) + '">حفظ</button>' : '') +
        '<div class="small muted" style="margin:10px 2px 0">الرقم القومي 14 رقماً. هذه البيانات لا يراها إلا صاحب الحساب وإدارة التمريض والإشراف.</div>');
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر تحميل البيانات');
    });
  }

  function saveProfile(id) {
    if (!(state.me === id || state.role === 'head')) return;
    var out = {}, gender = '';
    PROF_FIELDS.forEach(function (f) {
      var el = document.getElementById('pf-' + f[0]);
      if (!el) return;
      if (f[0] === 'gender') { gender = (el.value || '').trim(); return; }
      out[f[0]] = (el.value || '').trim();
    });
    if (gender !== '' && gender !== 'm' && gender !== 'f') gender = '';
    var err = '';
    if (out.mobile && !/^[0-9+\s-]{8,15}$/.test(out.mobile)) err = 'رقم الموبايل غير صحيح';
    else if (out.nationalId && !/^[0-9]{14}$/.test(out.nationalId)) err = 'الرقم القومي 14 رقماً بالضبط';
    var e2 = document.getElementById('pfErr');
    if (!err) {
      var miss = profMissing(out);
      if (miss.length) {
        err = 'مطلوب: ' + miss.map(function (k) { return PROF_LABEL[k] || k; }).join(' · ');
        var first = document.getElementById('pf-' + miss[0]);
        if (first && first.focus) { try { first.focus(); first.scrollIntoView({ block: 'center' }); } catch (e) { } }
      }
    }
    if (err) { if (e2) { e2.textContent = err; e2.hidden = false; try { e2.scrollIntoView({ block: 'center' }); } catch (e) { } } return; }
    out.updatedAt = firebase.firestore.FieldValue.serverTimestamp();
    var btn = document.querySelector('[data-action="save-profile"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    var batch = db.batch();
    batch.set(profDoc(id), out, { merge: true });
    batch.set(db.collection(STAFF).doc(id), { gender: gender }, { merge: true });
    batch.commit().then(function () {
      bumpStaffVer();
      closeSheet();
      if (PROF_GATE.locked) {
        PROF_GATE.locked = false;
        var g = document.getElementById('profGate');
        if (g && g.parentNode) g.parentNode.removeChild(g);
        toast('تم حفظ بياناتك — أهلاً بك');
        render();
        return;
      }
      toast('تم حفظ البيانات الشخصية');
      if (id === state.me) openAccount();
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ'; }
      if (e2) { e2.textContent = 'تعذّر الحفظ — يُرجى إعادة المحاولة'; e2.hidden = false; }
    });
  }

  function openOwnPass() {
    openSheet(sheetHead('تغيير كلمة المرور', 'إدخال كلمة المرور الحالية ثم الجديدة') +
      '<label class="gate-lbl" for="curPass">كلمة المرور الحالية</label>' +
      '<input class="gate-in" id="curPass" type="password" autocomplete="current-password">' +
      '<label class="gate-lbl" for="ownP1">كلمة المرور الجديدة</label>' +
      '<input class="gate-in" id="ownP1" type="password" autocomplete="new-password">' +
      '<label class="gate-lbl" for="ownP2">تأكيدها</label>' +
      '<input class="gate-in" id="ownP2" type="password" autocomplete="new-password">' +
      '<div class="gate-err" id="ownErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-own-pass">حفظ كلمة المرور</button>');
  }

  function saveOwnPass() {
    var cur = $('#curPass'), p1 = $('#ownP1'), p2 = $('#ownP2');
    if (!cur || !p1 || !p2) return;
    var a = p1.value || '', b = p2.value || '';
    if (!cur.value) { ownErr('يُرجى إدخال كلمة المرور الحالية'); return; }
    if (a.length < 8) { ownErr('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل'); return; }
    if (a !== b) { ownErr('كلمتا المرور غير متطابقتين'); return; }
    var u = auth.currentUser;
    if (!u || !u.email) { ownErr('انتهت الجلسة. يُرجى تسجيل الدخول من جديد.'); return; }
    var btn = $('[data-action="save-own-pass"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    ownErr('');
    var cred = firebase.auth.EmailAuthProvider.credential(u.email, cur.value);
    u.reauthenticateWithCredential(cred).then(function () {
      return u.updatePassword(a);
    }).then(function () {
      closeSheet();
      toast('تم تغيير كلمة المرور');
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة المرور'; }
      var msg = 'تعذّر تغيير كلمة المرور. يُرجى إعادة المحاولة.';
      if (e && (e.code === 'auth/wrong-password' || e.code === 'auth/invalid-credential')) msg = 'كلمة المرور الحالية غير صحيحة';
      else if (e && e.code === 'auth/weak-password') msg = 'كلمة المرور ضعيفة. استخدام 8 أحرف أو أكثر.';
      else if (e && e.code === 'auth/too-many-requests') msg = 'محاولات كثيرة. الانتظار قليلاً ثم إعادة المحاولة.';
      ownErr(msg);
    });
  }

  /* ---------- اسم القسم ---------- */
  function openDeptName() {
    if (state.role !== 'head') return;
    openSheet(sheetHead('اسم القسم', 'يظهر في الترويسة والتقرير وشاشة الدخول') +
      '<label class="gate-lbl" for="deptNameIn">اسم القسم</label>' +
      '<input class="gate-in" id="deptNameIn" type="text" value="' + esc(D.DEPT) + '">' +
      '<div class="gate-err" id="ownErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="save-dept">حفظ</button>');
  }

  function saveDeptName() {
    if (state.role !== 'head') return;
    var el = $('#deptNameIn');
    if (!el) return;
    var v = (el.value || '').trim().replace(/\s+/g, ' ');
    if (v.length < 3) { ownErr('الاسم قصير جداً'); return; }
    db.collection('settings').doc('dept').set({ name: v }, { merge: true })
      .then(function () { D.setDept(v); applyDept(); closeSheet(); toast('تم تحديث اسم القسم'); })
      .catch(function (e) { if (window.console) console.error(e); ownErr('تعذّر الحفظ — يُرجى إعادة المحاولة'); });
  }

  /* ---------- الرغبات: طلبات التفضيل الشهرية ---------- */
  function isReviewer() { return state.role === 'head' || state.role === 'supervisor'; }
  function monthKeyOf(y, m) { return y + '-' + H.pad(m); }
  /* WISH_TYPES_LATIN: تسميات الشفتات بالإنجليزي مع حرف لاتيني للشارة */
  var WISH_TYPES = {
    day:   { label: 'Long', time: '09:00–21:00', short: '‎L' },
    night: { label: 'Night', time: '21:00–09:00', short: '‎N' },
    both:  { label: 'Long + Night', time: '09:00–21:00 و 21:00–09:00', short: '‎L+N' }
  };
  /* الوقت يُكتب كرقمين منفصلين حول «و» حتى لا يختلط اتجاه النص في الشفت المزدوجة */
  function wishTimeHTML(t) {
    if (t === 'both') {
      return '<span class="num">09:00–21:00</span> + <span class="num">21:00–09:00</span>';
    }
    return '<span class="num">' + wishTime(t) + '</span>';
  }
  function wishLabel(t) { return (WISH_TYPES[t] || {}).label || t; }
  function wishTime(t) { return (WISH_TYPES[t] || {}).time || ''; }
  function wishShort(t) { return (WISH_TYPES[t] || {}).short || ''; }

  function wishStatusLabel(s) {
    return { pending: 'بانتظار المراجعة', approved: 'مقبولة', rejected: 'مرفوضة', withdrawn: 'مسحوبة' }[s] || s;
  }
  function allWishes() {
    var out = (state.wishes || []).slice(), seen = {};
    out.forEach(function (w) { seen[w.id] = 1; });
    Object.keys(state.wishArch || {}).forEach(function (k) { if (!seen[k]) out.push(state.wishArch[k]); });
    return out;
  }
  var wishMonthLoaded = {};
  function loadWishMonth(mk) {
    if (!mk || wishMonthLoaded[mk]) return;
    wishMonthLoaded[mk] = true;
    db.collection('wishes').where('month', '==', mk).limit(500).get().then(function (snap) {
      snap.forEach(function (doc) { var v = doc.data(); v.id = doc.id; state.wishArch[v.id] = v; });
      renderWish();
    }).catch(function (e) { wishMonthLoaded[mk] = false; if (window.console) console.error(e); });
  }
  function wishById(id) {
    var all = allWishes();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function pendingWishes() {
    return state.wishes.filter(function (w) { return w.status === 'pending'; });
  }
  /* الجماعي يخصّ الشهر المعروض وحده: الزر يعرض عدد هذا الشهر فلا يقرّر غيره */
  function monthPendingWishes(nurseId) {
    var mk = monthKeyOf(monthInfo().y, monthInfo().m);
    return pendingWishes().filter(function (w) { return w.nurseId === nurseId && w.month === mk; });
  }
  function monthWishes() {
    var mk = monthKeyOf(monthInfo().y, monthInfo().m);
    var list = allWishes().filter(function (w) { return w.month === mk; });
    if (!isReviewer()) list = list.filter(function (w) { return w.nurseId === state.me; });
    return list.slice().sort(function (a, b) {
      return String(a.dateKey + a.type).localeCompare(String(b.dateKey + b.type));
    });
  }

  function renderWish() {
    var mi = monthInfo();
    if (isReviewer()) loadWishMonth(monthKeyOf(mi.y, mi.m));
    var list = monthWishes();
    /* عدّاد الشهر المعروض فقط، وهو نفسه الذي تستخدمه أزرار القبول والرفض الجماعي */
    var pending = list.filter(function (w) { return w.status === 'pending'; });

    var supSelf = isReviewer() && state.wishTab === 'mine';
    if (isReviewer() && !supSelf) {
      var byNurse = {};
      list.forEach(function (w) {
        if (w.status === 'withdrawn') return;
        if (!byNurse[w.nurseId]) byNurse[w.nurseId] = [];
        byNurse[w.nurseId].push(w);
      });
      var reviewIds = [], archiveIds = [];
      Object.keys(byNurse).forEach(function (nid) {
        var items = byNurse[nid];
        var hasPending = items.some(function (w) { return w.status === 'pending'; });
        (hasPending ? reviewIds : archiveIds).push(nid);
      });
      if (state.wishTab !== 'archive') state.wishTab = 'review';
      var isArchive = state.wishTab === 'archive';
      var ids = isArchive ? archiveIds : reviewIds;
      var isAssist = function (nid) { var nn = nurseById(nid); return !!(nn && (nn.role === 'assistant' || nn.role === 'asup')); };
      var nurseIds = ids.filter(function (nid) { return !isAssist(nid); });
      var assistIds = ids.filter(isAssist);
      var rows = nurseIds.map(function (nid) { return wishGroupCard(nid, byNurse[nid], isArchive); }).join('');
      if (assistIds.length) {
        rows += '<div class="sec-head" style="margin:16px 2px 4px"><span class="sec-title">رغبات المساعدين</span>' +
          '<span class="sec-note"><span class="num">' + assistIds.length + '</span> شخصاً</span></div>' +
          assistIds.map(function (nid) { return wishGroupCard(nid, byNurse[nid], isArchive); }).join('');
      }
      $('#view-wish').innerHTML =
        '<div class="card card-tight" style="margin-bottom:10px">' +
          '<div class="sec-head"><span class="sec-title">رغبات ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
          '<span class="sec-note"><span class="num">' + reviewIds.length + '</span> قيد المراجعة · <span class="num">' + archiveIds.length + '</span> شخصاً · <span class="num">' + reviewIds.concat(archiveIds).reduce(function (a, nid) { return a + byNurse[nid].length; }, 0) + '</span> رغبة</span></div>' +
          '<div class="seg" style="margin-top:9px">' +
            '<button type="button" class="seg-btn' + (isArchive ? '' : ' on') + '" data-action="wish-tab" data-type="review">قيد المراجعة' +
              (pending.length ? ' <span class="seg-badge num">' + pending.length + '</span>' : '') + '</button>' +
            '<button type="button" class="seg-btn' + (isArchive ? ' on' : '') + '" data-action="wish-tab" data-type="archive">الأرشيف</button>' +
            (state.role === 'supervisor' ? '<button type="button" class="seg-btn" data-action="wish-tab" data-type="mine">رغبتي</button>' : '') +
          '</div>' +
          '<p class="small muted" style="margin:8px 2px 0">' + (isArchive
            ? 'أرشيف ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + ': طلبات اكتملت مراجعتها — للقراءة فقط. تغيير الشهر من الشريط بالأعلى يعرض شهراً آخر.'
            : 'الطلبات التي ما زالت تحتاج مراجعة. البطاقة تنتقل إلى الأرشيف بعد قبول كل أيامها.') + '</p>' +
        '</div>' +
        '<div class="card">' +
          '<div class="sec-head"><span class="sec-title">' + (isArchive ? 'الأرشيف' : 'الطلبات') + '</span>' +
          '<span class="sec-note">' + (ids.length ? (isArchive ? 'مقروء فقط' : 'كل عضو في بطاقة واحدة') : 'لا شيء بعد') + '</span></div>' +
          (rows || '<div class="empty-state"><b>' + (isArchive ? 'لا شيء في الأرشيف لهذا الشهر' : 'لا توجد طلبات بانتظار المراجعة') + '</b>' +
            (isArchive ? 'الطلبات المكتملة تظهر هنا بعد قبول أيامها' : 'اختيار شهر آخر من الشريط بالأعلى') + '</div>') +
        '</div>';
      return;
    }

    var days = monthDays();
    var first = H.key(mi.y, mi.m, 1);
    var offset = (H.parseKey(first).getDay() + 1) % 7;
    var cells = '';
    for (var b = 0; b < offset; b++) cells += '<span class="day blank" aria-hidden="true"></span>';
    for (var d = 1; d <= days; d++) {
      var k = H.key(mi.y, mi.m, d);
      /* التقويم يعرض ما اتُّفق عليه فقط؛ ما هو قيد المراجعة يبقى في «قيد المراجعة» أسفل الصفحة */
      var dw = list.filter(function (x) { return x.dateKey === k && x.status === 'approved'; });
      var cls = 'day wishday' + (isToday(k) ? ' today' : '') + (dw.length ? ' worked' : '');
      var inner = '<span class="day-num num">' + d + '</span>';
      for (var q = 0; q < dw.length; q++) inner += pill(dw[q].type, wishShort(dw[q].type));
      cells += '<button type="button" class="' + cls + '" data-action="wish-day" data-key="' + k +
        '" aria-label="' + fmtLong(k) + '">' + inner + '</button>';
    }

    if (isReviewer()) list = list.filter(function (w) { return w.nurseId === state.me; });
    var myPending = list.filter(function (w) { return w.status === 'pending'; });
    var myHistory = list.filter(function (w) { return w.status !== 'pending'; });
    var showHistory = state.wishTab === 'nurse-history';
    var mineList = showHistory ? myHistory : myPending;
    var mineRows = mineList.map(function (w) {
      var acts = '';
      if (w.status === 'pending') {
        acts = '<div class="req-actions">' +
          '<button type="button" class="btn btn-ghost" data-action="wish-open" data-id="' + w.id + '">تعديل</button>' +
          '<button type="button" class="btn btn-ghost" data-action="wish-withdraw" data-id="' + w.id + '">سحب</button>' +
          '</div>';
      }
      return '<div class="req">' +
        '<div class="req-top"><span class="req-who">' + fmtLong(w.dateKey) + '</span>' +
        '<span class="badge ' + w.status + '">' + wishStatusLabel(w.status) + '</span></div>' +
        '<div class="summary">' +
          '<div class="row"><span>الشفت</span><b>' + wishLabel(w.type) + ' · ' + wishTimeHTML(w.type) + '</b></div>' +
          (w.note ? '<div class="row"><span>ملاحظتي</span><b style="font-weight:600">' + esc(w.note) + '</b></div>' : '') +
          (w.rejectReason ? '<div class="row"><span>سبب الرفض</span><b style="font-weight:600;color:#b91c1c">' + esc(w.rejectReason) + '</b></div>' : '') +
          (w.applied ? '<div class="row"><span>الجدول</span><b>أُضيفت إلى التوزيع</b></div>' : '') +
        '</div>' + acts + '</div>';
    }).join('');

    $('#view-wish').innerHTML =
      '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="sec-head"><span class="sec-title">رغباتي — ' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span>' +
        '<span class="sec-note">الضغط على أي يوم لإضافة رغبة</span></div>' +
        '<p class="small muted" style="margin:0 2px 10px">اختيار الأيام والشفتات المفضّلة قبل نشر التوزيع. ' +
          'الرغبة ليست تبديلاً: التبديل يكون بعد النشر على شفت مسجّلة لك.</p>' +
        '<div class="week-head">' + WEEK_HEAD.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
        '<div class="month-grid">' + cells + '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="sec-head"><span class="sec-title">طلباتي</span>' +
        '<span class="sec-note"><span class="num">' + myPending.length + '</span> قيد المراجعة · <span class="num">' + myHistory.length + '</span> في السجل</span></div>' +
        '<div class="seg" style="margin:8px 0 10px">' +
          '<button type="button" class="seg-btn' + (showHistory ? '' : ' on') + '" data-action="wish-tab" data-type="mine">قيد المراجعة' +
            (myPending.length ? ' <span class="seg-badge num">' + myPending.length + '</span>' : '') + '</button>' +
          '<button type="button" class="seg-btn' + (showHistory ? ' on' : '') + '" data-action="wish-tab" data-type="nurse-history">السجل</button>' +
        '</div>' +
        (mineRows || '<div class="empty-state"><b>' + (showHistory ? 'لا يوجد سجل لهذا الشهر' : 'لا طلبات قيد المراجعة') + '</b>' +
          (showHistory ? 'الطلبات المقبولة والمرفوضة تظهر هنا' : 'الضغط على يوم في التقويم أعلاه') + '</div>') +
      '</div>';
  }

  function wishGroupStatus(items) {
    var p = 0, a = 0, r = 0;
    items.forEach(function (w) {
      if (w.status === 'pending') p++;
      else if (w.status === 'approved') a++;
      else if (w.status === 'rejected') r++;
    });
    if (p === items.length) return { cls: 'pending', label: 'كلها بانتظار المراجعة' };
    if (a === items.length) return { cls: 'approved', label: 'مقبول' };
    if (r === items.length) return { cls: 'rejected', label: 'مرفوض' };
    return { cls: 'partial', label: 'مقبول جزئياً' };
  }

  function wishGroupCard(nurseId, items, readonly) {
    var n = nurseById(nurseId);
    var st = wishGroupStatus(items);
    var pend = items.filter(function (w) { return w.status === 'pending'; }).length;
    var open = !!state.wishOpen[nurseId];
    var toggle = readonly
      ? '<button type="button" class="btn btn-ghost" style="min-height:30px;padding:0 10px;font-size:11.5px" data-action="wish-toggle" data-nurse="' + esc(nurseId) + '">' + (open ? 'إخفاء الأيام' : 'عرض الأيام') + '</button>'
      : '';
    var rows = items.slice().sort(function (a, b) {
      return a.dateKey < b.dateKey ? -1 : (a.dateKey > b.dateKey ? 1 : 0);
    }).map(function (w) {
      var acts = (w.status === 'pending' && !readonly)
        ? '<div class="wd-acts">' +
          '<button type="button" class="btn btn-ghost" data-action="wish-edit" data-id="' + w.id + '">تعديل</button>' +
          '<button type="button" class="btn btn-ghost" data-action="wish-reject" data-id="' + w.id + '">رفض</button>' +
          '</div>'
        : ((w.status === 'approved' && !w.applied && isReviewer())
          ? '<div class="wd-acts"><button type="button" class="btn btn-ghost" data-action="wish-apply" data-id="' + w.id + '">إضافتها إلى الجدول</button></div>'
          : '');
      return '<div class="wd-row">' +
        '<div class="wd-main">' +
          '<span class="wd-date">' + fmtLong(w.dateKey) + '</span>' +
          '<span class="wd-shift">' + wishLabel(w.type) + ' · ' + wishTimeHTML(w.type) + '</span>' +
          (w.note ? '<span class="wd-note">' + esc(w.note) + '</span>' : '') +
          (w.rejectReason ? '<span class="wd-note" style="color:#b91c1c">سبب الرفض: ' + esc(w.rejectReason) + '</span>' : '') +
          (w.applied ? '<span class="wd-note">أُضيفت إلى التوزيع</span>' : '') +
        '</div>' +
        '<span class="badge ' + w.status + '">' + wishStatusLabel(w.status) + '</span>' + acts +
        '</div>';
    }).join('');
    return '<div class="wg-card">' +
      '<div class="wg-head">' + avatarHTML(nurseId, 'id-av') +
        '<span class="wg-tx"><span class="wg-name">' + esc(n.name) + '</span>' +
        '<span class="wg-sub"><span class="num">' + esc(n.code || nurseId) + '</span> · <span class="num">' + items.length + '</span> يوم</span>' +
        (isSupCode(nurseId) ? '<span class="sup-badge">إشراف</span>' : '') + '</span>' +
        '<span class="badge ' + st.cls + '">' + st.label + '</span>' +
      '</div>' +
      '<div class="wg-days"' + ((readonly && !open) ? ' hidden' : '') + '>' + rows + '</div>' +
      (readonly ? '<div class="wg-actions">' + toggle + '</div>' :
        (pend ? '<div class="wg-actions">' +
          '<button type="button" class="btn btn-primary" data-action="wish-approve-all" data-nurse="' + esc(nurseId) + '">قبول الكل (' + pend + ')</button>' +
          '<button type="button" class="btn btn-ghost" data-action="wish-reject-all" data-nurse="' + esc(nurseId) + '">رفض الكل</button>' +
        '</div>' : '')) +
      '</div>';
  }

  function approveAllWishes(nurseId) {
    var items = monthPendingWishes(nurseId);
    if (!items.length) { toast('لا أيام بانتظار المراجعة'); return; }
    /* المساعدون لهم توزيعهم (dists.assist) لا جداول التمريض: كان «قبول الكل» يعلّم
       رغباتهم مقبولة ومنفَّذة ولا يكتبها في أي مكان، فتختفي من المراجعة ولا تظهر في روستر المساعدين. */
    var who = nurseById(nurseId);
    var isAssist = !!(who && (who.role === 'assistant' || who.role === 'asup'));
    /* كل تاريخ مرة واحدة: نقرأ اليوم ثم نكتبه مع بقية الموافقات في دفعة واحدة */
    var byDate = {};
    items.forEach(function (w) { (byDate[w.dateKey] = byDate[w.dateKey] || []).push(w); });
    var dates = Object.keys(byDate);
    var dayState = {}, assistState = {};
    Promise.all(dates.map(function (k) {
      var ref = isAssist ? db.collection('dists').doc(k) : dayRef(k);
      return ref.get().then(function (snap) {
        var v = snap.exists ? snap.data() : {};
        if (isAssist) {
          var as = v.assist || {};
          assistState[k] = { day: (as.day || []).slice(), night: (as.night || []).slice() };
        } else {
          dayState[k] = { day: (v.day || []).slice(), night: (v.night || []).slice(), status: v.status || 'published' };
        }
      }).catch(function () {
        if (isAssist) assistState[k] = { day: [], night: [] };
        else dayState[k] = { day: [], night: [], status: 'published' };
      });
    })).then(function () {
      var batch = db.batch();
      items.forEach(function (w) {
        if (isAssist) {
          var as = assistState[w.dateKey];
          var ts = w.type === 'both' ? ['day', 'night'] : [w.type];
          ts.forEach(function (t) { if (as && as[t].indexOf(w.nurseId) === -1) as[t].push(w.nurseId); });
        } else {
          var st = dayState[w.dateKey];
          if (st) wishApplyCore(w, st);
        }
        batch.update(db.collection('wishes').doc(w.id), {
          status: 'approved', applied: true, appliedAt: nowTs(),
          reviewedBy: state.uid, reviewedAt: nowTs()
        });
      });
      dates.forEach(function (k) {
        if (isAssist) {
          batch.set(db.collection('dists').doc(k), { assist: assistState[k] }, { merge: true });
          return;
        }
        var st = dayState[k];
        if (!st) return;
        batch.set(dayRef(k), {
          day: st.day, night: st.night, status: st.status,
          updatedAt: nowTs(), updatedBy: state.uid
        }, { merge: true });
      });
      return batch.commit();
    }).then(function () {
      logChange('wish', 'قبول ' + items.length + ' رغبة وإضافتها للتوزيع — ' + nurseId, {});
      if (items[0].uid) {
        notifyUser(items[0].uid, 'wish_answer', 'تم قبول ' + items.length + ' يوم وأُضيفت إلى ' + (isAssist ? 'توزيع المساعدين' : 'التوزيع'), '');
      }
      toast('قُبلت ' + items.length + ' يوم وأُضيفت إلى ' + (isAssist ? 'توزيع المساعدين' : 'التوزيع'));
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر القبول'); });
  }

  function openRejectAllSheet(nurseId) {
    var items = monthPendingWishes(nurseId);
    var n = nurseById(nurseId);
    openSheet(sheetHead('رفض كل أيام ' + esc(n.name), items.length + ' يوم بانتظار المراجعة') +
      '<label class="gate-lbl">سبب الرفض</label>' +
      '<input class="gate-in" id="rejReason" type="text" maxlength="200" placeholder="سبب قصير يظهر لعضو الطاقم">' +
      '<div class="gate-err" id="wishErr" hidden></div>' +
      '<button type="button" class="btn btn-danger btn-block" style="margin-top:10px" data-action="wish-reject-all-save" data-nurse="' + esc(nurseId) + '">رفض الكل</button>');
  }

  function rejectAllWishes(nurseId) {
    var el = $('#rejReason');
    var reason = el ? el.value.trim().slice(0, 200) : '';
    if (!reason) { wishErr('يُرجى كتابة سبب قصير'); return; }
    var items = monthPendingWishes(nurseId);
    var batch = db.batch();
    items.forEach(function (w) {
      batch.update(db.collection('wishes').doc(w.id), {
        status: 'rejected', rejectReason: reason, reviewedBy: state.uid, reviewedAt: nowTs()
      });
    });
    items.forEach(function (w) {
      if (w.uid) notifyUser(w.uid, 'wish_answer', 'تم رفض ' + items.length + ' أيام من رغباتك', w.dateKey);
    });
    batch.commit().then(function () { closeSheet(); toast('تم رفض ' + items.length + ' يوم'); })
      .catch(function (e) { if (window.console) console.error(e); wishErr('تعذّر الرفض'); });
  }

  function wishRowReviewer(w) {
    var n = nurseById(w.nurseId);
    var acts = '';
    if (w.status === 'pending') {
      acts = '<div class="req-actions">' +
        '<button type="button" class="btn btn-ghost" data-action="wish-reject" data-id="' + w.id + '">رفض</button>' +
        '<button type="button" class="btn btn-ghost" data-action="wish-edit" data-id="' + w.id + '">تعديل</button>' +
        '<button type="button" class="btn btn-primary" data-action="wish-approve" data-id="' + w.id + '">قبول</button>' +
        '</div>';
    } else if (w.status === 'approved' && !w.applied) {
      acts = '<div class="req-actions">' +
        '<button type="button" class="btn btn-ghost btn-block" data-action="wish-apply" data-id="' + w.id + '">إضافتها إلى الجدول</button>' +
        '</div>';
    }
    return '<div class="req">' +
      '<div class="req-top"><span class="req-who">' + esc(n.name.split(' ').slice(0, 2).join(' ')) +
        ' <span class="small muted num">' + esc(n.code || '') + '</span></span>' +
      '<span class="badge ' + w.status + '">' + wishStatusLabel(w.status) + '</span></div>' +
      '<div class="summary">' +
        '<div class="row"><span>التاريخ</span><b>' + fmtLong(w.dateKey) + '</b></div>' +
        '<div class="row"><span>الشفت</span><b>' + wishLabel(w.type) + ' · ' + wishTimeHTML(w.type) + '</b></div>' +
        (w.note ? '<div class="row"><span>ملاحظة</span><b style="font-weight:600">' + esc(w.note) + '</b></div>' : '') +
        (w.rejectReason ? '<div class="row"><span>سبب الرفض</span><b style="font-weight:600;color:#b91c1c">' + esc(w.rejectReason) + '</b></div>' : '') +
      '</div>' + acts + '</div>';
  }

  function wishErr(msg) {
    var el = $('#wishErr');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  /* رغبة مقبولة لا تُعدَّل من هنا: القبول كتبها في التوزيع، وتغييرها هنا يفصل الطلب عن الجدول.
     التعديل بعد القبول يكون بتبديل أو بطلب إلغاء. */
  function openWishInfo(w) {
    openSheet(sheetHead('رغبتك في هذا اليوم', fmtLong(w.dateKey)) +
      '<div class="summary">' +
        '<div class="row"><span>الشفت</span><b>' + wishLabel(w.type) + ' · ' + wishTimeHTML(w.type) + '</b></div>' +
        '<div class="row"><span>الحالة</span><b>مقبولة ومسجّلة</b></div>' +
        (w.note ? '<div class="row"><span>ملاحظتي</span><b style="font-weight:600">' + esc(w.note) + '</b></div>' : '') +
      '</div>' +
      '<p class="small muted" style="margin:10px 2px">هذه الرغبة مقبولة ومسجّلة في التوزيع، فلا تُعدَّل من هنا. إن تعذّر الحضور فيُطلب إلغاء الشفت من التوزيعة.</p>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:8px" data-action="close-sheet">تم</button>');
  }

  function openWishSheet(dateKey, id) {
    var w = id ? wishById(id) : null;
    if (w && w.status === 'approved') { openWishInfo(w); return; }
    var dk = w ? w.dateKey : (dateKey || todayKey());
    var tp = w ? w.type : 'day';
    state.wishDraft = { id: id || null, dateKey: dk, type: tp };
    openSheet(sheetHead(w ? 'تعديل الرغبة' : 'رغبة جديدة', 'اختيار التاريخ والشفت') +
      '<label class="gate-lbl" for="wishDate">التاريخ</label>' +
      '<input class="gate-in num" id="wishDate" type="date" value="' + dk + '">' +
      '<label class="gate-lbl">الشفت</label>' +
      '<div class="wish-pick">' +
        '<button type="button" class="wish-opt' + (tp === 'day' ? ' on' : '') + '" data-action="wish-type" data-type="day">Long <span class="num">09:00–21:00</span></button>' +
        '<button type="button" class="wish-opt' + (tp === 'night' ? ' on' : '') + '" data-action="wish-type" data-type="night">Night <span class="num">21:00–09:00</span></button>' +
        '<button type="button" class="wish-opt' + (tp === 'both' ? ' on' : '') + '" data-action="wish-type" data-type="both">Long مع Night ' + wishTimeHTML('both') + '</button>' +
      '</div>' +
      '<label class="gate-lbl" for="wishNote">ملاحظة (اختياري)</label>' +
      '<textarea class="note" id="wishNote" placeholder="مثال: عندي ظرف عائلي…">' + esc(w ? (w.note || '') : '') + '</textarea>' +
      '<div class="gate-err" id="wishErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:10px" data-action="wish-save">' +
        (w ? 'حفظ التعديل' : 'إرسال الطلب') + '</button>' +
      (w && w.status === 'pending'
        ? '<button type="button" class="btn btn-danger btn-block" style="margin-top:8px" data-action="wish-withdraw" data-id="' + w.id + '">سحب الطلب</button>'
        : ''));
  }

  function pickWishType(t) {
    if (!state.wishDraft) return;
    var di = $('#wishDate');
    if (di && di.value) state.wishDraft.dateKey = di.value;
    state.wishDraft.type = t;
    $$('.wish-opt').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-type') === t);
    });
  }

  function saveWish() {
    var d = state.wishDraft;
    if (!d) return;
    if (!WISH_TYPES[d.type]) d.type = 'day';
    var di = $('#wishDate');
    var dk = (di && di.value) ? di.value : d.dateKey;
    if (!dk || !/^\d{4}-\d{2}-\d{2}$/.test(dk)) { wishErr('يُرجى اختيار تاريخ صحيح'); return; }
    if (isLocked(dk)) { wishErr('هذا اليوم منتهٍ — لا يمكن إضافة رغبة فيه'); return; }
    var noteEl = $('#wishNote');
    var note = noteEl ? noteEl.value.trim().slice(0, 240) : '';
    var mk = dk.slice(0, 7);
    var btn = $('[data-action="wish-save"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    wishErr('');

    var done = function () { closeSheet(); toast(d.id ? 'تم حفظ التعديل' : 'تم إرسال الرغبة'); };
    var failed = function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = d.id ? 'حفظ التعديل' : 'إرسال الطلب'; }
      wishErr('تعذّر الحفظ — يُرجى إعادة المحاولة');
    };

    if (d.id) {
      db.collection('wishes').doc(d.id).update({
        dateKey: dk, month: mk, type: d.type, note: note, updatedAt: nowTs()
      }).then(done).catch(failed);
    } else {
      /* حماية ثانية: لو وُجدت رغبة قائمة لنفس اليوم (نقرة مزدوجة أو نافذة قديمة) نحدّثها ولا نضيف */
      var twin = null;
      for (var ti = 0; ti < (state.wishes || []).length; ti++) {
        var tw = state.wishes[ti];
        if (tw.nurseId === state.me && tw.dateKey === dk &&
            tw.status !== 'withdrawn' && tw.status !== 'rejected') { twin = tw; break; }
      }
      if (twin) {
        db.collection('wishes').doc(twin.id).update({ type: d.type, note: note, updatedAt: nowTs() })
          .then(function () { closeSheet(); toast('تم حفظ التعديل'); })
          .catch(failed);
        return;
      }
      /* معرّف ثابت من عضو الطاقم واليوم: رغبة واحدة لكل يوم مهما تكرّرت الضغطة،
         والكتابة الثانية تستبدل الأولى بدل أن تصنع ثانية. «Long مع Night» هو طريق طلب الشفتين. */
      var wishDoc = db.collection('wishes').doc(state.uid + '_' + dk);
      wishDoc.set({
        uid: state.uid,
        nurseId: state.me,
        name: nurseById(state.me).name,
        month: mk,
        dateKey: dk,
        type: d.type,
        note: note,
        status: 'pending',
        applied: false,
        createdAt: nowTs()
      }).then(function () {
        state.wishes.push({ id: wishDoc.id, uid: state.uid, nurseId: state.me, name: nurseById(state.me).name,
          month: mk, dateKey: dk, type: d.type, note: note, status: 'pending', applied: false });
        notifyReviewers('wish', nurseById(state.me).name.split(' ')[0] + ' أرسلت رغبة · ' + fmtShort(dk), dk);
        done();
      }).catch(failed);
    }
  }

  function withdrawWish(id) {
    var w = wishById(id);
    if (!w) return;
    db.collection('wishes').doc(id).update({ status: 'withdrawn', updatedAt: nowTs() })
      .then(function () { closeSheet(); toast('تم سحب الطلب'); })
      .catch(function (e) { if (window.console) console.error(e); toast('تعذّر سحب الطلب'); });
  }

  /* القبول = الموافقة + الإضافة إلى الجدول في نفس الضغطة.
     الرغبة وحدها لا تلمس التوزيع أبداً؛ لا تُكتب أي شفت إلا هنا. */
  function wishApplyCore(w, st) {
    var _n = nurseById(w.nurseId);
    if (_n && (_n.role === 'assistant' || _n.role === 'asup')) return [];
    var types = w.type === 'both' ? ['day', 'night'] : [w.type];
    var added = [];
    types.forEach(function (t) {
      var arr = t === 'day' ? st.day : st.night;
      if (arr.indexOf(w.nurseId) !== -1) return;
      var cap = shiftCap(t);
      if (cap > 0 && arr.length >= cap) return;   /* الشفت مكتمل — لا إضافة */
      arr.push(w.nurseId); added.push(t);
    });
    return added;
  }

  function approveAssistWish(w) {
    var id = w.id;
    var types = w.type === 'both' ? ['day', 'night'] : [w.type];
    var ref = db.collection('dists').doc(w.dateKey);
    return ref.get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var as = v.assist || {};
      var next = { day: (as.day || []).slice(), night: (as.night || []).slice() };
      var added = [], fulls = [];
      types.forEach(function (t) {
        if (next[t].indexOf(w.nurseId) !== -1) return;
        var cap = assistCapOf(t);
        if (cap > 0 && next[t].length >= cap) { fulls.push({ t: t, n: next[t].length, cap: cap }); return; }
        next[t].push(w.nurseId); added.push(t);
      });
      if (!added.length && fulls.length === types.length) return { refused: fulls[0] };
      var batch = db.batch();
      batch.update(db.collection('wishes').doc(id), {
        status: 'approved', applied: true, appliedAt: nowTs(),
        reviewedBy: state.uid, reviewedAt: nowTs()
      });
      if (added.length) batch.set(ref, { assist: next }, { merge: true });
      return batch.commit().then(function () { return { added: added, fulls: fulls }; });
    }).then(function (r) {
      if (!r) return;
      if (r.refused) { shiftFullNotice(w.dateKey, r.refused.t, r.refused.n, r.refused.cap, true); return; }
      var added = r.added || [];
      logChange('wish', 'قبول رغبة مساعد ' + w.dateKey + ' — ' + w.nurseId, { wish: id });
      if (w.uid) notifyUser(w.uid, 'wish_answer', 'تم قبول رغبتك وأُضيفت إلى توزيع المساعدين ' + fmtShort(w.dateKey), w.dateKey);
      closeSheet();
      toast(added && added.length ? 'قُبلت وأُضيفت إلى توزيع المساعدين' : 'قُبلت — كانت مسجّلة بالفعل');
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر قبول الطلب'); });
  }

  function approveWish(id) {
    var w = wishById(id);
    if (!w) return;
    if (!guardLocked(w.dateKey)) return;
    var _n0 = nurseById(w.nurseId);
    if (_n0 && (_n0.role === 'assistant' || _n0.role === 'asup')) return approveAssistWish(w);
    var ref = dayRef(w.dateKey);
    ref.get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var st = { day: (v.day || []).slice(), night: (v.night || []).slice(), status: v.status || 'published' };
      var wtypes = w.type === 'both' ? ['day', 'night'] : [w.type];
      var fulls = wtypes.filter(function (t) {
        var arr = (t === 'day') ? st.day : st.night, cap = shiftCap(t);
        return cap > 0 && arr.length >= cap && arr.indexOf(w.nurseId) === -1;
      });
      if (fulls.length === wtypes.length) return { refused: fulls[0], cnt: (fulls[0] === 'day' ? st.day : st.night).length, cap: shiftCap(fulls[0]) };
      var added = wishApplyCore(w, st);
      var batch = db.batch();
      batch.update(db.collection('wishes').doc(id), {
        status: 'approved', applied: true, appliedAt: nowTs(),
        reviewedBy: state.uid, reviewedAt: nowTs()
      });
      if (added.length) {
        batch.set(ref, {
          day: st.day, night: st.night, status: st.status,
          updatedAt: nowTs(), updatedBy: state.uid
        }, { merge: true });
      }
      return batch.commit().then(function () { return { added: added, fulls: fulls }; });
    }).then(function (r) {
      if (!r) return;
      if (r.refused) { shiftFullNotice(w.dateKey, r.refused, r.cnt, r.cap); return; }
      var added = r.added || [];
      logChange('wish', 'قبول رغبة وإضافتها ' + w.dateKey + ' — ' + w.nurseId, { wish: id });
      if (w.uid) notifyUser(w.uid, 'wish_answer', 'تم قبول رغبتك وأُضيفت إلى توزيع ' + fmtShort(w.dateKey), w.dateKey);
      closeSheet();
      var extra = (r.fulls && r.fulls.length) ? ' · ' + SH[r.fulls[0]].label + ' مكتمل' : '';
      toast((added.length === 2 ? 'قُبلت وأُضيفت إلى الشفتين'
        : (added.length === 1 ? 'قُبلت وأُضيفت إلى التوزيع' : 'قُبلت — كانت مسجّلة بالفعل')) + extra);
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر قبول الطلب'); });
  }

  function openApplySheet(id) {
    var w = wishById(id);
    if (!w) return;
    var day = dayOf(w.dateKey);
    var types = w.type === 'both' ? ['day', 'night'] : [w.type];
    var rows = '';
    var allAlready = true, anyOpen = false;
    types.forEach(function (t) {
      var list = day[t] || [];
      var already = list.indexOf(w.nurseId) !== -1;
      var capT = shiftCap(t);
      var fullT = capT > 0 && list.length >= capT && !already;
      if (!already) allAlready = false;
      if (!already && !fullT) anyOpen = true;
      rows += '<div class="row"><span>' + SH[t].label + '</span><b class="num">' + list.length + ' / ' + D.REQUIREMENT[t] + '</b></div>' +
        '<div class="row"><span>' + SH[t].label + ' — الحالة</span><b>' + (already ? 'مسجّلة بالفعل' : (fullT ? 'الشفت مكتمل — مش هتتضاف' : 'ستُضاف')) + '</b></div>';
    });
    openSheet(sheetHead('إضافة إلى الجدول', fmtLong(w.dateKey) + ' · ' + wishLabel(w.type)) +
      '<div class="summary">' +
        '<div class="row"><span>عضو الطاقم</span><b>' + esc(nurseById(w.nurseId).name) + '</b></div>' +
        '<div class="row"><span>الشفت المطلوب</span><b>' + wishLabel(w.type) + '</b></div>' +
        rows +
        '<div class="row"><span>الحالة</span><b>' + (allAlready ? 'مسجّلة بالفعل في هذه الشفتات' : 'ستُضاف إلى الشفتات الناقصة') + '</b></div>' +
      '</div>' +
      ((allAlready || !anyOpen)
        ? '<div class="small muted" style="margin:10px 2px">' + (allAlready ? 'لن يتغيّر شيء في الجدول.' : 'الشفت مكتمل — مش هينفع نضيفها. زوّد يوم تاني.') + '</div>' +
          '<button type="button" class="btn btn-primary btn-block" style="margin-top:8px" data-action="close-sheet">تم</button>'
        : '<button type="button" class="btn btn-primary btn-block" style="margin-top:12px" data-action="wish-apply" data-id="' + id + '">إضافتها إلى الجدول</button>' +
          '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="close-sheet">لاحقاً</button>'));
  }

  function applyWish(id) {
    var w = wishById(id);
    if (!w) return;
    if (!guardLocked(w.dateKey)) return;
    var _a = nurseById(w.nurseId);
    if (_a && (_a.role === 'assistant' || _a.role === 'asup')) return applyAssistWish(w);
    var ref = dayRef(w.dateKey);
    var btn = $('[data-action="wish-apply"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الإضافة…'; }
    ref.get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var dArr = (v.day || []).slice();
      var nArr = (v.night || []).slice();
      var types = w.type === 'both' ? ['day', 'night'] : [w.type];
      var added = [], fulls = [];
      types.forEach(function (t) {
        var arr = t === 'day' ? dArr : nArr, cap = shiftCap(t);
        if (arr.indexOf(w.nurseId) !== -1) return;
        if (cap > 0 && arr.length >= cap) { fulls.push({ t: t, n: arr.length, cap: cap }); return; }
        arr.push(w.nurseId); added.push(t);
      });
      if (!added.length) return { already: !fulls.length, added: [], refused: fulls[0] || null };
      return ref.set({
        day: dArr, night: nArr,
        status: v.status || 'published',
        updatedAt: nowTs(), updatedBy: state.uid
      }, { merge: true }).then(function () { return { already: false, added: added, refused: fulls[0] || null }; });
    }).then(function (r) {
      return db.collection('wishes').doc(id).update({ applied: true, appliedAt: nowTs() }).then(function () { return r; });
    }).then(function (r) {
      closeSheet();
      if (r && r.refused) { shiftFullNotice(w.dateKey, r.refused.t, r.refused.n, r.refused.cap); return; }
      toast(r.already ? 'كانت مسجّلة بالفعل'
        : (r.added && r.added.length === 2 ? 'أُضيفت إلى الشفتين في ' + fmtShort(w.dateKey)
          : 'أُضيفت إلى توزيع ' + fmtShort(w.dateKey)));
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = 'إضافتها إلى الجدول'; }
      toast('تعذّرت الإضافة — يُرجى التحقق من الاتصال');
    });
  }

  /* إضافة رغبة مساعد إلى توزيع المساعدين دون تغيير حالتها */
  function applyAssistWish(w) {
    var types = w.type === 'both' ? ['day', 'night'] : [w.type];
    var ref = db.collection('dists').doc(w.dateKey);
    return ref.get().then(function (snap) {
      var v = snap.exists ? snap.data() : {};
      var as = v.assist || {};
      var next = { day: (as.day || []).slice(), night: (as.night || []).slice() };
      var added = [], fulls = [];
      types.forEach(function (t) {
        if (next[t].indexOf(w.nurseId) !== -1) return;
        var cap = assistCapOf(t);
        if (cap > 0 && next[t].length >= cap) { fulls.push({ t: t, n: next[t].length, cap: cap }); return; }
        next[t].push(w.nurseId); added.push(t);
      });
      if (!added.length) return { already: !fulls.length, refused: fulls[0] || null };
      var batch = db.batch();
      batch.set(ref, { assist: next }, { merge: true });
      batch.update(db.collection('wishes').doc(w.id), { applied: true, appliedAt: nowTs() });
      return batch.commit().then(function () { return { already: false, added: added, refused: fulls[0] || null }; });
    }).then(function (r) {
      closeSheet();
      if (r && r.refused) { shiftFullNotice(w.dateKey, r.refused.t, r.refused.n, r.refused.cap, true); return; }
      toast(r.already ? 'كانت مسجّلة بالفعل في توزيع المساعدين' : 'أُضيفت إلى توزيع المساعدين ' + fmtShort(w.dateKey));
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّرت الإضافة — يُرجى التحقق من الاتصال');
    });
  }

  function openRejectSheet(id) {
    var w = wishById(id);
    if (!w) return;
    openSheet(sheetHead('رفض الرغبة', fmtLong(w.dateKey) + ' · ' + wishLabel(w.type)) +
      '<label class="gate-lbl" for="rejReason">سبب الرفض (يراه عضو الطاقم)</label>' +
      '<textarea class="note" id="rejReason" placeholder="مثال: العدد مكتمل في هذه الشفت"></textarea>' +
      '<div class="gate-err" id="wishErr" hidden></div>' +
      '<button type="button" class="btn btn-danger btn-block" style="margin-top:10px" data-action="wish-reject-save" data-id="' + id + '">رفض الطلب</button>');
  }

  function rejectWish(id) {
    logChange('wish', 'رفض طلب رغبة ' + id, { wish: id });
    var el = $('#rejReason');
    var reason = el ? el.value.trim().slice(0, 200) : '';
    if (!reason) { wishErr('يُرجى كتابة سبب قصير'); return; }
    db.collection('wishes').doc(id).update({
      status: 'rejected', rejectReason: reason, reviewedBy: state.uid, reviewedAt: nowTs()
    }).then(function () {
      var w = wishById(id);
      if (w && w.uid) notifyUser(w.uid, 'wish_answer', 'تم رفض رغبتك · ' + fmtShort(w.dateKey), w.dateKey);
      closeSheet(); toast('تم رفض الطلب');
    })
      .catch(function (e) { if (window.console) console.error(e); wishErr('تعذّر رفض الطلب'); });
  }

  function notifyNewWish() {
    try {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      if (!document.hidden) return;
      new Notification('طلب رغبة جديد', { body: 'لديك طلب رغبة بانتظار المراجعة.', dir: 'rtl', lang: 'ar' });
    } catch (e) { }
  }
  /* ---------- الإجراءات ---------- */
  function nowTs() { return firebase.firestore.FieldValue.serverTimestamp(); }
  function dayRef(k) { return db.collection(DAYS).doc(k); }

  /* حدود نافذة الأيام: شهران للخلف وشهران للأمام فقط.
     بقية الشهور تُقرأ عند فتحها (ensureMonthLoaded)، ففتح التطبيق لا يقرأ سنة كاملة. */
  function dayWindow() {
    var t = new Date();
    var a = new Date(t.getFullYear(), t.getMonth() - 2, 1);
    var b = new Date(t.getFullYear(), t.getMonth() + 3, 0);
    return {
      from: H.key(a.getFullYear(), a.getMonth() + 1, a.getDate()),
      to: H.key(b.getFullYear(), b.getMonth() + 1, b.getDate())
    };
  }

  /* ختم يبيّن أن ما على الشاشة محفوظ على الجهاز وليس حياً.
     لا يقتصر على انقطاع الشبكة: حصة Firestore المنتهية تُبقي البيانات من الكاش
     والساعة متصلة، وكان الختم لا يظهر معها أبداً. */
  function lastLiveAt() {
    if (state.daysCachedAt) return state.daysCachedAt;
    try { var v = parseInt(localStorage.getItem('wd_last_live') || '0', 10); if (v) return v; } catch (e) { }
    return Date.now();
  }
  function stampVisible() {
    /* v233: الشريط أُوقف نهائياً بطلب المستخدم — لا يُرسم أي شيء على الشاشة.
       الاسترجاع الصامت يبقى كما هو في subFailed/recoverSubs، لكن الشاشة تبقى نظيفة:
       لا كارت داكن ولا شريط ولا ساعة «آخر تحديث». */
    return false;
  }
  /* إعادة المحاولة من نفسها: كل ٢٥ ثانية وهي ظاهرة، وعند رجوع التطبيق للمقدمة.
     الزر اليدوي باقٍ كما هو. لا نعيد المحاولة عندما تكون الجلسة منتهية — هناك تسجيل دخول مطلوب. */
  function stampRetryNow() {
    if (document.visibilityState && document.visibilityState !== 'visible') return;
    if (!stampVisible()) { try { stopStampRetry(); } catch (e) { } return; }
    if (state.authDead) return;
    try { probeNet(); } catch (e) { }
    try { recoverSubs(0); } catch (e) { }
  }
  /* ٢٥ ثانية لأول محاولتين، ثم ٩٠، ثم ١٨٠ — مع تشتيت عشوائي بضع ثوانٍ
     حتى لا تضرب كل الأجهزة في اللحظة نفسها عند عودة الشبكة أو تجدد الحصة. */
  function stampRetryDelay() {
    var n = state.retryCount || 0;
    var base = n < 2 ? 25000 : (n < 4 ? 90000 : 180000);
    var jit = Math.floor(Math.random() * 8000) - 4000;
    return Math.max(8000, base + jit);
  }
  function startStampRetry() {
    if (state.retryTimer) return;
    state.retryTimer = setTimeout(function () {
      state.retryTimer = null;
      try { stampRetryNow(); } catch (e) { }
      if (stampVisible()) {
        state.retryCount = (state.retryCount || 0) + 1;
        try { startStampRetry(); } catch (e) { }
      } else { state.retryCount = 0; }
    }, stampRetryDelay());
  }
  function stopStampRetry() {
    if (state.retryTimer) { clearTimeout(state.retryTimer); state.retryTimer = null; }
    state.retryCount = 0;
  }
  function paintCacheStamp() {
    var el = document.getElementById('cacheStamp');
    if (!stampVisible()) {
      if (el) el.remove();
      document.body.classList.remove('wd-stamp');
      try { stopStampRetry(); } catch (e) { }
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = 'cacheStamp';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
    }
    /* الشريط يعيش داخل المحتوى كأول عنصر — لا يغطي شريط النشر ولا شريط التبويبات */
    var host = document.getElementById('main');
    if (host) {
      if (el.parentElement !== host || host.firstElementChild !== el) host.insertBefore(el, host.firstChild);
    } else if (el.parentElement !== document.body) {
      document.body.appendChild(el);
    }

    var when = '';
    try {
      var d = new Date(lastLiveAt());
      var n = new Date();
      var months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
      var hh = clock12Date(d);
      var same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
      when = same ? ('النهاردة ' + hh) : (d.getDate() + ' ' + months[d.getMonth()] + ' — ' + hh);
    } catch (e) { when = ''; }
    el.style.pointerEvents = 'auto';
    /* رسالة واحدة صادقة في كل الحالات: لا ندّعي شيئاً عن اتصال الجهاز نفسه،
       لأن فحص جوجل قد يفشل والنت شغال، ولأن النتيجة تُحفظ من لحظة سابقة. */
    var ttl = 'مش قادرين نوصل لسيرفر التطبيق دلوقتي — اللي على الشاشة آخر نسخة محفوظة على الجهاز';
    var sub = 'أي تعديل دلوقتي مش هيوصل. جرّب تاني بعد شوية.';
    if (state.authDead) { ttl = 'محتاج تسجّل الدخول تاني — دي آخر نسخة محفوظة على الجهاز'; sub = 'الجلسة انتهت ومش قادرين نجدّدها.'; }
    var open = el.getAttribute('data-open') === '1';
    el.innerHTML =
      '<div class="stamp-row">' +
        '<span class="stamp-dot" aria-hidden="true"></span>' +
        '<b class="stamp-ttl">' + ttl + '</b>' +
        '<button type="button" class="stamp-retry">' + (state.authDead ? 'تسجيل الدخول' : 'إعادة المحاولة') + '</button>' +
      '</div>' +
      '<div class="stamp-meta">' +
        '<span>آخر تحديث: ' + when + '</span>' +
        '<button type="button" class="stamp-more" aria-expanded="' + (open ? 'true' : 'false') + '">' +
          (open ? 'إخفاء' : 'تفاصيل') + '</button>' +
      '</div>' +
      '<div class="stamp-sub"' + (open ? '' : ' hidden') + '>' + sub + '</div>';
    var rb = el.querySelector('.stamp-retry');
    if (rb) {
      rb.addEventListener('click', function (ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        if (state.authDead) { try { showGate(); } catch (e) { } }
        else { try { recoverSubs(0); } catch (e) { } }
      });
    }
    var mb = el.querySelector('.stamp-more');
    if (mb) {
      mb.addEventListener('click', function (ev) {
        if (ev) { ev.preventDefault(); ev.stopPropagation(); }
        el.setAttribute('data-open', el.getAttribute('data-open') === '1' ? '0' : '1');
        try { paintCacheStamp(); } catch (e) { }
      });
    }
    document.body.classList.add('wd-stamp');
    try { document.documentElement.style.setProperty('--stamp-h', el.offsetHeight + 'px'); } catch (e) { }
    try { startStampRetry(); } catch (e) { }
  }

  /* تعذّرت التحديثات (429 / حصة / شبكة): ارفع الختم فوراً بدل الاكتفاء بالطباعة في الكونسول.
     الختم معناه أن التوزيعة المعروضة قديمة، فخطأ في قائمة الطاقم وحدها — والأيام حيّة —
     لا يرفعه، وإلا بقي مرفوعاً بعد خطأ عابر ولا يزول إلا بتغيّر في الأيام. */
  function subFailed(e, which) {
    if (window.console) console.error(e);
    if (which === 'staff' && state.daysFromCache !== true) return;
    state.staleErr = true;
    state.stampShow = true;
    if (state.stampTimer) { clearTimeout(state.stampTimer); state.stampTimer = null; }
    try { paintCacheStamp(); } catch (x) { }
    /* خطأ في اشتراك الأيام: نحاول الاسترجاع بدل الجلوس على الكاش */
    try { probeNet(); } catch (x) { }
    /* خطأ متكرر كان يفتح دورة استرجاع كل ١.٧ ثانية (٤٢ محاولة في ٧٠ ثانية).
       محاولة واحدة كل ٢٥ ثانية على الأكثر، والباقي يديره عدّاد الشريط. */
    if (which !== 'staff' && (Date.now() - (state.lastRecoverAt || 0)) > 25000) {
      setTimeout(function () { try { recoverSubs(0); } catch (x) { } }, 1200);
    }
  }

  /* تمييز «الجهاز بلا نت» عن «النت شغال والسيرفر مش بيتوصل»:
     نداءان خارج النطاق (لا يمرّان على الـ service worker) — جوجل عام وشبكة Firestore. */
  function probeNet() {
    var t = Date.now();
    var ok = function (u) {
      try {
        return fetch(u + '?t=' + t, { mode: 'no-cors', cache: 'no-store' })
          .then(function () { return true; }).catch(function () { return false; });
      } catch (e) { return Promise.resolve(false); }
    };
    Promise.all([ok('https://www.gstatic.com/generate_204'), ok('https://firestore.googleapis.com/')])
      .then(function (r) {
        state.netDown = !r[0];
        state.srvDown = !!r[0] && !r[1];
        /* للتشخيص فقط — لا تدخل في نص الرسالة */
        if (window.console) console.log('[probe] gstatic', r[0], 'firestore', r[1]);
        try { paintCacheStamp(); } catch (e) { }
      }).catch(function () { });
  }

  /* استرجاع الاشتراك بلا تسجيل خروج: تجديد قسري للتوكن ثم إعادة الاشتراك، بحد أقصى محاولتين.
     هذا ما يُعيد الاتصال بعد تعليق التطبيق أو خطأ عابر (429/حصة/شبكة). */
  function recoverSubs(tries) {
    if (state.recovering) return;
    state.recovering = true;
    state.lastRecoverAt = Date.now();
    var p;
    try {
      p = (auth && auth.currentUser && auth.currentUser.getIdToken)
        ? auth.currentUser.getIdToken(true)
        : Promise.reject(new Error('no-user'));
    } catch (e) { p = Promise.reject(e); }
    p.then(function () {
      state.authDead = false;
      state.recovering = false;
      try { subscribeDays(true); } catch (e) { }
      try { locksLive = false; ensureLocks(true); } catch (e) { }
      /* إعادة قراءة الطاقم مكلفة (١٢٢ قراءة) — نفعلها فقط إن كانت القائمة فارغة */
      if (!D.STAFF || !D.STAFF.length) { staffLive = false; try { ensureStaff(true); } catch (e) { } }
      setTimeout(function () {
        if (state.daysFromCache || state.staleErr) {
          if ((tries || 0) < 1) recoverSubs((tries || 0) + 1);
        }
      }, 7000);
    }).catch(function (e) {
      state.recovering = false;
      /* فشل الشبكة ليس جلسة منتهية: لا نقول «سجّل الدخول» إلا لخطأ مصادقة حقيقي. */
      var code = (e && e.code) ? String(e.code) : '';
      var msg = (e && e.message) ? String(e.message) : '';
      state.authDead = (msg === 'no-user') || (/^auth\//.test(code) && code !== 'auth/network-request-failed');
      if (window.console) console.error(e);
      try { paintCacheStamp(); } catch (x) { }
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', function () {
      state.daysFromCache = false;
      try { paintCacheStamp(); } catch (e) { }
    });
    /* رجوع التطبيق للمقدمة: محاولة فورية بدل انتظار العدّاد */
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && stampVisible()) { try { stampRetryNow(); } catch (e) { } }
    });
    window.addEventListener('focus', function () {
      if (stampVisible()) { try { stampRetryNow(); } catch (e) { } }
    });
  }

  /* لا تحرير على بيانات محفوظة أو بلا شبكة */
  function offlineBlocked() {
    /* الحكم على الاتصال الفعلي فقط: بيانات Firestore تصل من الكاش أولاً
       في كل فتح، فربط المنع بها كان يمنع التعديل مع أن الشبكة سليمة. */
    var off = (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (off) {
      toast('لا يوجد اتصال — لا يمكن تعديل التوزيع الآن');
      return true;
    }
    return false;
  }
  function fail(e) {
    if (window.console) console.error(e);
    /* قد يكون السبب الشبكة أو ضغطاً على الخدمة (حصة Firestore) — لا نلوم الاتصال وحده */
    toast('تعذّر الحفظ — مش قادرين نحدّث السيرفر دلوقتي (الشبكة أو ضغط على الخدمة). جرّب تاني بعد شوية');
  }

  function setView(v) {
    if (v === 'admin' && state.role !== 'head' && state.role !== 'supervisor' && state.role !== 'asup' && !canDist()) v = 'home';
    if (v === 'staff' && state.role !== 'head' && state.role !== 'supervisor') v = 'home';
    if (v === 'wish' && !state.wishInit) {
      state.wishInit = true;
      var cur = (D.currentMonthIndex ? D.currentMonthIndex() : 0);
      if (state.monthIdx === cur && D.MONTHS.length > cur + 1) state.monthIdx = cur + 1;
    }
    state.view = v;
    render();
    window.scrollTo(0, 0);
  }

  function setDayLock(k, locked, reason) {
    logChange('lock', (locked ? 'قفل يوم ' : 'فتح يوم ') + k, { day: k });
    if (state.role !== 'head') { toast('القفل والفتح لإدارة التمريض فقط'); return Promise.resolve(false); }
    var me = nurseById(state.me);
    var entry = {
      locked: locked,
      at: new Date().toISOString(),
      by: state.uid,
      byName: me ? me.name : 'إدارة التمريض'
    };
    if (reason) entry.reason = reason;
    return db.collection('dayLocks').doc(k).set({
      locked: locked,
      updatedAt: nowTs(),
      updatedBy: state.uid,
      updatedByName: entry.byName,
      lastAction: locked ? 'قفل' : 'فتح',
      unlockedAt: locked ? null : nowTs(),
      unlockedBy: locked ? null : state.uid,
      unlockedByName: locked ? null : entry.byName,
      history: firebase.firestore.FieldValue.arrayUnion(entry)
    }, { merge: true }).then(function () {
      bumpLockVer();
      toast(locked ? 'تم قفل اليوم' : 'تم فتح اليوم للتعديل');
      return true;
    }).catch(function (e) { if (window.console) console.error(e); toast('تعذّر تحديث القفل'); return false; });
  }

  /* يُنشئ سجل قفل لكل يوم منتهٍ لا سجل له — تقرأه القواعد لمنع تعديل الماضي */
  function backfillLocks() {
    if (state.role !== 'head') return;
    var today = todayKey();
    var missing = Object.keys(state.assignments).filter(function (k) {
      return k < today && !state.locks[k];
    }).slice(0, 120);
    if (!missing.length) return;
    var batch = db.batch();
    missing.forEach(function (k) {
      batch.set(db.collection('dayLocks').doc(k), {
        locked: true,
        auto: true,
        updatedAt: nowTs(),
        updatedBy: state.uid,
        lastAction: 'قفل تلقائي'
      }, { merge: true });
    });
    batch.commit().then(function () { bumpLockVer(); }, function (e) { if (window.console) console.error(e); });
  }

  /* ---------- فحوص الشفت: تحذيرات لا حواجز ----------
     لا تمنع أبداً: إدارة التمريض قد تحتاج تغطية فجوة في السادسة صباحاً.
     كل تجاوز يُسجَّل بسببه، والعدد يُعرض ليكون حقيقة لا اتهاماً. */
  function shiftSpan(k, type) {
    var d = H.parseKey(k), sh = SH[type] || { start: '09:00', end: '21:00' };
    function at(t, addDay) {
      var p = String(t || '09:00').split(':');
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (addDay || 0), +p[0] || 0, +p[1] || 0).getTime();
    }
    var start = at(sh.start, 0), end = at(sh.end, 0);
    if (end <= start) end = at(sh.end, 1);
    return { start: start, end: end, hours: (end - start) / 3600000 };
  }

  function shiftWarnings(nurseId, k, type) {
    var A = state.assignments || {}, out = [];
    var me = shiftSpan(k, type);
    var day = A[k] || {};
    var other = (type === 'day') ? 'night' : 'day';
    /* حد الراحة من إعدادات القسم. صفر = لا تحقق من الراحة إطلاقاً. */
    var restMin = (D.REST === undefined || D.REST === null) ? 0 : +D.REST;
    var maxNights = (D.MAXNIGHTS === undefined || D.MAXNIGHTS === null) ? 0 : +D.MAXNIGHTS;
    var maxWeek = (D.MAXWEEK === undefined || D.MAXWEEK === null) ? 0 : +D.MAXWEEK;
    if (restMin > 0 && (day[other] || []).indexOf(nurseId) >= 0) {
      out.push({ code: 'same-day', text: 'Long وليلي في نفس اليوم ' + fmtShort(k) });
    }
    var near = [];
    [-2, -1, 0, 1, 2].forEach(function (off) {
      var kk = shiftKey(k, off), d = A[kk];
      if (!d) return;
      ORDER.forEach(function (t) {
        if (off === 0 && t === type) return;
        if ((d[t] || []).indexOf(nurseId) >= 0) near.push({ k: kk, t: t, span: shiftSpan(kk, t) });
      });
    });
    near.forEach(function (n) {
      var gap = null;
      if (n.span.end <= me.start) gap = (me.start - n.span.end) / 3600000;
      else if (n.span.start >= me.end) gap = (n.span.start - me.end) / 3600000;
      if (restMin > 0 && gap !== null && gap < restMin) {
        out.push({ code: 'rest', text: 'راحة ' + Math.round(gap) + ' ساعة فقط حول شفت ' + fmtShort(n.k) + ' (الحد ' + restMin + ')' });
      }
    });
    if (type === 'night') {
      var cnt = 1, i, kk;
      for (i = 1; i <= 10; i++) { kk = shiftKey(k, -i); var d1 = A[kk]; if (!d1 || (d1.night || []).indexOf(nurseId) < 0) break; cnt++; }
      for (i = 1; i <= 10; i++) { kk = shiftKey(k, i); var d2 = A[kk]; if (!d2 || (d2.night || []).indexOf(nurseId) < 0) break; cnt++; }
      if (maxNights > 0 && cnt > maxNights) out.push({ code: 'nights', text: cnt + ' ليالٍ متتالية (الحد ' + maxNights + ')' });
    }
    var wd = H.parseKey(k).getDay(), back = (wd + 1) % 7, weekH = 0;
    for (var j = 0; j < 7; j++) {
      var kk2 = shiftKey(k, -back + j), dd = A[kk2] || {};
      ORDER.forEach(function (t) {
        if ((dd[t] || []).indexOf(nurseId) >= 0) weekH += (SH[t] && SH[t].hours) || 12;
      });
    }
    weekH += (SH[type] && SH[type].hours) || 12;
    if (maxWeek > 0 && weekH > maxWeek) out.push({ code: 'week', text: 'ساعات الأسبوع ' + weekH + ' (الحد ' + maxWeek + '، السبت إلى الجمعة)' });
    return out;
  }

  function askOverride(k, type, nurseId, warns) {
    var n = nurseById(nurseId) || {};
    state.pendingOverride = { k: k, type: type, nurseId: nurseId, warns: warns };
    openSheet(sheetHead('تنبيه على الشفت', (n.name || '') + ' · ' + fmtShort(k)) +
      warns.map(function (w) { return '<div class="dist-empty" style="margin:6px 0">• ' + esc(w.text) + '</div>'; }).join('') +
      '<div class="gate-lbl" style="margin-top:10px">سبب التجاوز (يُسجَّل)</div>' +
      '<input class="f-in" id="ovReason" type="text" placeholder="مثال: تغطية مرض مفاجئ" maxlength="120">' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:12px" data-action="override-go">أضيفها مع التجاوز</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="override-cancel">إلغاء</button>');
  }

  function commitOverride() {
    var p = state.pendingOverride;
    if (!p) return;
    var reason = ((document.getElementById('ovReason') || {}).value || '').trim();
    if (!reason) { toast('يُرجى كتابة سبب التجاوز أولاً'); return; }
    logChange('override', 'تجاوز تنبيه شفت: ' + p.warns.map(function (w) { return w.text; }).join(' / '),
      { reason: reason, day: p.k, type: p.type, nurseId: p.nurseId, codes: p.warns.map(function (w) { return w.code; }) });
    state.pendingOverride = null;
    closeSheet();
    applyToggle(p.k, p.type, p.nurseId);
    toast('أُضيفت مع تسجيل التجاوز');
  }

  function toggleNurse(k, type, nurseId) {
    if (!canEditRota()) return;
    if (offlineBlocked()) return;
    if (!guardLocked(k)) return;
    var cur = state.assignments[k] || H.emptyDay();
    var adding = (cur[type] || []).indexOf(nurseId) === -1;
    if (adding && shiftFull(k, type)) { shiftFullNotice(k, type, (cur[type] || []).length, shiftCap(type)); return; }
    if (adding) {
      var warns = shiftWarnings(nurseId, k, type);
      if (warns.length) { askOverride(k, type, nurseId, warns); return; }
    }
    applyToggle(k, type, nurseId);
  }

  function applyToggle(k, type, nurseId) {
    if (!canEditRota()) return;
    if (offlineBlocked()) return;
    if (!guardLocked(k)) return;
    var day = state.assignments[k] || H.emptyDay();
    var next = {};
    ORDER.forEach(function (t) { next[t] = (day[t] || []).slice(); });
    var i = next[type].indexOf(nurseId);
    var added = (i === -1);
    if (added && shiftCap(type) && next[type].length >= shiftCap(type)) {
      shiftFullNotice(k, type, next[type].length, shiftCap(type)); return;
    }
    if (added) next[type].push(nurseId); else next[type].splice(i, 1);
    var target = nurseById(nurseId);
    if (target && target.uid) {
      notifyUser(target.uid, 'shift',
        (added ? 'أُضيفت لك شفت ' : 'أُزيلت شفتك ') + (SH[type] ? SH[type].label : '') + ' في ' + fmtShort(k),
        k);
    }

    state.assignments[k] = next;
    var asHead = (state.role === 'head');
    if (asHead) {
      state.dayStatus[k] = 'draft';
      if (state.drafts.indexOf(k) === -1) state.drafts.push(k);
    }
    renderHeader();
    renderAdmin();

    /* الإشراف لا تنشر: كتابتها لا تلمس حالة اليوم */
    var payload = { updatedAt: nowTs(), updatedBy: state.uid };
    if (asHead) payload.status = 'draft';
    payload[type] = next[type] || [];
    dayRef(k).set(payload, { merge: true }).catch(fail);
  }

  function publishDay(k) {
    if (state.role !== 'head') return;
    if (offlineBlocked()) return;
    logChange('roster', 'نشر توزيع يوم ' + k, { day: k });
    state.dayStatus[k] = 'published';
    state.drafts = state.drafts.filter(function (x) { return x !== k; });
    renderHeader();
    renderAdmin();
    dayRef(k).set({ status: 'published', publishedAt: nowTs(), publishedBy: state.uid }, { merge: true })
      .then(function () { toast('تم نشر توزيع ' + fmtShort(k)); })
      .catch(fail);
  }

  function publishAll() {
    logChange('roster', 'نشر توزيع الشهر', {});
    if (state.role !== 'head') return;
    var list = state.drafts.slice();
    if (!list.length) return;
    var batch = db.batch();
    list.forEach(function (k) {
      batch.set(dayRef(k), { status: 'published', publishedAt: nowTs(), publishedBy: state.uid }, { merge: true });
      state.dayStatus[k] = 'published';
    });
    state.drafts = [];
    renderHeader();
    renderAdmin();
    batch.commit().then(function () { toast('تم نشر ' + list.length + ' يوم'); }).catch(fail);
  }

  /* نقل الشفتين في الجدول بعد قبول التبديل */
  function applySwapToDays(s) {
    var give = s.type === 'give' || !s.to;
    if (isLocked(s.from.dateKey) || (!give && isLocked(s.to.dateKey))) { toast('أحد اليومين منتهٍ ولا يمكن تعديله'); return Promise.reject({ code: 'day-locked' }); }
    var fromDay = state.assignments[s.from.dateKey] || H.emptyDay();
    var nf = {};
    ORDER.forEach(function (t) { nf[t] = (fromDay[t] || []).slice(); });
    var i = nf[s.from.type].indexOf(s.requesterId);
    if (i !== -1) nf[s.from.type].splice(i, 1);
    if (nf[s.from.type].indexOf(s.targetId) === -1) nf[s.from.type].push(s.targetId);

    var batch = db.batch();
    var p1 = { status: state.dayStatus[s.from.dateKey] || 'published', appliedSwap: s.id, updatedAt: nowTs(), updatedBy: state.uid };
    ORDER.forEach(function (t) { p1[t] = nf[t]; });
    batch.set(dayRef(s.from.dateKey), p1, { merge: true });

    if (!give) {
      var toDay = state.assignments[s.to.dateKey] || H.emptyDay();
      var nt = {};
      ORDER.forEach(function (t) { nt[t] = (toDay[t] || []).slice(); });
      var j = nt[s.to.type].indexOf(s.targetId);
      if (j !== -1) nt[s.to.type].splice(j, 1);
      if (nt[s.to.type].indexOf(s.requesterId) === -1) nt[s.to.type].push(s.requesterId);
      var p2 = { status: state.dayStatus[s.to.dateKey] || 'published', appliedSwap: s.id, updatedAt: nowTs(), updatedBy: state.uid };
      ORDER.forEach(function (t) { p2[t] = nt[t]; });
      batch.set(dayRef(s.to.dateKey), p2, { merge: true });
    }
    batch.update(db.collection(SWAPS).doc(s.id), { applied: true, appliedAt: nowTs() });
    return batch.commit();
  }
  function acceptSwap(id) {
    var s = null;
    for (var i = 0; i < state.swaps.length; i++) if (state.swaps[i].id === id) s = state.swaps[i];
    if (!s || s.status !== 'pending') return;
    if (!H.canTake(state.assignments, s.targetId, s.from.dateKey, s.from.type, s.to || null) ||
        (s.to && !H.canTake(state.assignments, s.requesterId, s.to.dateKey, s.to.type, s.from))) {
      toast('لا يمكن التبديل: سيكون أحد الطرفين في شفتين في اليوم نفسه');
      return;
    }
    s.status = 'accepted';
    s.applied = false;
    render();
    /* swap-await-head: القبول لا يغيّر الجدول. التبديل ينتظر موافقة الإدارة. */
    db.collection(SWAPS).doc(id).update({ status: 'accepted', resolvedAt: nowTs(), applied: false, acceptedBy: state.uid })
      .then(function () {
        try {
          notifyReviewers('swap', (s.type === 'give' || !s.to ? 'تسليم شفت بانتظار موافقتك · ' : 'تبديل بانتظار موافقتك · ') +
            nurseById(s.requesterId).name.split(' ')[0] + (s.type === 'give' || !s.to ? ' → ' : ' ⇄ ') + nurseById(s.targetId).name.split(' ')[0] +
            ' · ' + fmtShort(s.from.dateKey), s.from.dateKey);
        } catch (e) { }
        toast('تم القبول — الطلب اتحوّل للإدارة للموافقة');
        render();
      })
      .catch(function (e) {
        if (window.console) console.error(e);
        s.status = 'pending';
        toast('تعذّر قبول الطلب — جرّب تاني');
        render();
      });
  }

  /* الاعتماد: مشرفة أو رئيسة، وليست طرفاً في الطلب — والاعتماد وحده يحرّك الجدول */
  function approveSwap(id) {
    var s = null;
    for (var i = 0; i < state.swaps.length; i++) if (state.swaps[i].id === id) s = state.swaps[i];
    if (!s || s.status !== 'accepted' || s.applied) return;
    if (s.requesterId === state.me || s.targetId === state.me) { toast('مش مسموح تعتمد تبديل أنت طرف فيه'); return; }
    if (state.role !== 'head' && state.role !== 'supervisor') return;
    var was = s.status;
    s.status = 'approved'; s.approvedBy = state.uid; s.approvedAt = nowTs();
    render();
    db.collection(SWAPS).doc(id).update({ status: 'approved', approvedBy: state.uid, approvedAt: nowTs() })
      .then(function () { return applySwapToDays(s); })
      .then(function () { toast('تم اعتماد التبديل وتطبيقه على الجدول'); render(); })
      .catch(function (e) {
        if (e && e.code === 'day-locked') { toast('التبديل معتمد، لكن اليوم مقفول — افتح القفل وجرّب تاني'); render(); return; }
        if (window.console) console.error(e);
        s.status = was; s.approvedBy = null; s.approvedAt = null;
        toast('تعذّر تطبيق التبديل بعد الاعتماد — راجع اليوم وجرّب تاني');
        render();
      });
  }

  function retryApply(id) {
    var s = null;
    for (var i = 0; i < state.swaps.length; i++) if (state.swaps[i].id === id) s = state.swaps[i];
    if (!s || s.status !== 'approved' || s.applied) return;
    /* اليوم المقفول: رسالة واضحة بدل رفض صامت */
    var lk = state.locks || {};
    var giveR = s.type === 'give' || !s.to;
    if (lk[s.from.dateKey] || (!giveR && lk[s.to.dateKey])) {
      var locked = lk[s.from.dateKey] ? s.from.dateKey : s.to.dateKey;
      toast('يوم ' + fmtShort(locked) + ' مقفول — افتح القفل الأول عشان تقدر تطبّق التبديل');
      return;
    }
    applySwapToDays(s)
      .then(function () { toast('تم تطبيق التبديل على الجدول'); })
      .catch(function (e) {
        if (e && e.code === 'day-locked') return;
        if (e && e.code === 'permission-denied') {
          toast('مش قادر أطبّق التبديل — فيه يوم مقفول. افتح القفل وجرّب تاني');
          return;
        }
        fail(e);
      });
  }

  function resolveSwap(id, status) {
    for (var i = 0; i < state.swaps.length; i++) {
      if (state.swaps[i].id === id) state.swaps[i].status = status;
    }
    render();
    db.collection(SWAPS).doc(id).update({ status: status, resolvedAt: nowTs() })
      .then(function () { toast(status === 'declined' ? 'تم رفض الطلب' : 'تم إلغاء الطلب'); })
      .catch(fail);
  }

  function sendSwap() {
    var w = state.wiz;
    var noteEl = $('#wizNote');
    var note = noteEl ? noteEl.value.trim() : '';
    if (!w || !w.mine || !w.target) return;
    if (!w.theirs && !w.give) return;
    var tgt = nurseById(w.target);
    if (!tgt || !tgt.uid) { toast('العضو ده لسه مالوش حساب — مش هينفع يقبل الطلب. اختار حد تاني.'); return; }
    var btn = $('[data-action="wiz-send"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الإرسال…'; }

    var give = !!w.give || !w.theirs;
    if (give && ((state.assignments[w.mine.dateKey] || {})[w.mine.type] || []).indexOf(w.target) !== -1) {
      toast('الزميل عنده الشفت ده بالفعل في نفس اليوم'); return;
    }
    var doc = {
      type: give ? 'give' : 'swap',
      requesterId: state.me,
      targetId: w.target,
      requesterUid: state.uid,
      targetUid: tgt.uid || null,
      from: { nurseId: state.me, dateKey: w.mine.dateKey, type: w.mine.type },
      note: note,
      status: 'pending',
      applied: false,
      createdAt: nowTs()
    };
    if (!give) doc.to = { nurseId: w.target, dateKey: w.theirs.dateKey, type: w.theirs.type };
    db.collection(SWAPS).add(doc).then(function () {
      closeSheet();
      state.view = 'swap';
      render();
      window.scrollTo(0, 0);
      notifyUser(tgt.uid, 'swap',
        (give ? 'طلب تسليم شفت من ' : 'طلب تبديل من ') + nurseById(state.me).name.split(' ')[0] + ' · ' + fmtShort(w.mine.dateKey), w.mine.dateKey);
      toast('تم إرسال الطلب إلى ' + tgt.name.split(' ')[0]);
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'إرسال الطلب'; }
      fail(e);
    });
  }

  function openChangePass() {
    closeSheet();
    openPassPanel(false);
  }

  function signOut() {
    closeSheet();
    if (auth) auth.signOut().then(function () { location.reload(); });
  }
  /* ---------- الأحداث ---------- */
  document.addEventListener('click', function (ev) {
    var node = ev.target;
    while (node && node !== document && !node.getAttribute) node = node.parentNode;
    var t = node && node.getAttribute ? node : null;
    while (t && t !== document && !t.getAttribute('data-action')) t = t.parentNode;
    if (!t || t === document || !t.getAttribute) return;

    var act = t.getAttribute('data-action');
    var key = t.getAttribute('data-key');
    var type = t.getAttribute('data-type');
    var id = t.getAttribute('data-id') || t.getAttribute('data-nurse');

    switch (act) {
      case 'close-sheet': closeSheet(); break;
      case 'presence': openPresenceSheet(); break;
      case 'open-account': openAccount(); break;
      case 'go-admin': closeSheet(); setView('admin'); break;
      case 'qv': setView(t.getAttribute('data-view')); break;
      case 'dist-print': printDist(); break;
      case 'wallet-save': saveWallet(); break;
      case 'wallet-print': printWallet(); break;
      case 'slot-clear': { var sl = t.getAttribute('data-slot') || ''; if (sl) { window.__roomForce = null; saveRoom(sl, ''); toast('أُفرغت ' + sl); } break; }
      case 'accounts-open': openAccounts(); break;
      case 'acc-create': createAccount(t.getAttribute('data-staff') || ''); break;
      case 'acc-reset': reissueAccount(t.getAttribute('data-staff') || ''); break;
      case 'new-staff': openNewStaff(); break;
      case 'save-new-staff': saveNewStaff(); break;
      case 'ns-role':
        state.nsRole = t.getAttribute('data-role') === 'supervisor' ? 'supervisor' : 'nurse';
        $$('[data-action="ns-role"]').forEach(function (b) {
          b.classList.toggle('on', b.getAttribute('data-role') === state.nsRole);
        });
        break;
      case 'backup-open': openBackupSheet(); break;
      case 'backup-create': createBackup(); break;
      case 'backup-restore': openRestoreConfirm(t.getAttribute('data-id') || ''); break;
      case 'backup-restore-go': runRestore(t.getAttribute('data-id') || ''); break;
      case 'toggle-theme': { var curT = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light'; window.__setTheme(curT); toast(curT === 'light' ? 'الوضع الفاتح' : 'الوضع الداكن'); break; }
      case 'change-pass': openOwnPass(); break;
      case 'edit-own-name': openOwnName(); break;
      case 'edit-own-code': openOwnCode(); break;
      case 'open-my-profile': openProfile(state.me, true); break;
      case 'view-profile': openProfile(t.getAttribute('data-id') || '', state.role === 'head'); break;
      case 'save-profile': saveProfile(t.getAttribute('data-id') || ''); break;
      case 'save-own-code': saveOwnCode(); break;
      case 'save-own-name': saveOwnName(); break;
      case 'save-own-pass': saveOwnPass(); break;
      case 'edit-dept': openDeptName(); break;
      case 'save-dept': saveDeptName(); break;
      case 'sign-out': signOut(); break;
      case 'month-prev':
        if (state.monthIdx > 0) {
          state.monthIdx--; subscribeAssistMonth(true); subscribeDays(true); locksLive = false; ensureLocks(true);
          var pm = monthInfo();
          ensureMonthLoaded(pm.y, pm.m, function () { render(); });
          render(); window.scrollTo(0, 0);
        }
        break;
      case 'month-next':
        if (state.monthIdx < D.MONTHS.length - 1) {
          state.monthIdx++; subscribeAssistMonth(true); subscribeDays(true); locksLive = false; ensureLocks(true);
          var nm = monthInfo();
          ensureMonthLoaded(nm.y, nm.m, function () { render(); });
          render(); window.scrollTo(0, 0);
        }
        break;
      case 'open-day': openDay(key); break;
      case 'dist-prev': state.distDate = H.shiftKey(distKey(), -1); loadDist(); break;
      case 'dist-next': state.distDate = H.shiftKey(distKey(), 1); loadDist(); break;
      case 'assist-slot': openAssistSheet(t.getAttribute('data-key') || distKey(), t.getAttribute('data-type') || 'day', t.getAttribute('data-id') || ''); break;
      case 'assist-set': closeSheet(); saveAssistSlot(t.getAttribute('data-key') || distKey(), t.getAttribute('data-type') || 'day', t.getAttribute('data-id') || '', t.getAttribute('data-cur') || ''); break;
      case 'assist-remove': closeSheet(); saveAssistSlot(t.getAttribute('data-key') || distKey(), t.getAttribute('data-type') || 'day', '', t.getAttribute('data-id') || ''); break;
      case 'room-edit': if (state.role === 'asup') break; openRoomEdit(t.getAttribute('data-room') || ''); break;
      case 'room-pick': saveRoom(t.getAttribute('data-room') || '', t.getAttribute('data-nurse') || ''); break;
      case 'room-clear': saveRoom(t.getAttribute('data-room') || '', ''); break;
      case 'multi-add': saveRoom(t.getAttribute('data-room') || '', t.getAttribute('data-nurse') || ''); break;
      case 'multi-remove': removeFromMulti(t.getAttribute('data-room') || '', t.getAttribute('data-nurse') || ''); break;
      case 'absent-open': openAbsentSheet(t.getAttribute('data-key') || distKey()); break;
      case 'nightfrom-open': openNightFromSheet(t.getAttribute('data-key') || distKey(), t.getAttribute('data-nurse') || ''); break;
      case 'nightfrom-set': {
        var nk = t.getAttribute('data-key') || distKey();
        var nn = t.getAttribute('data-nurse') || '';
        var nl = t.getAttribute('data-long') || '';
        saveNightFrom(nk, nn, nl).then(function () { openNightFromSheet(nk, nn); });
        break;
      }
      case 'absent-toggle': {
        var ak = t.getAttribute('data-key') || distKey();
        var an = t.getAttribute('data-nurse') || '';
        toggleAbsent(ak, an).then(function () { openAbsentSheet(ak); });
        break;
      }
      case 'permit-open': openPermitSheet(t.getAttribute('data-nurse') || '', t.getAttribute('data-key') || distKey()); break;
      case 'permit-add': {
        var pn = t.getAttribute('data-nurse') || '';
        var pk = t.getAttribute('data-key') || distKey();
        addPermit(pn, pk).then(function () { openPermitSheet(pn, pk); });
        break;
      }
      case 'permit-del': {
        var pd = t.getAttribute('data-id') || '';
        var pn2 = t.getAttribute('data-nurse') || '';
        var pk2 = t.getAttribute('data-key') || distKey();
        removePermit(pd, pn2, pk2).then(function () { openPermitSheet(pn2, pk2); });
        break;
      }
      case 'slot-take': { saveRoom(t.getAttribute('data-slot') || '', t.getAttribute('data-nurse') || '', undefined); break; }
      case 'room-save-from': { var rf = document.getElementById('roomFrom'); saveRoom(t.getAttribute('data-room') || '', (((state.dist||{}).rooms||{})[t.getAttribute('data-room')]||{}).nurse || '', rf ? rf.value.trim() : ''); break; }
      case 'dist-edit': openDistEdit(key); break;
      case 'dist-toggle': toggleDistCase(key, t.getAttribute('data-code') || ''); break;
      case 'dist-remove': removeDistCase(key, t.getAttribute('data-code') || ''); break;
      case 'dept-settings': openDeptSettings(); break;
      case 'changelog-open': openChangeLog(); break;
      case 'dept-save': saveDeptSettings(); break;
      case 'sup-open': openSupSheet(key); break;
      case 'sup-set': setSup(key, t.getAttribute('data-code') || ''); break;
      case 'duty-open': openDutySheet(key, t.getAttribute('data-type') || 'day'); break;
      case 'duty-set': setDuty(key, t.getAttribute('data-type') || 'day', t.getAttribute('data-code') || ''); break;
      case 'edit-day':
        if (state.role !== 'head') { toast('التعديل متاح لإدارة التمريض فقط'); break; }
        closeSheet(); state.adminDay = key; state.view = 'admin'; render(); window.scrollTo(0, 0);
        break;
      case 'pick-day':
        state.adminDay = key; renderAdmin(); renderHeader();
        break;
      case 'full-go-day': {
        closeSheet();
        var _fmi = monthInfo();
        if (key.slice(0, 7) !== H.key(_fmi.y, _fmi.m, 1).slice(0, 7)) {
          toast('الشهر ده خلص — افتح شهر ' + MONTH_NAMES[(+key.slice(5, 7) - 1)] + ' من سهم الشهر فوق، وزوّد فيه');
          break;
        }
        state.adminDay = key; state.adminQ = ''; state.adminOpen = 'day';
        renderAdmin(); renderHeader();
        try { var _fds = document.getElementById('dayStrip'); if (_fds) _fds.scrollIntoView({ block: 'nearest' }); } catch (e) { }
        break;
      }
      case 'assist-day':
        state.adminDay = key; renderAdmin(); renderHeader();
        try { var _ds = document.getElementById('dayStrip'); if (_ds) _ds.scrollIntoView({ block: 'nearest' }); } catch (e) { }
        break;
      case 'admin-block':
        var bt = t.getAttribute('data-type');
        state.adminOpen = (state.adminOpen === bt) ? null : bt;
        var ab = $('#adminBlocks'); if (ab) ab.innerHTML = adminBlocksHTML(state.adminDay);
        break;
      case 'fair-all': FAIR_ALL = !FAIR_ALL; renderAdmin(); break;
      case 'fair-toggle': FAIR_OPEN = !FAIR_OPEN; renderAdmin(); break;
      case 'cancel-ask': openCancelSheet(key, type); break;
      case 'cancel-send': sendCancel(key, type); break;
      case 'cancel-approve': approveCancel(id); break;
      case 'cancel-reject': rejectCancel(id); break;
      case 'cancel-withdraw': withdrawCancel(id); break;
      case 'admin-assist-block':
        var at = t.getAttribute('data-type');
        state.adminOpenAssist = (state.adminOpenAssist === at) ? null : at;
        var abox2 = $('#assistBlocks'); if (abox2) abox2.innerHTML = assistBlocksHTML(state.adminDay);
        break;
      case 'toggle-assist': if (!canEditRota() && state.role !== 'asup') break; toggleAssistShift(t.getAttribute('data-key') || state.adminDay, t.getAttribute('data-type') || 'day', t.getAttribute('data-nurse') || ''); break;
      case 'toggle-nurse': toggleNurse(key, type, id); break;
      case 'override-go': commitOverride(); break;
      case 'override-cancel': state.pendingOverride = null; closeSheet(); break;
      case 'unlock-day':
        closeSheet();
        setDayLock(key, false).then(function (ok) { if (ok) { openDay(key); } });
        break;
      case 'relock-day':
        closeSheet();
        setDayLock(key, true).then(function (ok) { if (ok) { openDay(key); } });
        break;
      case 'edit-staff': openStaffEdit(id); break;
      case 'save-staff': saveStaff(id); break;
      case 'enable-notify': enableNotify(); break;
      case 'open-report': openReport(); break;
      case 'close-report': closeReport(); break;
      case 'print-report': printReport(); break;
      case 'publish-day': publishDay(state.adminDay); break;
      case 'publish-all': publishAll(); break;
      case 'dept-day':
        dept.day = key; renderDept(); window.scrollTo(0, 0);
        break;
      case 'dept-type':
        dept.type = type || 'all'; renderDept();
        break;
      case 'start-swap': startWizard(null); break;
      case 'go-dept': setView('dept'); break;
      case 'swap-this':
        startWizard({ nurseId: state.me, dateKey: key, type: type });
        break;
      case 'wiz-mine':
        state.wiz.mine = { nurseId: state.me, dateKey: key, type: type };
        state.wiz.step = 2; state.wiz.target = null; state.wiz.theirs = null;
        renderWizard();
        break;
      case 'wiz-target': {
        /* كل زميل يفتح خطوة الشفتات: التسليم ظاهر دايماً كخيار، والتبديل لو فيه شفت متاح */
        state.wiz.target = id;
        state.wiz.theirs = null;
        state.wiz.give = false;
        state.wiz.step = 2;
        renderWizard();
        break;
      }
      case 'wiz-theirs':
        state.wiz.theirs = { nurseId: state.wiz.target, dateKey: key, type: type };
        state.wiz.give = false;
        state.wiz.step = 3; renderWizard();
        break;
      case 'wiz-give':
        state.wiz.theirs = null; state.wiz.give = true; state.wiz.step = 3; renderWizard();
        break;
      case 'wiz-back':
        if (state.wiz.step === 3) { state.wiz.step = 2; state.wiz.theirs = null; state.wiz.give = false; }
        else { state.wiz.step = 1; state.wiz.target = null; state.wiz.theirs = null; }
        renderWizard();
        break;
      case 'wiz-back-nurse':
        state.wiz.target = null; state.wiz.theirs = null; renderWizard();
        break;
      case 'wiz-send': sendSwap(); break;
      case 'req-accept': acceptSwap(id); break;
      case 'req-decline': resolveSwap(id, 'declined'); break;
      case 'req-cancel': resolveSwap(id, 'cancelled'); break;
      case 'req-approve': approveSwap(id); break;
      case 'req-apply': retryApply(id); break;
      case 'wish-day': {
        /* يوم واحد = رغبة واحدة: إن كانت لها رغبة قائمة في هذا اليوم تُفتح للتعديل، ولا تُضاف ثانية */
        var existW = null;
        for (var wq = 0; wq < (state.wishes || []).length; wq++) {
          var wc = state.wishes[wq];
          if (wc.nurseId === state.me && wc.dateKey === key &&
              wc.status !== 'withdrawn' && wc.status !== 'rejected') { existW = wc; break; }
        }
        openWishSheet(key, existW ? existW.id : null);
        break;
      }
      case 'wish-open': openWishSheet(null, id); break;
      case 'wish-edit': openWishSheet(null, id); break;
      case 'wish-type': pickWishType(type); break;
      case 'wish-save': saveWish(); break;
      case 'wish-withdraw': withdrawWish(id); break;
      case 'wish-approve': approveWish(id); break;
      case 'wish-reject': openRejectSheet(id); break;
      case 'wish-reject-save': rejectWish(id); break;
      case 'wish-apply': applyWish(id); break;
      case 'wish-tab':
        state.wishTab = type === 'archive' ? 'archive' : (type === 'nurse-history' ? 'nurse-history' : (type === 'mine' ? 'mine' : 'review'));
        renderWish();
        break;
      case 'wish-toggle':
        state.wishOpen[id] = !state.wishOpen[id];
        renderWish();
        break;
      case 'wish-approve-all': approveAllWishes(id); break;
      case 'wish-reject-all': openRejectAllSheet(id); break;
      case 'wish-reject-all-save': rejectAllWishes(id); break;
      case 'open-pen': closeSheet(); setView('pen'); break;
      case 'open-notifs': openNotifs(); break;
      case 'ics-open': openIcsSheet(); break;
      case 'push-open': openPushSheet(); break;
      case 'push-enable': enablePush(); break;
      case 'cal-add': downloadIcs(); break;
      case 'ics-download': downloadIcs(); break;
      case 'ics-google': googleCalLink(); break;
      case 'mark-all-read': markNotifsRead(); break;
      case 'notif-read': markNotifRead(id); break;
      case 'pen-new': openPenSheet(null, null); break;
      case 'pen-edit': openPenSheet(id, null); break;
      case 'pen-type': pickPenType(type); break;
      case 'pen-save': savePen(); break;
      case 'pen-cancel': askCancelPen(id); break;
      case 'pen-cancel-yes': cancelPen(id); break;
      case 'remove-photo': removePhoto(); break;
      case 'case-tab': state.caseTab = (key === 'motawaseta' ? 'motawaseta' : 'markaza'); renderCases(); break;
      case 'case-open': openCaseSheet(t.getAttribute('data-id') || ''); break;
      case 'case-chip': pickCaseChip(type, key || ''); break;
      case 'case-save': saveCase(); break;
      case 'case-clear': clearCase(t.getAttribute('data-id') || ''); break;
      case 'case-move-open': syncCaseDraftFromSheet(); openCaseMoveSheet(t.getAttribute('data-from') || (state.caseDraft && state.caseDraft.room) || ''); break;
      case 'case-move-pick': caseMoveAsk(t.getAttribute('data-from') || '', t.getAttribute('data-to') || ''); break;
      case 'case-move-go': doCaseMove(t.getAttribute('data-from') || '', t.getAttribute('data-to') || '', t.getAttribute('data-force') === '1'); break;
      case 'cases-reload': state.casesLoaded = false; state.casesBusy = false; state.casesError = ''; loadCases(); break;
      case 'go-wish': closeSheet(); setView('wish'); break;
    }
  });

  $$('.tab').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var tb = btn.getAttribute('data-tab');
      var sr = $('#sheetRoot');
      if (sr && !sr.hidden) closeSheet();
      if (tb === 'account') { openAccount(); return; }
      setView(tb);
    });
  });

  /* المزيد: خمسة عناصر داخل ورقة واحدة */
  (function () {
    var mb = $('#moreBtn'), mp = $('#morePanel');
    if (!mb || !mp) return;
    function closeMore() { mp.hidden = true; mb.setAttribute('aria-expanded', 'false'); }
    mb.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = mp.hidden;
      mp.hidden = !open;
      mb.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mp.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-tab]') : null;
      if (b) closeMore();
    });
    document.addEventListener('click', function (e) {
      if (mp.hidden) return;
      if (mp.contains(e.target) || mb.contains(e.target)) return;
      closeMore();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !mp.hidden) closeMore();
    });
    window.__moreActive = function (v) {
      mb.classList.toggle('is-active', ['calendar', 'wish', 'dept', 'staff', 'admin'].indexOf(v) >= 0);
    };
  })();

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#sheetRoot').hidden) closeSheet();
  });
  /* ---------- التشغيل ---------- */
  /* ---------- لوحة العدالة: من عمل ماذا، بالشهر وبالعام ---------- */
  function isHolidayKey(k) {
    var md = k.slice(5);
    var list = D.FIXED_HOLIDAYS || [];
    for (var i = 0; i < list.length; i++) if (list[i].md === md) return true;
    return false;
  }

  function ledgerFrom(A, nurseId, keys) {
    var days = 0, nights = 0, fridays = 0, holidays = 0, hours = 0, full24 = 0;
    keys.forEach(function (k) {
      var d = A[k]; if (!d) return;
      var hasDay = (d.day || []).indexOf(nurseId) >= 0;
      var hasNight = (d.night || []).indexOf(nurseId) >= 0;
      if (hasDay) { days++; hours += (SH.day && SH.day.hours) || 12; }
      if (hasNight) { nights++; hours += (SH.night && SH.night.hours) || 12; }
      if ((hasDay || hasNight) && H.parseKey(k).getDay() === 5) fridays++;
      if ((hasDay || hasNight) && isHolidayKey(k)) holidays++;
      if (hasDay && hasNight) full24++;
    });
    return { days: days, nights: nights, fridays: fridays, holidays: holidays, hours: hours, full24: full24 };
  }
  function ledgerRow(nurseId, keys) { return ledgerFrom(state.assignments || {}, nurseId, keys); }

  /* ---------- ملخّص الشهر المخزَّن ----------
     الشهر المنتهي لا يمكن الكتابة فيه أصلاً (isPastDay في القواعد)، فأرقامه ثابتة،
     ولذلك تُحسب مرة واحدة وتُخزَّن في stats/{YYYY-MM} وتُقرأ بدل قراءة أيامه. */
  var YEARSTATS = { y: 0, months: {}, missing: [], ready: false, busy: false };

  function monthKeyOf(y, m) { return y + '-' + (m < 10 ? '0' : '') + m; }
  function statsRef(mk) { return db.collection('stats').doc(mk); }

  function fetchMonthAssignments(y, m) {
    var ks = monthKeysOf(y, m);
    var from = ks[0], to = ks[ks.length - 1];
    return db.collection(DAYS)
      .where(firebase.firestore.FieldPath.documentId(), '>=', from)
      .where(firebase.firestore.FieldPath.documentId(), '<=', to)
      .get().then(function (snap) {
        var A = {};
        snap.forEach(function (doc) {
          var v = doc.data();
          A[doc.id] = { supervisor: v.supervisor || '', dutyDay: v.dutyDay || '', dutyNight: v.dutyNight || '' };
          ORDER.forEach(function (t) { A[doc.id][t] = v[t] || []; });
        });
        return A;
      });
  }

  function monthSummaryFrom(A, y, m) {
    var ks = monthKeysOf(y, m), out = {};
    accountPool().forEach(function (n) {
      var r = ledgerFrom(A, n.id, ks);
      if (r.hours || r.nights || r.days) out[n.id] = { h: r.hours, d: r.days, n: r.nights, s: r.days + r.nights, f: r.fridays, ho: r.holidays, d24: r.full24 };
    });
    return out;
  }

  /* يُجهّز ملخّصات الشهور المنتهية من يناير حتى الشهر السابق، مرة واحدة */
  function ensureYearStats(then) {
    var mi = monthInfo(), y = mi.y;
    if (YEARSTATS.y === y && YEARSTATS.ready) { if (then) then(); return; }
    if (YEARSTATS.y !== y) YEARSTATS = { y: y, months: {}, missing: [], ready: false, busy: false };
    var closed = [];
    for (var m = 1; m < mi.m; m++) closed.push(m);
    if (!closed.length) { YEARSTATS.ready = true; if (then) then(); return; }
    if (YEARSTATS.busy) return;
    YEARSTATS.busy = true;
    var left = closed.length;
    function done() { left--; if (left <= 0) { YEARSTATS.busy = false; YEARSTATS.ready = true; if (then) then(); } }
    closed.forEach(function (m) {
      var mk = monthKeyOf(y, m);
      statsRef(mk).get().then(function (snap) {
        if (snap.exists) { YEARSTATS.months[mk] = snap.data().p || {}; done(); return; }
        if (!(state.role === 'head')) { YEARSTATS.missing.push(mk); done(); return; }
        /* الشهر غير مخزَّن: يُحسب مرة واحدة ويُحفظ، ثم لا يُقرأ بعدها */
        fetchMonthAssignments(y, m).then(function (A) {
          var sum = monthSummaryFrom(A, y, m);
          YEARSTATS.months[mk] = sum;
          statsRef(mk).set({ p: sum, at: nowTs(), v: 1 }).catch(function () { }).then(done, done);
        }).catch(function () { YEARSTATS.missing.push(mk); done(); });
      }).catch(done);
    });
  }

  function yearReady() { return YEARSTATS.ready && !(YEARSTATS.missing && YEARSTATS.missing.length); }

  function yearTotals(id) {
    var mi = monthInfo(), y = mi.y, out = { hours: 0, nights: 0, fridays: 0, holidays: 0, full24: 0 };
    for (var m = 1; m < mi.m; m++) {
      var s = YEARSTATS.months[monthKeyOf(y, m)];
      if (!s || !s[id]) continue;
      out.hours += s[id].h || 0; out.nights += s[id].n || 0;
      out.fridays += s[id].f || 0; out.holidays += s[id].ho || 0; out.full24 += s[id].d24 || 0;
    }
    var live = ledgerRow(id, monthKeysOf(y, mi.m));
    out.hours += live.hours; out.nights += live.nights;
    out.fridays += live.fridays; out.holidays += live.holidays; out.full24 += live.full24;
    return out;
  }

  /* شهر خارج النافذة: يُقرأ مرة واحدة عند فتحه ويُثبَّت حتى لا تمحوه لقطة النافذة */
  function ensureMonthLoaded(y, m, then) {
    var w = dayWindow();
    var ks = monthKeysOf(y, m), from = ks[0], to = ks[ks.length - 1];
    if (from >= w.from && to <= w.to) { return; }
    if (state.loadedMonths && state.loadedMonths[monthKeyOf(y, m)]) { return; }
    state.loadedMonths = state.loadedMonths || {};
    state.loadedMonths[monthKeyOf(y, m)] = 'loading';
    fetchMonthAssignments(y, m).then(function (A) {
      state.pinnedDays = state.pinnedDays || {};
      Object.keys(A).forEach(function (k) {
        state.pinnedDays[k] = A[k];
        if (!state.assignments) state.assignments = {};
        state.assignments[k] = A[k];
      });
      state.loadedMonths[monthKeyOf(y, m)] = 'done';
      if (then) then();
    }).catch(function () {
      state.loadedMonths[monthKeyOf(y, m)] = 'done';
      if (then) then();
    });
  }

  function monthKeysOf(y, m) {
    var n = H.daysInMonth(y, m), out = [];
    for (var d = 1; d <= n; d++) out.push(H.key(y, m, d));
    return out;
  }

  function ytdKeys() {
    var mi = monthInfo(), out = [];
    for (var m = 1; m <= mi.m; m++) out = out.concat(monthKeysOf(mi.y, m));
    return out;
  }

  /* لوحة العدالة: جدول واحد مرتّب بالساعات، والأطراف أولاً. الحساب كما هو في ledgerRow. */
  var FAIR_ALL = false, FAIR_OPEN = false;
  /* لوحة العدالة: جدول منفصل للمساعدين — الشفت من ashift، بلا خلط مع أرقام الممرضين */
  function assistLedgerRow(id, keys) {
    var hours = 0, nights = 0, fridays = 0, holidays = 0, full24 = 0, shifts = 0;
    (keys || []).forEach(function (k) {
      var rec = (state.assistDays || {})[k] || {};
      var sh = rec.assist || rec;
      var onDay = (sh.day || []).indexOf(id) >= 0;
      var onNight = (sh.night || []).indexOf(id) >= 0;
      if (onDay) { hours += (SH.day.hours || 12); shifts++; }
      if (onNight) { hours += (SH.night.hours || 12); nights++; shifts++; }
      if (onDay && onNight) full24++;
      if (onDay || onNight) {
        var dow = H.parseKey(k).getDay();
        if (dow === 5) fridays++;
        if (D.HOLIDAYS && D.HOLIDAYS.indexOf(k) >= 0) holidays++;
      }
    });
    return { hours: hours, nights: nights, fridays: fridays, holidays: holidays, full24: full24, shifts: shifts };
  }
  function assistFairTable(mk) {
    var mi = monthInfo();
    var list = D.ASSISTANTS || [];
    if (!list.length) return '';
    var rows = list.map(function (n) { return { n: n, m: assistLedgerRow(n.id, mk) }; });
    rows.sort(function (a, b) { return b.m.hours - a.m.hours; });
    var body = rows.map(function (r) {
      return '<tr><td class="ft-n">' + esc(String(r.n.name || '').split(' ').slice(0, 2).join(' ')) +
        '<span class="sup-badge">مساعد</span></td>' +
        '<td class="num ft-h">' + r.m.hours + '</td>' +
        '<td class="num">' + r.m.nights + '</td>' +
        '<td class="num">' + r.m.fridays + '</td>' +
        '<td class="num">' + r.m.holidays + '</td>' +
        '<td class="num">' + r.m.full24 + '</td></tr>';
    }).join('');
    return '<div class="sup-duty-sec">' +
      '<div class="sec-head" style="margin-top:14px"><span class="sec-title" style="font-size:12.5px">مساعدو التمريض</span>' +
      '<span class="sec-note">' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + ' · <span class="num">' + list.length + '</span> مساعد</span></div>' +
      '<table class="fair-table sup-duty-table"><thead><tr><th>عضو الطاقم</th><th>ساعات</th><th>ليالٍ</th><th>جمع</th><th>أعياد</th><th>24</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>' +
      '<div class="fair-note" style="margin-top:6px">جدول منفصل: مطلوب المساعدين 3 في Long و2 في Night، فساعاتهم لا تُخلط في متوسط الممرضين</div>' +
      '</div>';
  }

  function fairnessCard() {
    var mi = monthInfo();
    /* الشهور المنتهية تُقرأ من الملخّص المخزَّن، ويُجهَّز مرة واحدة عند فتح اللوحة */
    if (!YEARSTATS.ready) ensureYearStats(function () { render(); });
    var mk = monthKeysOf(mi.y, mi.m), yk = ytdKeys();
    var rows = (D.STAFF || []).map(function (n) {
      var yr = yearTotals(n.id);
      return { n: n, m: ledgerRow(n.id, mk), y: { hours: yr.hours, nights: yr.nights } };
    });
    rows.sort(function (a, b) { return b.m.hours - a.m.hours; });
    /* مغلقة افتراضياً: سطر واحد، وتُفتح بالضغط وتُغلق بالضغط */
    if (!FAIR_OPEN) {
      var hi = rows.length ? rows[0].m.hours : 0, lo = rows.length ? rows[rows.length - 1].m.hours : 0;
      return '<div class="card card-tight" style="margin-bottom:10px;padding:0">' +
        '<button type="button" class="fair-toggle" data-action="fair-toggle">' +
          '<span class="fair-tt">لوحة العدالة</span>' +
          '<span class="fair-ts">' + MONTH_NAMES[mi.m - 1] + ' · <span class="num">' + rows.length + '</span> عضو · أعلى <span class="num">' + hi + '</span> ساعة · أقل <span class="num">' + lo + '</span></span>' +
          '<span class="sb-chev">▸</span>' +
        '</button></div>';
    }
    var list = FAIR_ALL ? rows : rows.slice(0, 10).concat(rows.length > 10 ? rows.slice(-10) : []);
    var body = list.map(function (r) {
      return '<tr><td class="ft-n">' + esc(r.n.name.split(' ').slice(0, 2).join(' ')) + '</td>' +
        '<td class="num ft-h">' + r.m.hours + '</td>' +
        '<td class="num">' + r.m.nights + '</td>' +
        '<td class="num">' + r.m.fridays + '</td>' +
        '<td class="num">' + r.m.holidays + '</td>' +
        '<td class="num">' + r.m.full24 + '</td>' +
        '<td class="num ft-y">' + (yearReady() ? r.y.hours : '—') + '</td></tr>';
    }).join('');
    return '<div class="card card-tight" style="margin-bottom:10px">' +
      '<div class="sec-head"><span class="sec-title">لوحة العدالة</span>' +
      '<span class="sec-note">' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + ' · ومن يناير</span></div>' +
      '<div class="fair-note">مرتّبة بالساعات هذا الشهر · <b>24</b> = نهار وليل في نفس التاريخ تُحسب شفت واحدة · الأعياد الرسمية الثابتة فقط</div>' +
      '<table class="fair-table"><thead><tr><th>عضو الطاقم</th><th>ساعات</th><th>ليالٍ</th><th>جمع</th><th>أعياد</th><th>24</th><th>من يناير</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>' +
      (rows.length > 20
        ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px;min-height:36px;font-size:12px" data-action="fair-all">' +
          (FAIR_ALL ? 'عرض الأطراف فقط' : 'عرض الكل (' + rows.length + ')') + '</button>'
        : '') +
      supDutyTable(mk) +
      assistFairTable(mk) +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:6px;min-height:34px;font-size:12px" data-action="fair-toggle">إغلاق</button>' +
      '</div>';
  }

  /* جدول منفصل لشفتات الإشراف: ليس ساعات ولا ليالي، فلا يُخلط في جدول أعضاء الطاقم */
  function supDutyTable(mk) {
    var mi = monthInfo();
    var sups = (D.SUPERVISORS || []);
    if (!sups.length) return '';
    var body = sups.map(function (s) {
      var n = dutyCountOf(s.id, mk);
      return '<tr><td class="ft-n">' + esc(String(s.name).split(' ').slice(0, 2).join(' ')) + '</td>' +
        '<td class="num ft-h">' + n + '</td></tr>';
    }).join('');
    return '<div class="sup-duty-sec">' +
      '<div class="sec-head" style="margin-top:14px"><span class="sec-title" style="font-size:12.5px">شفتات الإشراف</span>' +
      '<span class="sec-note">' + MONTH_NAMES[mi.m - 1] + ' ' + mi.y + '</span></div>' +
      '<table class="fair-table sup-duty-table"><thead><tr><th>عضو الإشراف</th><th>شفتات</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table>' +
      '<div class="fair-note" style="margin-top:6px">شفت واحد يُحسب لكل يوم يُسند فيه إشراف الشفت، نهارياً أو ليلياً</div>' +
      '</div>';
  }

  function loadOverrideCount() {
    var el = document.getElementById('ovCount');
    if (!el) return;
    var mi = monthInfo();
    var start = new Date(mi.y, mi.m - 1, 1).getTime();
    db.collection('changelog').where('kind', '==', 'override').limit(200).get().then(function (qs) {
      var n = 0;
      qs.forEach(function (d) {
        var v = d.data() || {};
        var t = v.at && v.at.toMillis ? v.at.toMillis() : 0;
        if (t >= start) n++;
      });
      var e2 = document.getElementById('ovCount');
      if (e2) e2.innerHTML = '<b class="num">' + n + '</b> هذا الشهر';
    }).catch(function () {
      var e3 = document.getElementById('ovCount');
      if (e3) e3.textContent = '—';
    });
  }

  function syncTabs() {
    var at = document.querySelector('.tab[data-tab="admin"]');
    if (!at) return;
    /* display:flex في CSS يتغلّب على سمة hidden، فلازم important */
    if (state.role === 'head' || state.role === 'supervisor' || state.role === 'asup' || canDist()) at.style.removeProperty('display');
    else at.style.setProperty('display', 'none', 'important');
  }

  /* ---------- الحالات: مرضى الغرف ----------
     وثيقة واحدة (cases/current) فيها القائمتين كنص JSON: فتح التبويب = قراءة واحدة،
     والحفظ = كتابة واحدة. لا شيء يُقرأ خارج هذا التبويب. */
  var CASE_LISTS = [
    { key: 'markaza', label: 'مركزة', rooms: ['1401', '1402', '1403', '1404', '1405', '1406', '1407', '1408', '1409', '1410',
      '1411', '1412', '1413', '1414', '1415', '1416', '1417', '1418', '1419', '1420'] },
    { key: 'motawaseta', label: 'متوسطة', rooms: ['1501', '1502', '1503', '1504', '1505', '1506', '1507', '1508', '1509', '1510'] }
  ];
  var CASE_LINES = ['كانيولا', 'CVL', 'انبوبة حنجرية', 'نيزل سباب', 'عزل', 'قسطرة بولية', 'انبوبة صدرية'];
  var CASE_SAMPLES = ['مزرعة دم', 'مزرعة بصاق', 'بزل نخاعي عينة أولى', 'بزل نخاعي عينة ثانية'];
  var CASE_IMAGING = ['مقطعية صدر', 'مقطعية مخ', 'رنين مخ', 'أشعة عادية صدر'];
  /* الحقول اللي بتختار أكتر من حاجة: بتتخزن نص مفصول بفاصلة زي الملاحظات */
  function caseMultiField(f) { return f === 'lines' || f === 'samples' || f === 'imaging'; }
  var CASE_MULTI_INPUT = { lines: '#csLines', samples: '#csSamples', imaging: '#csImaging' };
  /* «تنفس صناعى» اتشالت من القايمة وبقت «انبوبة حنجرية»: الحالات القديمة تتقرا بالاسم الجديد */
  function caseLinesOf(c) {
    var out = [];
    String((c && c.lines) || '').split(/[,،]/).forEach(function (s) {
      s = s.trim();
      if (!s) return;
      if (s === 'تنفس صناعى' || s === 'تنفس صناعي') s = 'انبوبة حنجرية';
      if (out.indexOf(s) === -1) out.push(s);
    });
    return out;
  }
  var CASE_FEED = ['رضاعة', 'اعتيادي', 'NPO', 'رايل'];
  var CASE_PHYSIO = ['صدر', 'صدر وعضلات'];

  /* صلاحيات إضافية تُمنح لعضو عادي من الطاقم: بيبقى ممرض عادي، وبس بتتفتح له شاشات محددة.
     الدور نفسه ما بيتغيّرش، فما بيطلعش من التوزيعة ولا من العدّ ولا بيتحوّل بيتُه للوحة القسم. */
  function hasPerm(k) { return !!(state.perms && state.perms[k] === true); }
  function canCases() { return state.role === 'head' || state.role === 'supervisor' || hasPerm('cases'); }
  function canDist() { return state.role === 'head' || state.role === 'supervisor' || hasPerm('distribution'); }

  function canEditCases() { return canCases(); }
  function caseListDef(k) {
    for (var i = 0; i < CASE_LISTS.length; i++) if (CASE_LISTS[i].key === k) return CASE_LISTS[i];
    return CASE_LISTS[0];
  }
  function activeCaseKey() { return state.caseTab === 'motawaseta' ? 'motawaseta' : 'markaza'; }
  function caseData() {
    var d = state.cases;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { markaza: [], motawaseta: [] };
    return d;
  }
  function casesOf(k) {
    var d = caseData();
    return Array.isArray(d[k]) ? d[k] : [];
  }
  function caseFind(room) {
    for (var i = 0; i < CASE_LISTS.length; i++) {
      var l = casesOf(CASE_LISTS[i].key);
      for (var j = 0; j < l.length; j++) {
        if (l[j] && String(l[j].room) === String(room)) return { key: CASE_LISTS[i].key, item: l[j] };
      }
    }
    return null;
  }
  function caseOf(room) { var f = caseFind(room); return f ? f.item : null; }
  function caseDate(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    return m ? (m[3] + '/' + m[2]) : esc(d || '');
  }

  function loadCases() {
    var host = $('#view-cases');
    if (state.casesLoaded) { renderCases(); return; }
    if (host && !state.casesPainted) {
      state.casesPainted = true;
      host.innerHTML = '<div class="card card-tight"><div class="empty-state">جارٍ تحميل الحالات…</div></div>';
    }
    if (state.casesBusy) return;
    state.casesBusy = true;
    db.collection('cases').doc('current').get().then(function (doc) {
      var data = { markaza: [], motawaseta: [] };
      if (doc.exists) {
        var parsed = null;
        try { parsed = JSON.parse(doc.data().json || 'null'); } catch (e) { parsed = null; }
        if (Array.isArray(parsed)) data.markaza = parsed;
        else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.markaza)) data.markaza = parsed.markaza;
          if (Array.isArray(parsed.motawaseta)) data.motawaseta = parsed.motawaseta;
        }
        state.casesBy = doc.data().updatedByName || '';
      }
      state.cases = data;
      state.casesLoaded = true;
      state.casesBusy = false;
      state.casesError = '';
      renderCases();
    }).catch(function (e) {
      state.casesBusy = false;
      state.casesLoaded = true;
      state.cases = caseData();
      state.casesError = 'تعذّر تحميل الحالات';
      if (window.console) console.error(e);
      renderCases();
    });
  }

  function caseChips(c) {
    var out = [];
    caseLinesOf(c).forEach(function (s) {
      out.push('<span class="cs-chip cs-line">' + esc(s) + '</span>');
    });
    [['samples', CASE_SAMPLES], ['imaging', CASE_IMAGING]].forEach(function (pair) {
      String(c[pair[0]] || '').split(/[,،]/).forEach(function (s) {
        s = s.trim();
        if (s) out.push('<span class="cs-chip cs-line">' + esc(s) + '</span>');
      });
    });
    if (c.feed) out.push('<span class="cs-chip cs-feed">' + esc(c.feed) + '</span>');
    if (c.physio) out.push('<span class="cs-chip cs-phy">' + esc(c.physio) + '</span>');
    return out.join('');
  }

  function renderCases() {
    var host = $('#view-cases');
    if (!host) return;
    state.casesPainted = true;
    var ed = canEditCases();
    var key = activeCaseKey();
    var def = caseListDef(key);
    var counts = {};
    CASE_LISTS.forEach(function (d) {
      var n = 0;
      var l = casesOf(d.key);
      d.rooms.forEach(function (r) {
        for (var i = 0; i < l.length; i++) if (l[i] && String(l[i].room) === r) { n++; break; }
      });
      counts[d.key] = n;
    });
    var head = '<div class="card card-tight cs-head">' +
      '<div class="chat-bar"><h2>الحالات</h2>' +
        '<button type="button" class="btn btn-ghost" style="min-height:32px;padding:0 11px;font-size:11.5px" data-action="cases-reload">تحديث</button>' +
      '</div>' +
      '<div class="small muted">' + (ed ? 'دوس على الغرفة لتعديل الحالة.' : 'حالات الغرف — للقراءة فقط.') +
        (state.casesBy ? ' آخر تعديل: ' + esc(state.casesBy) + '.' : '') + '</div>' +
      '</div>';
    var sw = '<div class="cs-tabs">' + CASE_LISTS.map(function (d) {
      return '<button type="button" class="cs-tab' + (d.key === key ? ' on' : '') + '" data-action="case-tab" data-key="' +
        d.key + '">' + esc(d.label) + '<b class="num">' + (counts[d.key] || 0) + '</b></button>';
    }).join('') + '</div>';
    var rows = def.rooms.map(function (r) {
      var c = caseOf(r);
      if (!c) {
        return '<div class="cs-row is-empty"' + (ed ? ' data-action="case-open" data-id="' + r + '"' : '') + '>' +
          '<span class="cs-room num">' + r + '</span><span class="cs-empty">فاضي</span></div>';
      }
      var bits = '';
      if (c.med) bits += '<span class="cs-chip cs-med">رقم ' + esc(c.med) + '</span>';
      if (c.age) bits += '<span class="cs-chip">' + esc(c.age) + '</span>';
      if (c.wt) bits += '<span class="cs-chip">' + esc(c.wt) + '</span>';
      return '<div class="cs-row"' + (ed ? ' data-action="case-open" data-id="' + r + '"' : '') + '>' +
        '<span class="cs-room num">' + r + '</span>' +
        '<span class="cs-body">' +
          '<span class="cs-top"><span class="cs-name">' + esc(c.name || '') + '</span>' +
            (c.date ? '<span class="cs-date num">' + caseDate(c.date) + '</span>' : '') + '</span>' +
          (c.dx ? '<span class="cs-dx">' + esc(c.dx) + '</span>' : '') +
          '<span class="cs-chips">' + bits + caseChips(c) + '</span>' +
        '</span></div>';
    }).join('');
    var err = state.casesError
      ? '<div class="card card-tight cs-err">' + esc(state.casesError) +
        ' <button type="button" class="btn btn-ghost" style="min-height:30px;padding:0 10px;font-size:11.5px" data-action="cases-reload">إعادة المحاولة</button></div>'
      : '';
    /* تجميعة الأجهزة في آخر القايمة: عدد الحالات لكل جهاز، من الحالات المحمّلة نفسها */
    var lineCounts = {}, anyLine = 0;
    casesOf(key).forEach(function (c) {
      if (!c) return;
      caseLinesOf(c).forEach(function (v) {
        if (CASE_LINES.indexOf(v) === -1) return;
        lineCounts[v] = (lineCounts[v] || 0) + 1; anyLine++;
      });
    });
    var sumChips = CASE_LINES.filter(function (v) { return lineCounts[v]; }).map(function (v) {
      return '<span class="cs-chip cs-line">' + esc(v) + ' <b class="num">' + lineCounts[v] + '</b></span>';
    }).join('');
    var sum = anyLine
      ? '<div class="card card-tight cs-sum">' +
          '<div class="sec-head"><span class="sec-title">تجميعة الأجهزة</span><span class="sec-note">' + counts[key] + ' حالة</span></div>' +
          '<div class="cs-chips">' + sumChips + '</div></div>'
      : '';
    host.innerHTML = head + sw + err + '<div class="cs-list">' + rows + '</div>' + sum;
  }

  function openCaseSheet(room) {
    if (!canEditCases()) return;
    var c = caseOf(room) || { room: room, name: '', med: '', dx: '', age: '', wt: '', date: '', lines: '', feed: '', physio: '' };
    state.caseDraft = {
      room: String(room), name: c.name || '', med: c.med || '', dx: c.dx || '', age: c.age || '', wt: c.wt || '',
      date: c.date || '', lines: caseLinesOf(c).join('، '), samples: c.samples || '', imaging: c.imaging || '',
      feed: c.feed || '', physio: c.physio || ''
    };
    renderCaseSheet();
  }

  function casePickRow(field, list) {
    var d = state.caseDraft || {};
    var linesVal = String(d.lines || '');
    return '<div class="cs-picks">' + list.map(function (v) {
      var on = caseMultiField(field) ? String(d[field] || '').indexOf(v) >= 0 : d[field] === v;
      return '<button type="button" class="cs-pick' + (on ? ' on' : '') + '" data-action="case-chip" data-type="' +
        field + '" data-key="' + esc(v) + '">' + esc(v) + '</button>';
    }).join('') + '</div>';
  }

  function renderCaseSheet() {
    var d = state.caseDraft;
    if (!d) return;
    openSheet(sheetHead('غرفة ' + esc(d.room), 'اسم الحالة والتشخيص والملاحظات') +
      (caseOf(d.room)
        ? '<div class="cs-mv-top"><button type="button" class="cs-pick cs-mv-btn" data-action="case-move-open" data-from="' + esc(d.room) + '">نقل لغرفة تانية</button></div>'
        : '') +
      '<label class="gate-lbl">اسم الحالة</label>' +
      '<input class="gate-in" id="csName" type="text" value="' + esc(d.name) + '">' +
      '<label class="gate-lbl">الرقم الطبي</label>' +
      '<input class="gate-in num" id="csMed" type="text" inputmode="numeric" value="' + esc(d.med) + '">' +
      '<label class="gate-lbl">التشخيص</label>' +
      '<textarea class="gate-in cs-ta" id="csDx" rows="2">' + esc(d.dx) + '</textarea>' +
      '<div class="cs-two">' +
        '<div><label class="gate-lbl">السن</label><input class="gate-in" id="csAge" type="text" value="' + esc(d.age) + '"></div>' +
        '<div><label class="gate-lbl">الوزن</label><input class="gate-in" id="csWt" type="text" value="' + esc(d.wt) + '"></div>' +
      '</div>' +
      '<label class="gate-lbl">تاريخ الدخول</label>' +
      '<input class="gate-in num" id="csDate" type="date" value="' + esc(d.date) + '">' +
      '<label class="gate-lbl">ملاحظات (خطوط وأجهزة)</label>' + casePickRow('lines', CASE_LINES) +
      '<input class="gate-in" id="csLines" type="text" value="' + esc(d.lines) + '" placeholder="كانيولا، CVL، انبوبة حنجرية…">' +
      '<label class="gate-lbl">تم سحب</label>' + casePickRow('samples', CASE_SAMPLES) +
      '<input class="gate-in" id="csSamples" type="text" value="' + esc(d.samples) + '" placeholder="مزرعة دم، مزرعة بصاق…">' +
      '<label class="gate-lbl">أشعة</label>' + casePickRow('imaging', CASE_IMAGING) +
      '<input class="gate-in" id="csImaging" type="text" value="' + esc(d.imaging) + '" placeholder="مقطعية صدر، رنين مخ…">' +
      '<label class="gate-lbl">التغذية</label>' + casePickRow('feed', CASE_FEED) +
      '<label class="gate-lbl">علاج طبيعي</label>' + casePickRow('physio', CASE_PHYSIO) +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:14px" data-action="case-save">حفظ</button>' +
      (caseOf(d.room) ? '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="case-clear" data-id="' + esc(d.room) + '">إفراغ الغرفة</button>' : ''));
    Object.keys(CASE_MULTI_INPUT).forEach(function (f) {
      var el = $(CASE_MULTI_INPUT[f]);
      if (el) el.addEventListener('input', function () { state.caseDraft[f] = this.value; syncCasePicks(); });
    });
  }

  function syncCasePicks() {
    var d = state.caseDraft;
    if (!d) return;
    $$('#sheet .cs-pick').forEach(function (b) {
      var f = b.getAttribute('data-type'), v = b.getAttribute('data-key') || '';
      var el = CASE_MULTI_INPUT[f] ? $(CASE_MULTI_INPUT[f]) : null;
      var cur = el ? el.value : String(d[f] || '');
      var on = caseMultiField(f) ? cur.indexOf(v) >= 0 : (d[f] === v);
      b.classList.toggle('on', on);
    });
  }

  function pickCaseChip(field, v) {
    var d = state.caseDraft;
    if (!d) return;
    if (caseMultiField(field)) {
      var li = $(CASE_MULTI_INPUT[field]);
      var cur = li ? li.value : String(d[field] || '');
      var parts = cur.split(/[,،]/).map(function (s) { return s.trim(); }).filter(Boolean);
      var at = parts.indexOf(v);
      if (at >= 0) parts.splice(at, 1); else parts.push(v);
      d[field] = parts.join('، ');
      if (li) li.value = d[field];
    } else {
      d[field] = (d[field] === v) ? '' : v;
    }
    syncCasePicks();
  }

  function caseEntryFromSheet(d) {
    function val(sel, fallback) { var el = $(sel); return el ? String(el.value || '').trim() : String(fallback || ''); }
    return {
      room: String(d.room),
      name: val('#csName', d.name),
      med: val('#csMed', d.med),
      dx: val('#csDx', d.dx),
      age: val('#csAge', d.age),
      wt: val('#csWt', d.wt),
      date: val('#csDate', d.date),
      lines: val('#csLines', d.lines),
      samples: val('#csSamples', d.samples),
      imaging: val('#csImaging', d.imaging),
      feed: d.feed || '',
      physio: d.physio || ''
    };
  }

  /* ما كُتب في الورقة ولم يُحفظ بعد يبقى في المسودة، فالنقل ينقل اللي على الشاشة */
  function syncCaseDraftFromSheet() {
    var d = state.caseDraft;
    if (!d || !$('#csName')) return d;
    var e = caseEntryFromSheet(d);
    d.name = e.name; d.med = e.med; d.dx = e.dx; d.age = e.age;
    d.wt = e.wt; d.date = e.date; d.lines = e.lines;
    return d;
  }

  function saveCase() {
    var d = state.caseDraft;
    if (!d) return;
    if (!canEditCases()) { toast('التعديل للمشرفات وإدارة التمريض'); return; }
    var entry = caseEntryFromSheet(d);
    var empty = !entry.name && !entry.med && !entry.dx && !entry.age && !entry.wt && !entry.lines && !entry.samples && !entry.imaging;
    var owner = caseFind(d.room);
    var key = owner ? owner.key : activeCaseKey();
    var list = casesOf(key).slice();
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].room) === entry.room) idx = i;
    if (empty) { if (idx >= 0) list.splice(idx, 1); }
    else if (idx >= 0) list[idx] = entry; else list.push(entry);
    list.sort(function (a, b) { return String(a.room).localeCompare(String(b.room)); });
    writeCases(key, list, empty ? 'تم إفراغ الغرفة' : 'تم حفظ الحالة');
  }

  function clearCase(room) {
    if (!canEditCases()) return;
    var owner = caseFind(room);
    var key = owner ? owner.key : activeCaseKey();
    var list = casesOf(key).filter(function (c) { return c && String(c.room) !== String(room); });
    writeCases(key, list, 'تم إفراغ الغرفة');
  }

  /* ---------- نقل حالة من غرفة لغرفة ----------
     غرفة واحدة تتحول لغرفة تانية بنفس البيانات، بدل الإفراغ وإعادة الكتابة.
     الكتابة واحدة على cases/current، بعد قراءة طازجة: جهاز قديم لا يمسح تعديل جهاز تاني. */
  function caseListKeyOfRoom(room) {
    var out = '';
    CASE_LISTS.forEach(function (d) { if (d.rooms.indexOf(String(room)) >= 0) out = d.key; });
    return out;
  }
  function caseSort(list) {
    return (list || []).slice().sort(function (a, b) { return String(a && a.room).localeCompare(String(b && b.room)); });
  }
  function caseMoveEntry(from) {
    var d = state.caseDraft;
    if (d && String(d.room) === String(from)) return caseEntryFromSheet(d);
    return caseOf(from) || null;
  }

  function openCaseMoveSheet(from) {
    if (!canEditCases()) return;
    from = String(from || '');
    if (!caseMoveEntry(from)) { toast('الغرفة فاضية — مفيش حاجة تتنقل'); return; }
    var groups = CASE_LISTS.map(function (def) {
      var rows = def.rooms.map(function (r) {
        var here = String(r) === from;
        var c = here ? null : caseOf(r);
        var title = here ? 'الحالة هنا' : (c ? (c.name || 'بدون اسم') : 'فاضي');
        var sub = (c && c.med) ? ('رقم ' + c.med) : '';
        return '<button type="button" class="pick-row' + (here ? ' dim' : '') + (c ? ' cs-mv-busy' : '') + '"' +
          (here ? ' disabled' : ' data-action="case-move-pick" data-from="' + esc(from) + '" data-to="' + esc(r) + '"') + '>' +
          '<span class="cs-room num">' + esc(r) + '</span>' +
          '<span class="pick-main"><span class="pick-t">' + esc(title) + '</span>' +
          (sub ? '<span class="pick-s">' + esc(sub) + '</span>' : '') + '</span>' +
          (c ? '<span class="cs-mv-x">مشغولة</span>' : '') +
          '</button>';
      }).join('');
      return '<div class="cs-mv-grp">' + esc(def.label) + '</div>' + rows;
    }).join('');
    openSheet(sheetHead('نقل الحالة', 'من غرفة ' + esc(from) + ' — اختار الغرفة الجديدة') +
      '<div class="small muted" style="margin-bottom:8px">الحالة بتتنقل بكل بياناتها، وغرفة ' + esc(from) + ' تفضل فاضية.</div>' +
      groups);
  }

  function caseMoveWarn(from, to, dest) {
    var live = caseMoveEntry(from) || {};
    var bits = [];
    if (live.name) bits.push(esc(live.name));
    if (live.med) bits.push('رقم ' + esc(live.med));
    var sum = bits.length ? bits.join(' · ') : 'حالة بدون اسم';
    openSheet(sheetHead('غرفة ' + esc(to) + ' فيها حالة', 'مش هنكتب فوقها من غير ما تقرر') +
      '<div class="cs-mv-warn">' +
        '<div class="cs-mv-warn-t">الغرفة ' + esc(to) + ' مشغولة</div>' +
        '<div class="cs-mv-warn-s">' + esc((dest && dest.name) || 'حالة بدون اسم') +
          ((dest && dest.med) ? ' · رقم ' + esc(dest.med) : '') + '</div>' +
      '</div>' +
      '<div class="small muted" style="margin:10px 0">لو كمّلت، بيانات الحالة اللي في ' + esc(to) + ' هتتشال وتتحل محلها ' + sum + '.</div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="case-move-go" data-from="' + esc(from) + '" data-to="' + esc(to) + '" data-force="1">استبدال حالة ' + esc(to) + '</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="case-move-open" data-from="' + esc(from) + '">اختار غرفة تانية</button>');
  }

  function caseMoveAsk(from, to) {
    if (!canEditCases()) return;
    from = String(from || ''); to = String(to || '');
    if (!from || !to || from === to) return;
    if (!caseListKeyOfRoom(to)) { toast('غرفة غير معروفة'); return; }
    var dest = caseOf(to);
    if (dest) { caseMoveWarn(from, to, dest); return; }
    var live = caseMoveEntry(from) || {};
    var bits = [];
    if (live.name) bits.push(esc(live.name));
    if (live.med) bits.push('رقم ' + esc(live.med));
    var sum = bits.length ? bits.join(' · ') : 'حالة بدون اسم';
    openSheet(sheetHead('نقل إلى غرفة ' + esc(to) + '؟', 'من غرفة ' + esc(from) + ' · ' + sum) +
      '<div class="small muted" style="margin-bottom:12px">بكل البيانات: الرقم الطبي والتشخيص والسن والوزن وتاريخ الدخول والخطوط والتغذية وعلاج طبيعي. وغرفة ' + esc(from) + ' تفضل فاضية.</div>' +
      '<button type="button" class="btn btn-primary btn-block" data-action="case-move-go" data-from="' + esc(from) + '" data-to="' + esc(to) + '">نقل إلى ' + esc(to) + '</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="case-move-open" data-from="' + esc(from) + '">رجوع</button>');
  }

  function doCaseMove(from, to, force) {
    if (!canEditCases()) { toast('النقل للمشرفات وإدارة التمريض'); return; }
    from = String(from || ''); to = String(to || '');
    if (!from || !to || from === to) return;
    var destKey = caseListKeyOfRoom(to);
    if (!destKey) { toast('غرفة غير معروفة'); return; }
    var entry = caseMoveEntry(from);
    if (!entry) { toast('مفيش حالة في ' + from); return; }
    db.collection('cases').doc('current').get().then(function (doc) {
      var fresh = parseCasesDoc(doc && doc.exists ? doc.data() : null);
      var srcKey = '';
      CASE_LISTS.forEach(function (def) {
        for (var i = 0; i < fresh[def.key].length; i++) {
          if (fresh[def.key][i] && String(fresh[def.key][i].room) === from) srcKey = def.key;
        }
      });
      if (!srcKey) { toast('الحالة مش موجودة في ' + from + ' — حد غيّرها، افتح التحديث'); return; }
      var busy = null;
      for (var j = 0; j < fresh[destKey].length; j++) {
        if (fresh[destKey][j] && String(fresh[destKey][j].room) === to) busy = fresh[destKey][j];
      }
      if (busy && !force) { caseMoveWarn(from, to, busy); return; }
      /* النقل نفسه بيتم جوه المعاملة على النسخة الطازجة */
      writeCasesData(function (cur) {
        var src = '';
        CASE_LISTS.forEach(function (def) {
          for (var i = 0; i < cur[def.key].length; i++) {
            if (cur[def.key][i] && String(cur[def.key][i].room) === from) src = def.key;
          }
        });
        if (!src) throw new Error('CASE_GONE');
        var nextPatch = {};
        var srcList = cur[src].filter(function (c) { return !(c && String(c.room) === from); });
        var destList = (destKey === src) ? srcList : cur[destKey].slice();
        destList = destList.filter(function (c) { return !(c && String(c.room) === to); });
        var moved = {};
        Object.keys(entry).forEach(function (k) { moved[k] = entry[k]; });
        moved.room = to;
        destList.push(moved);
        nextPatch[src] = caseSort(srcList);
        nextPatch[destKey] = caseSort(destList);
        return nextPatch;
      }, 'نُقلت الحالة من ' + from + ' إلى ' + to);
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر النقل — جرّب تاني');
    });
  }

  /* الحفظ في معاملة واحدة: نقرأ الوثيقة من جديد جوّه المعاملة، ونطبّق القايمة اللي
     اتغيّرت بس على النسخة الطازجة، ونكتبها. جهازان بيحفظوا في نفس الوقت ما بيمسحوش
     شغل بعض: كل واحد بيطبّق تعديله على آخر نسخة، مش على نسخة الذاكرة القديمة. */
  function writeCases(key, list, msg) {
    writeCasesData(function () {
      var patch = {};
      patch[key] = list;
      return patch;
    }, msg, key);
  }

  function parseCasesDoc(data) {
    var out = {};
    try {
      var parsed = JSON.parse((data && data.json) || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) out = parsed;
    } catch (e) { out = {}; }
    CASE_LISTS.forEach(function (d) { if (!Array.isArray(out[d.key])) out[d.key] = []; });
    return out;
  }

  function writeCasesData(patchOrFn, msg, focusKey) {
    var by = state.myName || '';
    if (!by) { try { var me = nurseById(state.me); by = (me && me.name) || ''; } catch (e) { } }
    var ref = db.collection('cases').doc('current');
    return db.runTransaction(function (tx) {
      return tx.get(ref).then(function (snap) {
        var cur = parseCasesDoc(snap && snap.exists ? snap.data() : null);
        var patch = (typeof patchOrFn === 'function') ? patchOrFn(cur) : patchOrFn;
        if (!patch) throw new Error('CASE_GONE');
        Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
        tx.set(ref, {
          json: JSON.stringify(cur),
          updatedAt: nowTs(),
          updatedBy: state.uid,
          updatedByName: by
        });
        return cur;
      });
    }).then(function (cur) {
      state.cases = cur;
      state.casesLoaded = true;
      state.casesError = '';
      state.casesBy = by;
      if (focusKey) state.caseTab = focusKey;
      closeSheet();
      renderCases();
      toast(msg);
    }).catch(function (e) {
      if (window.console) console.error(e);
      toast(e && e.message === 'CASE_GONE' ? 'الحالة مش موجودة دلوقتي — افتح التحديث' : 'تعذّر الحفظ — جرّب تاني');
    });
  }

  function render() {
    /* أي شهر خارج النافذة يُقرأ عند عرضه، أياً كانت الشاشة التي تعرضه */
    try {
      var _mi = monthInfo();
      if (_mi) ensureMonthLoaded(_mi.y, _mi.m, function () { render(); });
    } catch (e) { }
    try { syncTabs(); } catch (e) { }
    if (!state.me) return;

    $$('.tab').forEach(function (b) {
      var tabName = b.getAttribute('data-tab');
      var ok = true;
      if (tabName === 'admin') ok = state.role === 'head' || state.role === 'supervisor' || state.role === 'asup' || canDist();
      else if (tabName === 'staff') ok = state.role === 'head' || state.role === 'supervisor';
      b.hidden = !ok;
    });

    renderHeader();
    $$('.view').forEach(function (v) { v.hidden = true; });
    var view = $('#view-' + state.view);
    if (view) view.hidden = false;

    if (state.view === 'home') renderHome();
    if (state.view === 'calendar') renderCalendar();
    if (state.view === 'dist') loadDist();
    else if (state.view === 'dept') renderDept();
    else if (state.view === 'staff') renderStaff();
    else if (state.view === 'admin') { renderAdmin(); loadOverrideCount(); }
    else if (state.view === 'swap') renderSwap();
    else if (state.view === 'dist') { renderDist(); }
    else if (state.view === 'wish') renderWish();
    else if (state.view === 'pen') renderPen();
    else if (state.view === 'cases') loadCases();

    var tabView = state.view;
    if (tabView === 'calendar' || tabView === 'wish' || tabView === 'dept' || tabView === 'swap') tabView = 'home';
    if (tabView === 'staff') tabView = 'admin';
    $$('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === tabView;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (window.__moreActive) window.__moreActive(state.view);
  }

  /* ---------- التنبيهات ---------- */
  function notifTime(ts) {
    var d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
    if (!d || isNaN(d.getTime())) return 'الآن';
    var k = H.keyOf(d);
    var t = clock12Date(d);
    if (k === todayKey()) return t;
    return d.getDate() + '/' + (d.getMonth() + 1) + ' · ' + t;
  }
  function notifIcon(type) {
    return { shift: '📅', swap: '🔄', swap_answer: '✅', wish: '💭', wish_answer: '📝',
             penalty: '⚠️', dm: '✉️', lock: '🔒', chat: '💬' }[type] || '🔔';
  }
  function notifyUser(toUid, type, text, ref) {
    if (!toUid || toUid === state.uid) return;
    var me = nurseById(state.me);
    db.collection(NOTIFS).add({
      toUid: toUid, type: type, text: String(text || '').slice(0, 160), ref: ref || '',
      fromUid: state.uid, fromName: (me && me.name) || '', read: false, createdAt: nowTs()
    }).catch(function (e) { if (window.console) console.error(e); });
  }
  function notifyReviewers(type, text, ref) {
    (D.SUPERVISORS || []).forEach(function (n) { if (n.uid) notifyUser(n.uid, type, text, ref); });
    if (D.HEAD && D.HEAD.uid) notifyUser(D.HEAD.uid, type, text, ref);
  }
  function subscribeNotifs() {
    if (state.notifUnsub) { try { state.notifUnsub(); } catch (e) { } }
    state.notifUnsub = db.collection(NOTIFS).where('toUid', '==', state.uid).limit(200)
      .onSnapshot(function (snap) {
        var out = [];
        snap.forEach(function (d) { var v = d.data(); v.id = d.id; out.push(v); });
        out.sort(function (a, b) {
          return ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0);
        });
        state.notifs = out;
        state.notifUnread = out.filter(function (n) { return !n.read; }).length;
        renderHeader();
        if ($('#notifList')) { paintNotifs(); syncNotifSheet(); }
      }, function (e) { if (window.console) console.error(e); });
  }
  function paintNotifs() {
    var host = $('#notifList');
    if (!host) return;
    var list = state.notifs || [];
    if (!list.length) { host.innerHTML = '<div class="empty-state">لا توجد تنبيهات بعد.</div>'; return; }
    host.innerHTML = list.map(function (n) {
      return '<div class="notif-row' + (n.read ? '' : ' unread') + '">' +
        '<span class="notif-ico">' + notifIcon(n.type) + '</span>' +
        '<span class="notif-tx"><span class="notif-text">' + esc(n.text) + '</span>' +
        '<span class="notif-meta">' + esc(n.fromName || '') + ' · <span class="num">' + notifTime(n.createdAt) + '</span></span></span>' +
        (n.read ? '' : '<button type="button" class="notif-read" data-action="notif-read" data-id="' +
          esc(n.id) + '" aria-label="تعليم التنبيه كمقروء">تعليم كمقروء</button>') + '</div>';
    }).join('');
  }
  /* ---------- تصدير الشفتات إلى تقويم الهاتف ---------- */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function icsStamp(k, hh, mm, addDays) {
    var d = H.parseKey(k);
    if (addDays) d.setDate(d.getDate() + addDays);
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + 'T' + pad2(hh) + pad2(mm) + '00';
  }
  function exportMonths() {
    /* D.MONTHS يبدأ من ١٢ شهراً مضت، فـ [0] و[1] ليسا هذا الشهر والقادم.
       نأخذ فهرس الشهر الحالي ثم الشهر الذي بعده. */
    var i = (typeof D.currentMonthIndex === 'function') ? D.currentMonthIndex() : 0;
    var a = D.MONTHS[i], b = D.MONTHS[i + 1];
    return b ? [a, b] : [a];
  }
  function shiftTitle(s) {
    if (s && s.duty) return (s.type === 'day') ? 'إشراف شفت نهاري' : 'إشراف شفت ليلي';
    return (s.type === 'day') ? 'شفت نهاري' : 'شفت ليلي';
  }
  function myShiftsForExport() {
    var out = [];
    exportMonths().forEach(function (mi) {
      if (!mi) return;
      var n = H.daysInMonth(mi.y, mi.m);
      for (var d = 1; d <= n; d++) {
        var k = H.key(mi.y, mi.m, d);
        var t = myShiftOn(k, state.me);
        if (t) { out.push({ dateKey: k, type: t }); continue; }
        /* شفت الإشراف: المشرف ليس في مصفوفات الشفتات، شفته في dutyDay/dutyNight */
        var dt = dutyShiftOn(k, state.me);
        if (dt) out.push({ dateKey: k, type: dt, duty: true });
      }
    });
    return out;
  }
  function icsFor(leadHours) {
    var me = nurseById(state.me);
    var lead = Math.max(0, Math.min(48, parseInt(leadHours, 10) || 2));
    var lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Nurse Rota//Rota//AR','CALSCALE:GREGORIAN','METHOD:PUBLISH',
      'X-WR-CALNAME:شفتات ' + (me.name || ''),'X-WR-TIMEZONE:Africa/Cairo',
      'BEGIN:VTIMEZONE','TZID:Africa/Cairo',
      'BEGIN:STANDARD','DTSTART:19701030T000000','TZOFFSETFROM:+0300','TZOFFSETTO:+0200','TZNAME:EET','RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1TH','END:STANDARD',
      'BEGIN:DAYLIGHT','DTSTART:19700424T000000','TZOFFSETFROM:+0200','TZOFFSETTO:+0300','TZNAME:EEST','RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=-1FR','END:DAYLIGHT',
      'END:VTIMEZONE'];
    myShiftsForExport().forEach(function (s) {
      var sh = SH[s.type];
      var start = icsStamp(s.dateKey, parseInt(sh.start.slice(0, 2), 10), 0, 0);
      var end = icsStamp(s.dateKey, parseInt(sh.end.slice(0, 2), 10), 0, sh.overnight ? 1 : 0);
      lines.push('BEGIN:VEVENT',
        'UID:' + state.me + '-' + s.dateKey + '-' + s.type + (s.duty ? '-duty' : '') + '@nurse-rota-eg',
        'DTSTAMP:' + icsStamp(todayKey(), 12, 0, 0) + 'Z',
        'DTSTART;TZID=Africa/Cairo:' + start,
        'DTEND;TZID=Africa/Cairo:' + end,
        'SUMMARY:' + shiftTitle(s),
        'DESCRIPTION:عندنا شفت - ' + (D.DEPT || ''),
        'LOCATION:' + (D.DEPT || ''),
        'TRANSP:OPAQUE',
        'BEGIN:VALARM','ACTION:DISPLAY',
        'DESCRIPTION:' + (s.duty
          ? ((s.type === 'day' ? 'إشرافك على الشفت النهاري بعد ' : 'إشرافك على الشفت الليلي بعد '))
          : (s.type === 'day' ? 'شفتك النهاري بعد ' : 'شفتك الليلي بعد ')) + lead + ' ساعة',
        'TRIGGER:-PT' + lead + 'H','END:VALARM','END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }
  function downloadIcs() {
    var leadEl = $('#icsLead') || document.getElementById('calLeadInline');
    var lead = leadEl ? leadEl.value : '2';
    try { localStorage.setItem('wd_callead', lead); } catch (e) {}
    var text = icsFor(lead);
    try {
      var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'wardiyati-' + state.me + '.ics';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1500);
      try { localStorage.setItem('wd_calstamp_' + state.me, calStampNow()); } catch (e) {}
      toast('تم تجهيز ملف التقويم');
    } catch (e) { if (window.console) console.error(e); toast('تعذّر إنشاء الملف'); }
  }
  function nextShift() {
    var list = myShiftsForExport().filter(function (s) { return s.dateKey >= todayKey(); });
    return list.length ? list[0] : null;
  }
  function googleCalLink() {
    var s = nextShift();
    if (!s) { toast('لا يوجد شفت قادم'); return; }
    var sh = SH[s.type];
    var start = icsStamp(s.dateKey, parseInt(sh.start.slice(0, 2), 10), 0, 0);
    var end = icsStamp(s.dateKey, parseInt(sh.end.slice(0, 2), 10), 0, sh.overnight ? 1 : 0);
    var toUtc = function (v) {
      var y = +v.slice(0, 4), mo = +v.slice(4, 6) - 1, d = +v.slice(6, 8), h = +v.slice(9, 11);
      var local = new Date(y, mo, d, h, 0, 0);
      var utc = new Date(local.getTime() - local.getTimezoneOffset() * 60000);
      return utc.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    };
    var url = 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(shiftTitle(s)) +
      '&dates=' + toUtc(start) + '/' + toUtc(end) +
      '&details=' + encodeURIComponent(D.DEPT || '') +
      '&location=' + encodeURIComponent(D.DEPT || '');
    window.open(url, '_blank');
  }

  /* ---------- إشعارات الهاتف (OneSignal) ---------- */
  function isIOSDevice() {
    return /iP(hone|ad|od)/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isStandaloneApp() {
    return (window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  }
  function pushSupported() {
    return !!PUSH.appId && ('Notification' in window) && ('serviceWorker' in navigator) && ('PushManager' in window);
  }
  function pushStatusText() {
    if (!PUSH.appId) return 'غير مفعّلة';
    if (isIOSDevice() && !isStandaloneApp()) return 'على الآيفون: إضافة الموقع إلى الشاشة الرئيسية أولاً';
    if (!pushSupported()) return 'هذا المتصفح لا يدعم الإشعارات';
    if (Notification.permission === 'granted') return 'مفعّلة على هذا الجهاز';
    if (Notification.permission === 'denied') return 'مرفوضة من إعدادات المتصفح — الجرس يعمل';
    return 'غير مفعّلة بعد';
  }
  function openPushSheet() {
    var body;
    if (isIOSDevice() && !isStandaloneApp()) {
      body = '<p class="small" style="margin:0 0 10px">متصفح سفاري في تبويب عادي لا يستطيع طلب إذن الإشعارات على الآيفون. لتصل الإشعارات:</p>' +
        '<ol class="small" style="margin:0 0 12px;padding-inline-start:18px;line-height:1.9">' +
          '<li>فتح الموقع في سفاري.</li>' +
          '<li>الضغط على زر المشاركة (المربع مع السهم).</li>' +
          '<li>اختيار «إضافة إلى الشاشة الرئيسية».</li>' +
          '<li>فتح «شفتاتي» من الأيقونة على الشاشة الرئيسية.</li>' +
          '<li>من حسابي ← إشعارات الهاتف، اختيار «تفعيل الإشعارات».</li>' +
        '</ol>' +
        '<div class="small muted">يحتاج iOS 16.4 أو أحدث. وإلى أن يُفعَّل الإذن، الجرس في الأعلى يعرض كل الإشعارات داخل التطبيق.</div>';
    } else if (!pushSupported()) {
      body = '<p class="small muted" style="margin:0">هذا المتصفح لا يدعم الإشعارات. الجرس في الأعلى يعرض كل الإشعارات داخل التطبيق.</p>';
    } else if (Notification.permission === 'denied') {
      body = '<p class="small muted" style="margin:0">الإشعارات مرفوضة لهذا الموقع من إعدادات المتصفح. يمكنك إعادة السماح من إعدادات الموقع في المتصفح، وإلى ذلك الحين الجرس يعمل.</p>';
    } else if (Notification.permission === 'granted') {
      body = '<p class="small muted" style="margin:0">الإشعارات مفعّلة على هذا الجهاز.</p>';
    } else {
      body = '<p class="small" style="margin:0 0 12px">لتصل الإشعارات إلى هذا الجهاز حتى والتطبيق مغلق، يُضغط الزر ثم يُسمح بالإشعارات.</p>' +
        '<button type="button" class="btn btn-primary btn-block" data-action="push-enable">تفعيل الإشعارات</button>';
    }
    openSheet(sheetHead('إشعارات الهاتف', pushStatusText()) + body);
  }
  function loadOneSignal(cb) {
    if (window.OneSignal) { cb(window.OneSignal); return; }
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(function (OneSignal) { cb(OneSignal); });
    if (!window.__osScript) {
      var sc = document.createElement('script');
      sc.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
      sc.defer = true;
      document.head.appendChild(sc);
      window.__osScript = true;
    }
  }
  function savePushId(id) {
    if (!id || !state.uid) return;
    db.collection('users').doc(state.uid).update({ pushId: id }).catch(function (e) {
      if (window.console) console.error(e);
    });
  }
  function enablePush() {
    if (!pushSupported()) { toast('الإشعارات غير مدعومة على هذا المتصفح'); return; }
    loadOneSignal(function (OneSignal) {
      OneSignal.init({
        appId: PUSH.appId,
        serviceWorkerPath: '/OneSignalSDKWorker.js',
        notifyButton: { enable: false },
        allowLocalhostAsSecureOrigin: true
      }).then(function () {
        return OneSignal.Notifications.requestPermission();
      }).then(function (granted) {
        closeSheet();
        if (!granted) { toast('لم يُسمح بالإشعارات — الجرس يعمل'); return; }
        var id = OneSignal.User && OneSignal.User.PushSubscription && OneSignal.User.PushSubscription.id;
        savePushId(id);
        toast('تم تفعيل الإشعارات');
        render();
      }).catch(function (e) {
        if (window.console) console.error(e);
        toast('تعذّر تفعيل الإشعارات');
      });
    });
  }

  function openIcsSheet() {
    var icsList = myShiftsForExport();
    var count = icsList.length;
    var hasDuty = icsList.some(function (x) { return !!x.duty; });
    var cntText = count ? (count + (hasDuty ? ' شفت وإشراف في هذا الشهر والقادم' : ' شفت في هذا الشهر والقادم')) : 'لا شفتات في هذا الشهر والقادم';
    openSheet(sheetHead('تنبيه الشفتات على تقويم هاتفك', cntText) +
      '<p class="small" style="margin:0 0 10px">بنضيف شفتاتك لتقويم الموبايل مرة واحدة، والتنبيه يوصلك قبل كل شفت بالوقت اللي تختاره تحت. ده التنبيه المضمون — بيشتغل من غير نت ومن غير ما التطبيق يكون مفتوح.</p>' +
      '<p class="small muted" style="margin:0 0 10px">لو اتغيرت أي شفت، نزّل الملف تاني: بيحدّث نفس الشفتات بدل ما يكرّرها.</p>' +
      '<label class="gate-lbl">وقت التنبيه قبل الشفت</label>' +
      '<select class="gate-in" id="icsLead">' +
        '<option value="1">ساعة واحدة</option>' +
        '<option value="2" selected>ساعتان</option>' +
        '<option value="4">4 ساعات</option>' +
        '<option value="12">12 ساعة</option>' +
        '<option value="24">24 ساعة</option>' +
      '</select>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:10px" data-action="ics-download">تنزيل ملف الشفتات (.ics)</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="ics-google">إضافة الشفت القادمة إلى Google Calendar</button>');
  }

  function openNotifs() {
    openSheet(sheetHead('التنبيهات', state.notifUnread ? (state.notifUnread + ' غير مقروء') : 'كلها مقروءة') +
      '<div id="notifList" class="notif-list"></div>' +
      '<button type="button" class="btn btn-ghost btn-block" id="notifMarkAll" style="margin-top:10px" data-action="mark-all-read"></button>');
    paintNotifs();
    syncNotifSheet();
  }
  function syncNotifSheet() {
    var sub = $('#sheet .sheet-sub');
    if (sub) sub.textContent = state.notifUnread ? state.notifUnread + ' غير مقروء' : 'كلها مقروءة';
    var markAll = $('#notifMarkAll');
    if (markAll) {
      markAll.hidden = !state.notifUnread;
      markAll.textContent = 'تعليم الكل كمقروء (' + state.notifUnread + ')';
    }
  }
  function markNotifRead(id) {
    var notif = (state.notifs || []).filter(function (n) { return n.id === id && !n.read; })[0];
    if (!notif) return;
    db.collection(NOTIFS).doc(id).update({ read: true }).catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر تحديث التنبيه');
    });
  }
  function markNotifsRead() {
    var unread = (state.notifs || []).filter(function (n) { return !n.read; });
    if (!unread.length) return;
    var batch = db.batch();
    unread.forEach(function (n) { batch.update(db.collection(NOTIFS).doc(n.id), { read: true }); });
    batch.commit().catch(function (e) {
      if (window.console) console.error(e);
      toast('تعذّر تحديث التنبيهات');
    });
  }

  /* ---------- الجزاءات ---------- */
  var PEN_TYPES = {
    note: { label: 'لفت نظر', cls: 'p-note' },
    warning: { label: 'إنذار', cls: 'p-warn' },
    deduction: { label: 'خصم', cls: 'p-ded' }
  };
  function penLabel(t) { return (PEN_TYPES[t] || {}).label || t; }
  function penMonthKey(p) { return String(p.dateKey || '').slice(0, 7); }
  function penIsReviewer() { return state.role === 'head' || state.role === 'supervisor'; }
  function penCountFor(nurseId) {
    return (state.penalties || []).filter(function (p) {
      return p.nurseId === nurseId && p.status !== 'cancelled';
    }).length;
  }
  function penDate(ts) {
    var d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null);
    if (!d || isNaN(d.getTime())) return '';
    return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function penErr(msg) {
    var el = $('#penErr');
    if (!el) { toast(msg); return; }
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function subscribePenalties() {
    if (state.penUnsub) { try { state.penUnsub(); } catch (e) { } }
    var q = penIsReviewer()
      ? db.collection('penalties').orderBy('createdAt', 'desc').limit(500)
      : db.collection('penalties').where('nurseId', '==', state.me).limit(200);
    state.penUnsub = q.onSnapshot(function (snap) {
      var out = [];
      snap.forEach(function (d) { var v = d.data(); v.id = d.id; out.push(v); });
      out.sort(function (a, b) {
        if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
        return ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0);
      });
      state.penalties = out;
      if (state.view === 'pen') paintPenList();
      if (state.view === 'staff') renderStaff();
    }, function (e) { if (window.console) console.error(e); });
  }

  function renderPen() {
    var host = $('#view-pen');
    if (!host) return;
    var reviewer = penIsReviewer();
    if (!state.penBuilt) {
      state.penBuilt = true;
      host.innerHTML = '<div class="card card-tight" style="margin-bottom:10px">' +
        '<div class="chat-bar"><h2>' + (reviewer ? 'الجزاءات' : 'جزاءاتي') + '</h2>' +
        (reviewer ? '<button type="button" class="btn btn-primary" style="min-height:34px;padding:0 12px;font-size:12px" data-action="pen-new">تسجيل جزاء</button>' : '') +
        '</div>' +
        '<div class="small muted" style="margin-top:4px">' +
          (reviewer ? 'كل جزاء يُسجَّل باسم من سجّله ووقته، ويبقى في السجل حتى بعد إلغائه.' : 'الجزاءات المسجّلة عليك فقط.') +
        '</div>' +
        '<div id="penStats" class="pen-stats"></div>' +
        (reviewer ? '<div class="pen-filters">' +
          '<input class="f-in" id="penQ" type="search" placeholder="بحث بالاسم أو الكود" value="' + esc(state.penQ || '') + '">' +
          '<input class="f-in" id="penMonth" type="month" value="' + esc(state.penMonth || '') + '">' +
        '</div>' : '') +
        '</div>' +
        '<div id="penList" class="pen-list"></div>';
      var qi = $('#penQ'), mi2 = $('#penMonth');
      if (qi) qi.addEventListener('input', function () {
        state.penQ = this.value || '';
        paintPenList();
      });
      if (mi2) mi2.addEventListener('change', function () {
        state.penMonth = this.value || '';
        paintPenList();
      });
    }
    paintPenList();
  }

  function paintPenList() {
    var host = $('#penList');
    if (!host) return;
    var reviewer = penIsReviewer();
    var needle = (state.penQ || '').trim();
    var list = (state.penalties || []).filter(function (p) {
      if (!reviewer) return true;
      if (state.penMonth && penMonthKey(p) !== state.penMonth) return false;
      if (needle) {
        var n = nurseById(p.nurseId);
        if (n.name.indexOf(needle) === -1 && String(n.code || '').toLowerCase().indexOf(needle.toLowerCase()) === -1) return false;
      }
      return true;
    });
    var active = list.filter(function (p) { return p.status !== 'cancelled'; });
    var st = $('#penStats');
    if (st) {
      st.innerHTML = '<span>الجزاءات السارية <b class="num">' + active.length + '</b></span>' +
        (reviewer ? '<span>ملغاة <b class="num">' + (list.length - active.length) + '</b></span>' : '');
    }
    if (!list.length) {
      host.innerHTML = '<div class="empty-state">لا توجد جزاءات.</div>';
      return;
    }
    host.innerHTML = list.map(function (p) {
      var n = nurseById(p.nurseId);
      var cancelled = p.status === 'cancelled';
      return '<div class="pen-row' + (cancelled ? ' cancelled' : '') + '">' +
        '<div class="pen-top">' +
          '<span class="pen-type ' + ((PEN_TYPES[p.type] || {}).cls || '') + '">' + esc(penLabel(p.type)) + '</span>' +
          '<span class="pen-date num">' + esc(p.dateKey) + '</span>' +
          (cancelled ? '<span class="pen-cancel">ملغى</span>' : '') +
        '</div>' +
        (reviewer ? '<div class="pen-nurse">' + esc(n.name) + ' · <span class="num">' + esc(n.code || p.nurseId) + '</span></div>' : '') +
        '<div class="pen-reason">' + esc(p.reason || '') + '</div>' +
        ((p.hours || p.hours === 0) ? '<div class="pen-extra"><span>الساعات المخصومة <b class="num">' + (Number(p.hours) || 0) + '</b></span></div>' : '') +
        (p.type === 'deduction' && (p.days || p.amount)
          ? '<div class="pen-extra">' +
            (p.days ? '<span>الأيام <b class="num">' + p.days + '</b></span>' : '') +
            (p.amount ? '<span>المبلغ <b class="num">' + p.amount + '</b></span>' : '') +
            '</div>' : '') +
        '<div class="pen-meta">سجّلها ' + esc(p.createdByName || '') + ' · <span class="num">' + penDate(p.createdAt) + '</span>' +
          (p.updatedByName ? ' · آخر تعديل ' + esc(p.updatedByName) : '') + '</div>' +
        (cancelled && p.cancelledByName
          ? '<div class="pen-meta">أُلغي بواسطة ' + esc(p.cancelledByName) + ' · <span class="num">' + penDate(p.cancelledAt) + '</span></div>' : '') +
        (reviewer && !cancelled
          ? '<div class="pen-actions">' +
            '<button type="button" class="btn btn-ghost" style="min-height:32px;padding:0 12px;font-size:12px" data-action="pen-edit" data-id="' + p.id + '">تعديل</button>' +
            '<button type="button" class="btn btn-ghost" style="min-height:32px;padding:0 12px;font-size:12px" data-action="pen-cancel" data-id="' + p.id + '">إلغاء الجزاء</button>' +
            '</div>' : '') +
        '</div>';
    }).join('');
  }

  function openPenSheet(id, nurseId) {
    if (!penIsReviewer()) { toast('تسجيل الجزاء لفريق الإشراف وإدارة التمريض'); return; }
    var p = id ? (state.penalties || []).filter(function (x) { return x.id === id; })[0] : null;
    state.penDraft = p
      ? { id: p.id, nurseId: p.nurseId, type: p.type, dateKey: p.dateKey, reason: p.reason || '', days: p.days || '', amount: p.amount || '', hours: (p.hours === 0 || p.hours) ? p.hours : '' }
      : { id: null, nurseId: nurseId || '', type: 'note', dateKey: todayKey(), reason: '', days: '', amount: '', hours: '' };
    renderPenSheet();
  }

  function renderPenSheet() {
    var d = state.penDraft;
    if (!d) return;
    var people = (D.STAFF || []).filter(function (n) { return n.role !== 'head'; });
    var opts = people.map(function (n) {
      return '<option value="' + esc(n.id) + '"' + (d.nurseId === n.id ? ' selected' : '') + '>' +
        esc(n.name) + ' · ' + esc(n.code || n.id) + '</option>';
    }).join('');
    openSheet(sheetHead(d.id ? 'تعديل جزاء' : 'تسجيل جزاء',
        d.id ? 'يُحفظ التعديل في سجل التدقيق' : 'يُسجَّل اسمك ووقت التسجيل') +
      '<label class="gate-lbl">عضو الطاقم</label>' +
      '<select class="gate-in" id="penNurse"' + (d.id ? ' disabled' : '') + '>' + opts + '</select>' +
      '<label class="gate-lbl">النوع</label>' +
      '<div class="wish-opts">' + ['note', 'warning', 'deduction'].map(function (t) {
        return '<button type="button" class="wish-opt' + (d.type === t ? ' on' : '') + '" data-action="pen-type" data-type="' + t + '">' + penLabel(t) + '</button>';
      }).join('') + '</div>' +
      '<label class="gate-lbl">التاريخ</label>' +
      '<input class="gate-in num" id="penDate" type="date" value="' + esc(d.dateKey) + '">' +
      '<label class="gate-lbl">السبب</label>' +
      '<textarea class="note" id="penReason" rows="3">' + esc(d.reason) + '</textarea>' +
      '<label class="gate-lbl">الساعات المخصومة</label>' +
      '<input class="gate-in num" id="penHours" type="number" min="0" step="0.5" value="' + esc((d.hours === 0 || d.hours) ? d.hours : '') + '" placeholder="0">' +
      (d.type === 'deduction' ? '<div class="pen-fields">' +
        '<div><label class="gate-lbl">عدد الأيام</label><input class="gate-in num" id="penDays" type="number" min="0" step="1" value="' + esc(d.days) + '"></div>' +
        '<div><label class="gate-lbl">المبلغ</label><input class="gate-in num" id="penAmount" type="number" min="0" step="1" value="' + esc(d.amount) + '"></div>' +
      '</div>' : '') +
      '<div class="gate-err" id="penErr" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-block" style="margin-top:10px" data-action="pen-save">' +
        (d.id ? 'حفظ التعديل' : 'تسجيل الجزاء') + '</button>');
  }

  function pickPenType(t) {
    if (!state.penDraft) return;
    state.penDraft.type = t;
    var r = $('#penReason'), dt = $('#penDate'), dv = $('#penDays'), am = $('#penAmount');
    if (r) state.penDraft.reason = r.value;
    if (dt) state.penDraft.dateKey = dt.value;
    if (dv) state.penDraft.days = dv.value;
    if (am) state.penDraft.amount = am.value;
    var hr = $('#penHours'); if (hr) state.penDraft.hours = hr.value;
    renderPenSheet();
  }

  function savePen() {
    var d = state.penDraft;
    if (!d) return;
    var sel = $('#penNurse'), dateEl = $('#penDate'), reasonEl = $('#penReason');
    var nurseId = d.id ? d.nurseId : (sel ? sel.value : '');
    var dateKey = (dateEl && dateEl.value) || todayKey();
    var reason = ((reasonEl && reasonEl.value) || '').trim();
    var daysEl = $('#penDays'), amtEl = $('#penAmount');
    var days = daysEl && daysEl.value !== '' ? Number(daysEl.value) : null;
    var amount = amtEl && amtEl.value !== '' ? Number(amtEl.value) : null;
    var hoursEl = $('#penHours');
    var hours = hoursEl && hoursEl.value !== '' ? Number(hoursEl.value) : null;
    if (hours === null || isNaN(hours) || hours < 0) { penErr('يُرجى كتابة عدد الساعات المخصومة'); return; }
    if (!nurseId) { penErr('يُرجى اختيار عضو الطاقم'); return; }
    if (reason.length < 3) { penErr('يُرجى كتابة سبب الجزاء'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) { penErr('يُرجى اختيار التاريخ'); return; }
    var me = nurseById(state.me);
    var btn = $('[data-action="pen-save"]');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    var failed = function (e) {
      if (window.console) console.error(e);
      if (btn) { btn.disabled = false; btn.textContent = d.id ? 'حفظ التعديل' : 'تسجيل الجزاء'; }
      penErr('تعذّر الحفظ — يُرجى إعادة المحاولة');
    };
    var hist = firebase.firestore.FieldValue.arrayUnion({
      at: new Date().toISOString(), by: state.uid, byName: me.name || '', action: d.id ? 'تعديل' : 'تسجيل'
    });
    if (d.id) {
      db.collection('penalties').doc(d.id).update({
        type: d.type,
        dateKey: dateKey,
        reason: reason,
        hours: hours,
        days: d.type === 'deduction' ? days : null,
        amount: d.type === 'deduction' ? amount : null,
        updatedAt: nowTs(),
        updatedBy: state.uid,
        updatedByName: me.name || '',
        history: hist
      }).then(function () { closeSheet(); toast('تم حفظ التعديل'); }).catch(failed);
    } else {
      var n = nurseById(nurseId);
      db.collection('penalties').add({
        nurseId: nurseId,
        nurseName: n.name || '',
        type: d.type,
        dateKey: dateKey,
        reason: reason,
        hours: hours,
        days: d.type === 'deduction' ? days : null,
        amount: d.type === 'deduction' ? amount : null,
        status: 'active',
        createdAt: nowTs(),
        createdBy: state.uid,
        createdByName: me.name || '',
        history: [{
          at: new Date().toISOString(), by: state.uid, byName: me.name || '', action: 'تسجيل'
        }]
      }).then(function () {
        if (n && n.uid) notifyUser(n.uid, 'penalty', 'سُجّل جزاء جديد · ' + penLabel(d.type), dateKey);
        closeSheet(); toast('تم تسجيل الجزاء');
      }).catch(failed);
    }
  }

  function askCancelPen(id) {
    var p = (state.penalties || []).filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    openSheet(sheetHead('إلغاء الجزاء', 'يبقى السجل مع علامة «ملغى»') +
      '<div class="small muted" style="margin-bottom:10px">' + esc(penLabel(p.type)) + ' · <span class="num">' + esc(p.dateKey) + '</span> · ' + esc(nurseById(p.nurseId).name) + '</div>' +
      '<div class="note" style="margin-bottom:10px">' + esc(p.reason || '') + '</div>' +
      '<button type="button" class="btn btn-danger btn-block" data-action="pen-cancel-yes" data-id="' + id + '">تأكيد الإلغاء</button>' +
      '<button type="button" class="btn btn-ghost btn-block" style="margin-top:8px" data-action="close-sheet">رجوع</button>');
  }

  function cancelPen(id) {
    var me = nurseById(state.me);
    db.collection('penalties').doc(id).update({
      status: 'cancelled',
      cancelledAt: nowTs(),
      cancelledBy: state.uid,
      cancelledByName: me.name || '',
      history: firebase.firestore.FieldValue.arrayUnion({
        at: new Date().toISOString(), by: state.uid, byName: me.name || '', action: 'إلغاء'
      })
    }).then(function () {
      closeSheet();
      toast('تم إلغاء الجزاء — السجل محفوظ');
    }).catch(function (e) {
      if (window.console) console.error(e);
      closeSheet();
      toast('تعذّر إلغاء الجزاء');
    });
  }

  /* ---------- بوابة الدخول ---------- */
  function gateMsg(msg) {
    var el = $('#loginErr');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function showGate() {
    state.me = null;
    state.ready = false;
    if (state.penUnsub) { try { state.penUnsub(); } catch (e) { } state.penUnsub = null; }
    state.penalties = []; state.penBuilt = false; state.penDraft = null;
    state.notifs = []; state.notifUnread = 0;
    if (state.notifUnsub) { try { state.notifUnsub(); } catch (e) { } state.notifUnsub = null; }
    if ($('#passPanel')) { $('#passPanel').hidden = true; }
    if ($('#loginPanel')) { $('#loginPanel').hidden = false; }
    gateMsg('');
    $('#gate').hidden = false;
    $('#appHeader').hidden = true;
    $('#main').hidden = true;
    $('#appNav').hidden = true;
  }

  function passErr(msg) {
    var el = $('#passErr');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  var subscribed = false;

  function openPassPanel(isFirst) {
    $('#loginPanel').hidden = true;
    $('#passPanel').hidden = false;
    $('#passCancel').hidden = !!isFirst;
    $('#passHint').textContent = isFirst
      ? 'أول دخول: كلمة المرور المستلمة مؤقتة، ويجب اختيار كلمة مرور خاصة الآن للمتابعة.'
      : 'اختيار كلمة مرور جديدة للحساب.';
    $('#newPass').value = '';
    $('#newPass2').value = '';
    passErr('');
    $('#gate').hidden = false;
    $('#appHeader').hidden = true;
    $('#main').hidden = true;
    $('#appNav').hidden = true;
    setTimeout(function () { $('#newPass').focus(); }, 50);
  }

  function closePassPanel() {
    $('#passPanel').hidden = true;
    $('#loginPanel').hidden = false;
    passErr('');
    if (auth.currentUser) showApp();
  }

  $('#passForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p1 = $('#newPass').value || '';
    var p2 = $('#newPass2').value || '';
    if (p1.length < 8) { passErr('كلمة المرور يجب أن تكون 8 أحرف على الأقل'); return; }
    if (p1 !== p2) { passErr('كلمتا المرور غير متطابقتين'); return; }
    var u = auth.currentUser;
    if (!u) { passErr('انتهت الجلسة. يُرجى تسجيل الدخول من جديد.'); return; }
    var btn = $('#passBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الحفظ…';
    passErr('');
    u.updatePassword(p1).then(function () {
      return db.collection(USERS).doc(u.uid).update({ mustChangePassword: false });
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'حفظ كلمة المرور';
      $('#passPanel').hidden = true;
      $('#loginPanel').hidden = false;
      return db.collection(USERS).doc(u.uid).get();
    }).then(function (snap) {
      if (snap.exists) finishAuth(snap.data());
      else showGate();
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = 'حفظ كلمة المرور';
      var msg = 'تعذّر تغيير كلمة المرور. يُرجى إعادة المحاولة.';
      if (e && e.code === 'auth/weak-password') msg = 'كلمة المرور ضعيفة. استخدام 8 أحرف أو أكثر.';
      else if (e && e.code === 'auth/requires-recent-login') msg = 'انتهت صلاحية الجلسة. يُرجى تسجيل الدخول من جديد ثم إعادة المحاولة.';
      passErr(msg);
    });
  });

  $('#passCancel').addEventListener('click', closePassPanel);

  /* التثبيت على الشاشة الرئيسية */
  var installEvt = null, installBarDone = false;
  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    } catch (e) { return false; }
  }
  function installOff() { try { return localStorage.getItem('wd_install_off') === '1'; } catch (e) { return false; } }
  function hideInstallBar(save) {
    var el = $('#installBar');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    if (save) { try { localStorage.setItem('wd_install_off', '1'); } catch (e) { } }
  }
  function showInstallBar() {
    if (installBarDone || isStandalone() || installOff() || $('#installBar')) return;
    if (!state.role) return;
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent || '');
    var txt = installEvt
      ? 'ثبّت «عندنا شفت» على شاشتك الرئيسية عشان تفتحها بضغطة.'
      : (ios ? 'للتثبيت من سفاري: زر المشاركة ← «إضافة إلى الشاشة الرئيسية».'
             : 'للتثبيت: قائمة المتصفح ← «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».');
    var el = document.createElement('div');
    el.className = 'install-bar';
    el.id = 'installBar';
    el.innerHTML = '<div class="ib-txt">' + txt + '</div>' +
      (installEvt ? '<button type="button" class="ib-btn" id="ibGo">تثبيت</button>' : '') +
      '<button type="button" class="ib-x" id="ibX" aria-label="إغلاق">✕</button>';
    document.body.appendChild(el);
    var go = $('#ibGo');
    if (go) go.addEventListener('click', function () {
      var ev = installEvt; installEvt = null;
      hideInstallBar(false);
      if (ev && ev.prompt) { try { ev.prompt(); } catch (err) { } }
    });
    var x = $('#ibX');
    if (x) x.addEventListener('click', function () { hideInstallBar(true); });
    installBarDone = true;
  }
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvt = e;
    showInstallBar();
  });
  window.addEventListener('appinstalled', function () { hideInstallBar(true); });

  /* لون شريط الحالة يتبع سمة التطبيق الفعلية (فاتح/داكن) لا سمة النظام */
  function syncThemeColor() {
    var dark = document.documentElement.getAttribute('data-theme') !== 'light';
    var c = dark ? '#0b1428' : '#f2f6fd';
    var ms = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < ms.length; i++) ms[i].setAttribute('content', c);
  }
  syncThemeColor();
  (function () {
    var _st = window.__setTheme;
    if (_st) window.__setTheme = function (v) { _st(v); syncThemeColor(); };
  })();

  function showApp() {
    $('#gate').hidden = true;
    $('#appHeader').hidden = false;
    $('#main').hidden = false;
    $('#appNav').hidden = false;
    setTimeout(showInstallBar, 4000);
  }

  /* الكود قد يكون قد غُيّر من شاشة الفريق، فنقرأ الجدول أولاً */
  /* الكود متسامح: يقبل n001 و N001 و n1 و 1، ويزيل المسافات والرموز، ويحوّل الأرقام العربية */
  function normalizeCode(raw) {
    var s = String(raw || '').trim().toLowerCase();
    s = s.replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); });
    s = s.replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
    s = s.replace(/\s+/g, '');
    s = s.replace(/[^a-z0-9@._-]/g, '');
    return s;
  }

  function codeCandidates(code) {
    var out = [code];
    var m = code.match(/^([a-z]*)([0-9]{1,3})$/);
    if (m) {
      var letters = m[1];
      var padded = ('00' + m[2]).slice(-3);
      if (letters) out.push(letters + padded);
      else { out.push('n' + padded); out.push('s' + padded); out.push(padded); }
    }
    return out.filter(function (v, i) { return out.indexOf(v) === i; });
  }

  function resolveEmail(code) {
    if (code.indexOf('@') !== -1) return Promise.resolve(code);
    var cands = codeCandidates(code);
    function tryAt(i) {
      if (i >= cands.length) return Promise.resolve(cands[0] + '@rota.local');
      return db.collection('codes').doc(cands[i]).get().then(function (snap) {
        var v = snap.exists ? snap.data() : null;
        if (v && v.email) return v.email;
        return tryAt(i + 1);
      }).catch(function () { return tryAt(i + 1); });
    }
    return tryAt(0);
  }

  /* ---------- بوابة الدخول: تحية متغيرة وعلامة تتبع الوقت ---------- */
  var GREET = {
    morning: [
      'صباح الفل — يوم تمام',
      'صباح الخير — الشفت منوّر',
      'صباح السكر — والشفت في انتظارك',
      'صباح الورد — ربنا يسهّل'
    ],
    noon: [
      'نهار سعيد — يا رب يوم هادي',
      'أهلاً — الشفت على أحسن حال',
      'نهار فل — نفس عميق قبل البداية',
      'يوم خفيف إن شاء الله'
    ],
    evening: [
      'مساء الخير — التعب مردود',
      'مساء الفل — يوم ورا يوم',
      'مساء الورد — الشفت بقى أهو',
      'مساء الهنا — ربنا يعين'
    ],
    night: [
      'سهرة طيبة — ربنا مع الجميع',
      'سهرة طويلة — خير إن شاء الله',
      'بالليل كده الدنيا هادية، يلا بينا',
      'سهرة خفيفة إن شاء الله'
    ]
  };

  function greetSlot(h) {
    if (h >= 5 && h < 12) return 'morning';
    if (h >= 12 && h < 17) return 'noon';
    if (h >= 17 && h < 22) return 'evening';
    return 'night';
  }

  var GATE_SCENE_KEY = 'ws_gate_scene';

  function gateHourScene(h) { return (h >= 6 && h < 19) ? 'day' : 'night'; }

  function gateSceneNow() {
    var force = '';
    try { force = window.sessionStorage.getItem(GATE_SCENE_KEY) || ''; } catch (e) {}
    try {
      var m = /[?&]scene=(day|night)/.exec(window.location.search || '');
      if (m) force = m[1];
    } catch (e) {}
    if (force === 'day' || force === 'night') return force;
    return gateHourScene(new Date().getHours());
  }

  function greetSlotFor(scene) {
    var h = new Date().getHours();
    if (scene === 'day') return (h >= 5 && h < 12) ? 'morning' : 'noon';
    return (h >= 17 && h < 22) ? 'evening' : 'night';
  }

  function applyGateScene(scene) {
    var gate = $('#gate');
    if (gate) {
      gate.classList.toggle('is-day', scene === 'day');
      gate.classList.toggle('is-night', scene !== 'day');
    }
    var mk = $('#gateMark');
    if (mk) {
      mk.classList.toggle('is-day', scene === 'day');
      mk.classList.toggle('is-night', scene !== 'day');
    }
    var btn = $('#gateSceneBtn');
    if (btn) {
      btn.setAttribute('aria-label', scene === 'day' ? 'الوضع الليلي' : 'وضع النهار');
      btn.setAttribute('title', scene === 'day' ? 'الوضع الليلي' : 'وضع النهار');
    }

    var list = GREET[greetSlotFor(scene)] || GREET.morning;
    var last = '';
    try { last = window.localStorage.getItem('ws_greet_last') || ''; } catch (e) {}
    var pick = list[Math.floor(Math.random() * list.length)];
    for (var i = 0; i < 6 && pick === last && list.length > 1; i++) {
      pick = list[Math.floor(Math.random() * list.length)];
    }
    try { window.localStorage.setItem('ws_greet_last', pick); } catch (e) {}
    var el = $('#gateHello');
    if (el) el.textContent = pick;
  }

  function paintGate() {
    var scene = gateSceneNow();
    applyGateScene(scene);

    var btn = $('#gateSceneBtn');
    if (btn && !btn.__wired) {
      btn.__wired = true;
      btn.addEventListener('click', function () {
        var next = $('#gate') && $('#gate').classList.contains('is-day') ? 'night' : 'day';
        try { window.sessionStorage.setItem(GATE_SCENE_KEY, next); } catch (e) {}
        applyGateScene(next);
      });
    }

    gateLightMotion();
  }

  /* الضوء يتبع المؤشر بهدوء، ويميل ناحية الحقل عند التركيز */
  function gateLightMotion() {
    var gate = $('#gate');
    if (!gate || gate.__light) return;
    gate.__light = true;

    var reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    if (reduce) return;

    var tx = 50, ty = 9, cx = 50, cy = 9, raf = null;
    function tick() {
      cx += (tx - cx) * 0.07;
      cy += (ty - cy) * 0.07;
      gate.style.setProperty('--gx', cx.toFixed(2) + '%');
      gate.style.setProperty('--gy', cy.toFixed(2) + '%');
      gate.style.setProperty('--gy2', (cy + 8).toFixed(2) + '%');
      if (Math.abs(tx - cx) > 0.05 || Math.abs(ty - cy) > 0.05) raf = window.requestAnimationFrame(tick);
      else raf = null;
    }
    function kick() { if (!raf) raf = window.requestAnimationFrame(tick); }

    gate.addEventListener('pointermove', function (e) {
      var r = gate.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var px = (e.clientX - r.left) / r.width;
      var py = (e.clientY - r.top) / r.height;
      tx = 50 + (px - 0.5) * 12;
      ty = 9 + Math.max(0, Math.min(1, py)) * 7;
      kick();
    }, { passive: true });

    gate.addEventListener('focusin', function (e) {
      var f = e.target && e.target.closest ? e.target.closest('.gate-field') : null;
      if (!f) return;
      var r = gate.getBoundingClientRect(), fr = f.getBoundingClientRect();
      if (!r.width) return;
      tx = 50 + (((fr.left + fr.width / 2) - r.left) / r.width - 0.5) * 12;
      ty = 9 + Math.max(0, Math.min(1, ((fr.top + fr.height / 2) - r.top) / r.height)) * 7;
      kick();
    }, true);
  }

  try { paintGate(); } catch (e) {}
  window.addEventListener('resize', function () { try { paintGate(); } catch (e) {} });
  $('#loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var code = normalizeCode($('#loginCode').value);
    var pass = $('#loginPass').value || '';
    if (!code || !pass) return;
    var btn = $('#loginBtn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الدخول…';
    gateMsg('');
    applyPersistence().then(function () {
      return resolveEmail(code);
    }).then(function (email) {
      return auth.signInWithEmailAndPassword(email, pass);
    }).then(function () {
      $('#loginPass').value = '';
      btn.disabled = false;
      btn.textContent = 'دخول';
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = 'دخول';
      var msg = 'كود أو كلمة مرور غير صحيحة. يُرجى التحقق من الكود أولاً، وإن لم يكن واضحاً فمراجعته مع الإشراف.';
      if (e && e.code === 'auth/too-many-requests') msg = 'محاولات كثيرة. الانتظار قليلاً ثم إعادة المحاولة.';
      else if (e && e.code === 'auth/network-request-failed') msg = 'لا يوجد اتصال بالإنترنت.';
      else if (e && e.code === 'auth/user-not-found') msg = 'هذا الكود غير مسجّل. يُرجى مراجعة إدارة التمريض.';
      gateMsg(msg);
    });
  });

  /* ---------- تحميل البيانات ---------- */
  var wishSub = { role: null, unsub: null };
  function subscribeWishes() {
    if (!state.uid) return;
    if (wishSub.unsub && wishSub.role === state.role) return;
    if (wishSub.unsub) { try { wishSub.unsub(); } catch (e) { } wishSub.unsub = null; }
    wishSub.role = state.role;
    var reviewer = (state.role === 'head' || state.role === 'supervisor');
    /* المراجعة تطلب المعلّق فقط (كانت ٥٠٠ وثيقة في كل فتح)؛ وأرشيف الشهر
       يُقرأ مرة واحدة عند فتح شاشة الرغبات. */
    var wq = reviewer
      ? db.collection('wishes').where('status', '==', 'pending').limit(200)
      : db.collection('wishes').where('uid', '==', state.uid).limit(200);
    wishSub.unsub = wq.onSnapshot(function (snap) {
      var out = [];
      snap.forEach(function (doc) { var v = doc.data(); v.id = doc.id; out.push(v); });
      out.sort(function (x, y) { var a1 = (x.createdAt && x.createdAt.toMillis) ? x.createdAt.toMillis() : 0; var b1 = (y.createdAt && y.createdAt.toMillis) ? y.createdAt.toMillis() : 0; return b1 - a1; });
      var pend = out.filter(function (w) { return w.status === 'pending'; }).length;
      if (state.wishSeen === undefined) state.wishSeen = pend;
      else if (pend > state.wishSeen && state.role !== 'nurse') notifyNewWish();
      state.wishSeen = pend;
      state.wishes = out;
      render();
    }, function (e) { if (window.console) console.error(e); });
  }

  var daysSub = { unsub: null, from: '' };
  function daysRange() {
    var mi = monthInfo(), mdays = monthDays();
    var from = H.key(mi.y, mi.m, 1);
    var end = H.parseKey(H.key(mi.y, mi.m, mdays));
    end.setDate(end.getDate() + 7);
    var to = H.key(end.getFullYear(), end.getMonth() + 1, end.getDate());
    return { from: from, to: to };
  }
  function onDaysSnap(snap) {
    var A = {}, S = {}, drafts = [];
    snap.forEach(function (doc) {
      var v = doc.data();
      A[doc.id] = { supervisor: v.supervisor || '', dutyDay: v.dutyDay || '', dutyNight: v.dutyNight || '' };
      ORDER.forEach(function (t) { A[doc.id][t] = v[t] || []; });
      S[doc.id] = v.status || 'published';
      if (S[doc.id] === 'draft') drafts.push(doc.id);
    });
    if (state.pinnedDays) {
      Object.keys(state.pinnedDays).forEach(function (k) { if (!A[k]) A[k] = state.pinnedDays[k]; });
    }
    state.assignments = A;
    state.dayStatus = S;
    state.drafts = drafts;
    state.daysFromCache = !!(snap.metadata && snap.metadata.fromCache);
    if (!state.daysFromCache) {
      state.liveSeen = true;
      try { localStorage.setItem('wd_last_live', String(Date.now())); } catch (e) { }
      state.daysCachedAt = null;
      state.staleErr = false;
      state.stampShow = false;
      state.authDead = false;
      state.netDown = false;
      state.srvDown = false;
      if (state.stampTimer) { clearTimeout(state.stampTimer); state.stampTimer = null; }
    } else {
      state.daysCachedAt = state.daysCachedAt || (function () {
        try { var v = parseInt(localStorage.getItem('wd_last_live') || '0', 10); return v || Date.now(); }
        catch (e) { return Date.now(); }
      })();
      /* وصول البيانات من الكاش في أول ثانية أو ثانيتين عادي في كل فتح سليم،
         فلا نرفع الختم فوراً: ننتظر ٩ ثوانٍ، وإن وصلت نسخة حيّة قبلها يُلغى المؤقّت. */
      if (!state.stampTimer && !state.stampShow) {
        state.stampTimer = setTimeout(function () {
          state.stampTimer = null;
          if (state.daysFromCache || state.staleErr) { state.stampShow = true; try { probeNet(); } catch (x) { } paintCacheStamp(); }
        }, 9000);
      }
    }
    state.ready = true;
    loadWallet();
    paintCacheStamp();
    render();
  }
  function subscribeDays(force) {
    var r = daysRange();
    if (!force && daysSub.unsub && daysSub.from === r.from) return;
    if (daysSub.unsub) { try { daysSub.unsub(); } catch (e) { } }
    daysSub.from = r.from;
    daysSub.unsub = db.collection(DAYS)
      .where(firebase.firestore.FieldPath.documentId(), '>=', r.from)
      .where(firebase.firestore.FieldPath.documentId(), '<=', r.to)
      .orderBy(firebase.firestore.FieldPath.documentId())
      .onSnapshot(onDaysSnap, function (e) { subFailed(e, 'days'); });
  }

  function applyStaffSnap(snap) {
    var head = null, list = [], sups = [], assist = [], asups = [];
    snap.forEach(function (doc) {
      var v = doc.data();
      v.id = doc.id;
      v.name = neutralName(v.name, v.code || v.id);
      if (v.role === 'head') head = v;
      else if (v.role === 'supervisor') sups.push(v);
      else if (v.role === 'assistant') assist.push(v);
      else if (v.role === 'asup') asups.push(v);
      else list.push(v);
    });
    list.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    sups.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    if (!head) head = { id: 'head', name: 'إدارة التمريض', job: 'إدارة التمريض', role: 'head' };
    D.setStaff(head, list, sups);
    D.setAssistants(assist, asups);
    state.assistants = assist;
    state.staff = list;
    state.supervisors = sups;
    render();
    /* مزامنة رغبات المساعدين المقبولة عند فتح التطبيق نفسه (لا عند فتح التوزيعة):
       الشهر الحالي والشهر القادم — مرة واحدة لكل شهر لكل جهاز. */
    if (state.role === 'head' || state.role === 'supervisor') {
      var n0 = new Date();
      syncAssistWishes(monthKeyOf(n0.getFullYear(), n0.getMonth() + 1));
      var n1 = new Date(n0.getFullYear(), n0.getMonth() + 1, 1);
      syncAssistWishes(monthKeyOf(n1.getFullYear(), n1.getMonth() + 1));
    }
  }

  var staffLive = false, staffAppliedVer = null;
  function staffStampGet() { try { return localStorage.getItem('wd.staffVer2') || ''; } catch (e) { return ''; } }
  function staffStampSet(v) { try { localStorage.setItem('wd.staffVer2', String(v || '')); } catch (e) { } }
  function staffAtGet() { try { return parseInt(localStorage.getItem('wd.staffAt2') || '0', 10) || 0; } catch (e) { return 0; } }
  function staffAtSet() { try { localStorage.setItem('wd.staffAt2', String(Date.now())); } catch (e) { } }
  /* عدد الطاقم في آخر قراءة حيّة كاملة: يُستخدم للتحقق من اكتمال النسخة المحفوظة */
  function staffCountGet() { try { return parseInt(localStorage.getItem('wd.staffCount2') || '0', 10) || 0; } catch (e) { return 0; } }
  function staffCountSet(n) { try { localStorage.setItem('wd.staffCount2', String(n || 0)); } catch (e) { } }
  /* v231-reads: نسخة الطاقم في ذاكرة الجهاز خلف نفس ختم staffVer.
     كاش Firestore وحده لا يكفي: في التصفح الخاص أو بعد إخلاء التخزين يُقرأ
     الطاقم كاملاً (١٢٢ وثيقة) في كل فتح. */
  function staffRowsGet() {
    try {
      var o = JSON.parse(localStorage.getItem('wd.staffRows') || 'null');
      if (!o || !o.ver || !o.rows || !o.rows.length) return null;
      return o;
    } catch (e) { return null; }
  }
  function staffRowsSet(ver, rows) {
    try { localStorage.setItem('wd.staffRows', JSON.stringify({ ver: String(ver), at: Date.now(), rows: rows })); } catch (e) { }
  }
  function snapFromRows(rows) {
    var arr = rows.map(function (r) {
      return { id: r.id, exists: true, data: function () { return Object.assign({}, r); } };
    });
    arr.docs = arr; arr.size = arr.length; arr.empty = !arr.length;
    arr.metadata = { fromCache: true };
    arr.forEach = function (fn) { Array.prototype.forEach.call(arr, fn); };
    return arr;
  }
  function staffLiveStart() {
    if (staffLive) return;
    staffLive = true;
    db.collection(STAFF).onSnapshot(function (snap) {
      applyStaffSnap(snap);
      /* لقطة من ذاكرة الجهاز ليست قائمة كاملة: تُعرض ولا تُختم ولا يُتعلَّم منها عدد.
         سابقاً كان عددها يُحفظ كعدد مرجعي، فصارت الجزئية هي «الصحيحة» وبقيت ٧ أيام. */
      var complete = !(snap && snap.metadata && snap.metadata.fromCache);
      if (complete) {
        staffCountSet(snap && snap.size ? snap.size : 0);
        var ver = state.staffVer ? String(state.staffVer) : '';
        if (ver) {
          staffAppliedVer = ver; staffStampSet(ver); staffAtSet();
          var rows = [];
          try { snap.forEach(function (d) { var v = d.data(); v.id = d.id; rows.push(v); }); } catch (x) { rows = []; }
          if (rows.length) staffRowsSet(ver, rows);
        }
      }
    }, function (e) {
      /* لا نُبقي staffLive عالقاً: بدونه لا تُعاد المحاولة أبداً */
      staffLive = false;
      subFailed(e, 'staff');
      setTimeout(function () { try { if (!staffLive) ensureStaff(true); } catch (x) { } }, 4000);
    });
  }
  function ensureStaff(forceLive) {
    var ver = state.staffVer ? String(state.staffVer) : '';
    if (staffLive) return;
    if (forceLive) { staffLiveStart(); return; }
    if (!ver) return;
    if (staffAppliedVer === ver) return;
    var fresh = (Date.now() - staffAtGet()) < 7 * 24 * 3600 * 1000;
    if (fresh && staffStampGet() === ver) {
      /* النسخة المحلية أولاً: صفر قراءات، ولا تعتمد على كاش Firestore */
      var saved = staffRowsGet();
      if (saved && saved.ver === ver && saved.rows.length) {
        try { applyStaffSnap(snapFromRows(saved.rows)); staffAppliedVer = ver; return; } catch (e) { }
      }
      try {
        db.collection(STAFF).get({ source: 'cache' }).then(function (snap) {
          /* نعرض ما في الكاش فوراً — ولو ناقصاً — بدل شاشة بلا أسماء،
             ثم نقرأ من الشبكة إلا إذا طابق عدده آخر قائمة حيّة كاملة. */
          if (snap && snap.size) applyStaffSnap(snap);
          var want = staffCountGet();
          if (snap && snap.size && want && snap.size === want) { staffAppliedVer = ver; }
          else { staffLiveStart(); }
        }).catch(function () { staffLiveStart(); });
        return;
      } catch (e) { }
    }
    staffLiveStart();
  }
  /* يُنادى بعد كل تعديل على الطاقم: يجعل بقية الأجهزة تُعيد القراءة مرة واحدة */
  function bumpStaffVer() {
    if (state.role !== 'head') return;
    try { db.collection('settings').doc('dept').set({ staffVer: Date.now() }, { merge: true }).catch(function () { }); } catch (e) { }
  }

  /* ---------- أقفال الأيام: نافذة الشهر + ختم إصدار ----------
     كانت كل الأقفال تُقرأ في كل فتح: وثيقة لكل يوم من أيام القاعدة، بلا حد.
     صارت تُقرأ لنافذة الشهر المعروض فقط، وتُحفظ في ذاكرة الجهاز خلف ختم
     lockVer في settings/dept، فلا قراءة في الفتح العادي. */
  var locksLive = false, locksAppliedVer = null;
  function lockVerGet() { try { return localStorage.getItem('wd.lockVer') || ''; } catch (e) { return ''; } }
  function lockVerSet(v) { try { localStorage.setItem('wd.lockVer', String(v || '')); } catch (e) { } }
  function locksCacheGet() {
    try {
      var raw = localStorage.getItem('wd.locks2');
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (!o || !o.from || !o.to || !o.L) return null;
      return o;
    } catch (e) { return null; }
  }
  function locksCacheSet(from, to, L, ver) {
    try { localStorage.setItem('wd.locks2', JSON.stringify({ from: from, to: to, ver: ver, L: L || {} })); } catch (e) { }
  }
  function bumpLockVer() {
    try {
      state.lockVer = Date.now();
      db.collection('settings').doc('dept').set({ lockVer: state.lockVer }, { merge: true }).catch(function () { });
    } catch (e) { }
  }
  function locksLiveStart() {
    if (locksLive) return;
    locksLive = true;
    var r = daysRange();
    db.collection('dayLocks')
      .where(firebase.firestore.FieldPath.documentId(), '>=', r.from)
      .where(firebase.firestore.FieldPath.documentId(), '<=', r.to)
      .onSnapshot(function (snap) {
        var L = {};
        snap.forEach(function (doc) { L[doc.id] = doc.data(); });
        state.locks = L;
        var complete = !(snap && snap.metadata && snap.metadata.fromCache);
        if (complete) {
          var ver = state.lockVer ? String(state.lockVer) : '';
          locksAppliedVer = ver;
          locksCacheSet(r.from, r.to, L, ver);
          if (ver) lockVerSet(ver);
          backfillLocks();
        }
        render();
      }, function (e) {
        locksLive = false;
        if (window.console) console.error(e);
        setTimeout(function () { try { if (!locksLive) locksLiveStart(); } catch (x) { } }, 8000);
      });
  }
  function ensureLocks(force) {
    if (locksLive) return;
    if (force) { locksLiveStart(); return; }
    var ver = state.lockVer ? String(state.lockVer) : '';
    var c = locksCacheGet();
    var r = daysRange();
    var sameWindow = !!(c && c.from === r.from && c.to === r.to);
    if (sameWindow) {
      state.locks = c.L || {};
      /* القفل التلقائي للماضي يبقى يعمل من النسخة المحفوظة وحدها */
      if (state.role === 'head') { try { backfillLocks(); } catch (e) { } }
      if (String(c.ver || '') === ver) { locksAppliedVer = ver; return; }
    }
    locksLiveStart();
  }

  function subscribeAll() {
    /* قائمة الطاقم: ١٢٢ وثيقة كانت تُقرأ من الشبكة في كل فتح. صارت تُقرأ من ذاكرة
       الجهاز (Firestore persistence) ما دام ختم الإصدار staffVer في settings/dept كما هو،
       ويُقرأ من الشبكة فقط عند تغيّر الختم (إضافة/تعديل عضو) أو كل ٧ أيام كأمان. */
    ensureStaff();
    setTimeout(function () { if (!staffLive && staffAppliedVer === null) { ensureStaff(true); } }, 3000);


    /* نافذة الشفتات: الشهر المعروض + الأسبوع اللي بعده، وتُعاد عند تغيير الشهر.
       بلا حدّ كان كل جهاز يقرأ كل يوم في القاعدة عند كل فتح. */
    subscribeDays();

    ensureLocks();

        subscribeWishes();


    function handleSwaps(out) {
      var pendingMine = out.filter(function (s) {
        return s.status === 'pending' && s.targetId === state.me;
      }).length;
      if (state.pendingSeen === undefined) state.pendingSeen = pendingMine;
      else if (pendingMine > state.pendingSeen) notifyNewSwap();
      state.pendingSeen = pendingMine;
      state.swaps = out;
      render();
    }

    if (state.role === 'head' || state.role === 'supervisor') {
      db.collection(SWAPS).orderBy('createdAt', 'desc').limit(300).onSnapshot(function (snap) {
        var out = [];
        snap.forEach(function (doc) { var v = doc.data(); v.id = doc.id; out.push(v); });
        handleSwaps(out);
      }, function (e) { if (window.console) console.error(e); });
    } else {
      var accA = [], accB = [];
      var mergeSwaps = function () {
        var seen = {}, list = [];
        accA.concat(accB).forEach(function (s) {
          if (!seen[s.id]) { seen[s.id] = 1; list.push(s); }
        });
        list.sort(function (x, y) {
          return (((y.createdAt && y.createdAt.seconds) || 0) - ((x.createdAt && x.createdAt.seconds) || 0));
        });
        handleSwaps(list);
      };
      db.collection(SWAPS).where('requesterUid', '==', state.uid).onSnapshot(function (snap) {
        accA = []; snap.forEach(function (doc) { var v = doc.data(); v.id = doc.id; accA.push(v); });
        mergeSwaps();
      }, function (e) { if (window.console) console.error(e); });
      db.collection(SWAPS).where('targetUid', '==', state.uid).onSnapshot(function (snap) {
        accB = []; snap.forEach(function (doc) { var v = doc.data(); v.id = doc.id; accB.push(v); });
        mergeSwaps();
      }, function (e) { if (window.console) console.error(e); });
    }
  }

  function cacheProfile(uid, prof) {
    try { localStorage.setItem('wd_profile', JSON.stringify({ uid: uid, prof: prof })); } catch (e) { }
  }
  function cachedProfile(uid) {
    try {
      var c = JSON.parse(localStorage.getItem('wd_profile') || 'null');
      return (c && c.uid === uid) ? c.prof : null;
    } catch (e) { return null; }
  }

  function finishAuth(prof) {
    state.perms = (prof && prof.perms && typeof prof.perms === 'object') ? prof.perms : {};
    state.me = prof.nurseId;
    state.myName = prof.name || '';
    state.role = prof.role === 'head' ? 'head'
      : (prof.role === 'supervisor' ? 'supervisor'
      : (prof.role === 'assistant' ? 'assistant'
      : (prof.role === 'asup' ? 'asup' : 'nurse')));
    state.view = 'home';
    showApp();
    loadDeptSettings();
    if (!subscribed) { subscribed = true; subscribeAll(); }
    subscribeWishes();
    subscribePenalties();
    subscribeNotifs();
    subscribeAssistMonth();
    startPresence();
    render();
    checkProfileGate();
    cacheProfile(state.uid, prof);
  }

  /* تحميل ملف الحساب بعد الدخول.
     لا نسجّل الخروج إلا إذا أكّد الخادم أن الملف غير موجود. أي خطأ عابر (شبكة، أو قراءة
     قبل جاهزية الجلسة) يُعاد ثلاث مرات، لأن تسجيل الخروج عليه كان يُخرج المستخدمة من
     حسابها عند كل فتح للتطبيق. */
  /* حالة العرض تخصّ المستخدمة الحالية: لا تُورَّث من حساب إلى آخر في نفس التبويب */
  function resetPerUserState() {
    state.view = 'home';
    state.monthIdx = (D.currentMonthIndex ? D.currentMonthIndex() : 0);
    state.adminDay = null; state.adminQ = ''; state.staffQ = '';
    state.wishTab = 'review'; state.wishOpen = {}; state.wishDraft = null;
    state.notifs = []; state.notifUnread = 0;
    state.penalties = []; state.penBuilt = false; state.penQ = ''; state.penMonth = ''; state.penDraft = null;
    state.swaps = []; state.wishes = []; state.wishArch = {}; state.staff = [];
    state.painted = false;
    state.pinnedDays = null; state.loadedMonths = null;
    YEARSTATS = { y: 0, months: {}, missing: [], ready: false, busy: false };
  }

  function startApp(user, attempt) {
    attempt = attempt || 0;
    if (state.uid !== user.uid) resetPerUserState();
    state.uid = user.uid;
    state.email = user.email || '';
    /* رسم فوري من الملف المخزَّن: لا ننتظر قراءة Firestore لفتح الشاشة */
    var _cached = cachedProfile(user.uid);
    if (_cached && !state.painted) { state.painted = true; finishAuth(_cached); }
    db.collection(USERS).doc(user.uid).get().then(function (snap) {
      if (!snap.exists) {
        var err = new Error('no-profile');
        throw err;
      }
      var prof = snap.data();
      state.profile = prof;
      if (prof.mustChangePassword) { openPassPanel(true); return; }
      finishAuth(prof);
    }).catch(function (e) {
      if (window.console) console.error(e);
      if (e && e.message === 'no-profile') {
        auth.signOut();
        gateMsg('هذا الحساب غير مرتبط بعضو في القسم. يُرجى مراجعة إدارة التمريض.');
        return;
      }
      if (attempt < 3) {
        setTimeout(function () { startApp(user, attempt + 1); }, 400 * (attempt + 1));
        return;
      }
      gateMsg('تعذّر تحميل بيانات الحساب. يُرجى التحقق من الاتصال وإعادة فتح التطبيق.');
    });
  }

  function loadDeptName() {
    db.collection('settings').doc('dept').onSnapshot(function (snap) {
      var d = snap.exists ? (snap.data() || {}) : {};
      if (d.name) { D.setDept(d.name); }
      applyDept();
      state.staffVer = d.staffVer || 0;
      state.lockVer = d.lockVer || 0;
      ensureStaff();
      ensureLocks();
    }, function () { });
  }

  function wantPersist() {
    try { return localStorage.getItem('nurseRota.keep') !== 'off'; } catch (e) { return true; }
  }
  function applyPersistence() {
    var mode = wantPersist() ? firebase.auth.Auth.Persistence.LOCAL : firebase.auth.Auth.Persistence.SESSION;
    return auth.setPersistence(mode).catch(function () { });
  }
  function initFirebase() {
    firebase.initializeApp(window.FIREBASE_CONFIG);
    auth = firebase.auth();
    db = firebase.firestore();
    try { rtdb = firebase.database(); } catch (e) { rtdb = null; }
    /* التخزين المحلي: يسمح بفتح التطبيق بلا شبكة على العنبر */
    try {
      db.enablePersistence({ synchronizeTabs: true }).catch(function () {
        try { db.enablePersistence().catch(function () { }); } catch (e) { }
      });
    } catch (e) { }
    applyPersistence();
    auth.onAuthStateChanged(function (user) {
      if (user) { startApp(user); } else { subscribed = false; showGate(); }
    });
  }

  showGate();
  initFirebase();
  (function () {
    var box = $('#keepLogin');
    if (!box) return;
    try { box.checked = localStorage.getItem('nurseRota.keep') !== 'off'; } catch (e) { box.checked = true; }
    box.addEventListener('change', function () {
      try { localStorage.setItem('nurseRota.keep', box.checked ? 'on' : 'off'); } catch (e) { }
      applyPersistence();
    });
  })();
  setTimeout(loadDeptName, 400);
})();
