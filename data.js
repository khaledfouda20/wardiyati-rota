/* ثوابت الورديات وأدوات التاريخ.
   بيانات القسم (أعضاء الطاقم والتوزيع والطلبات) تُقرأ من قاعدة البيانات، وليس من هذا الملف. */
(function () {
  'use strict';

  var SHIFTS = {
    day:       { key: 'day',       label: 'Long',  short: '‎L', start: '09:00', end: '21:00', hours: 12, overnight: false },
    morning:   { key: 'morning',   label: 'Morning', short: '‎M', start: '07:00', end: '13:00', hours: 6,  overnight: false },
    afternoon: { key: 'afternoon', label: 'After', short: '‎A', start: '13:00', end: '19:00', hours: 6,  overnight: false },
    night:     { key: 'night',     label: 'Night',   short: '‎N', start: '21:00', end: '09:00', hours: 12, overnight: true }
  };
  var ORDER = ['day', 'morning', 'afternoon', 'night'];

  /* اسم القسم: يُقرأ من الإعدادات ويمكن لإدارة التمريض تعديله */
  var _dept = 'قسم التمريض';
  function setDept(n) { if (n) _dept = n; }

  /* التوزيع الحالي بيانات تجريبية. يُطفأ هذا العلم عند اعتماد الأسماء والتوزيع الحقيقي. */
  var DEMO = false;

  /* الحد الأدنى للتغطية في كل وردية (قابل للتعديل من الإدارة لاحقاً) */
  var REQUIREMENT = { day: 15, night: 15, morning: 0, afternoon: 0 };

  /* ---------- أدوات ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function key(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function keyOf(date) { return key(date.getFullYear(), date.getMonth() + 1, date.getDate()); }
  function parseKey(k) {
    var p = k.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function shiftKey(k, delta) {
    var d = parseKey(k);
    d.setDate(d.getDate() + delta);
    return keyOf(d);
  }
  function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }
  function emptyDay() { return { day: [], morning: [], afternoon: [], night: [] }; }

  /* لا يوجد أي قيد على الإسناد: أي عضو في أي وردية في أي يوم، والتكرار مسموح.
     التكرار يُعلَّم على الشاشة (×2) لكنه لا يُمنع. */
  function canTake(assignments, nurseId, dateKey, type, vacating) {
    return true;
  }

  /* ---------- الكوادر: تُملأ من قاعدة البيانات بعد الدخول ---------- */
  var _head = { id: 'head', name: 'إدارة التمريض', job: 'إدارة التمريض', role: 'head' };
  var _staff = [];
  var _sups = [];

  function setStaff(head, list, sups) {
    if (head) _head = head;
    _staff = list || [];
    _sups = sups || [];
  }

  /* ---------- الأشهر المعروضة: ستة أشهر تبدأ من الشهر الحالي ---------- */
  var _months = null;
  /* 12 شهراً للخلف و6 للأمام: بلا الماضي لا يمكن السؤال «مين شغّل العيد اللي فات» */
  function buildMonths() {
    var out = [], now = new Date();
    for (var i = -12; i < 6; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      out.push({ y: d.getFullYear(), m: d.getMonth() + 1 });
    }
    return out;
  }
  function currentMonthIndex() {
    var now = new Date(), ms = buildMonths();
    for (var i = 0; i < ms.length; i++) {
      if (ms[i].y === now.getFullYear() && ms[i].m === now.getMonth() + 1) return i;
    }
    return 0;
  }

  /* الأعياد الرسمية الثابتة في مصر (تاريخ ميلادي ثابت).
     الأعياد الدينية المتغيّرة لا تُحسب هنا حتى تُضاف قائمتها المعتمدة من القسم. */
  var FIXED_HOLIDAYS = [
    { md: '01-07', name: 'عيد الميلاد المجيد' },
    { md: '01-25', name: 'عيد الثورة' },
    { md: '04-25', name: 'تحرير سيناء' },
    { md: '05-01', name: 'عيد العمال' },
    { md: '06-30', name: 'ثورة 30 يونيو' },
    { md: '07-23', name: 'عيد الثورة' },
    { md: '10-06', name: 'عيد القوات المسلحة' }
  ];


  /* ---------- حدود الورديات والإعدادات: تُقرأ من قاعدة البيانات ---------- */
  var MAXPER = { day: 15, night: 15 };

  /* ساعات الراحة المطلوبة بين ورديتين. صفر = بدون تحقق إطلاقاً
     (Long بعد Night، ونهاري مع Night في نفس اليوم، مسموحان). */
  var _rest = 0, _maxNights = 0, _maxWeek = 0;
  function setRest(n) { if (n !== undefined && n !== null && n !== '') _rest = +n || 0; }
  /* صفر = التحقق مغلق. القيم الافتراضية صفر: لا تنبيهات عند الإسناد. */
  function setMaxNights(n) { if (n !== undefined && n !== null && n !== '') _maxNights = +n || 0; }
  function setMaxWeek(n) { if (n !== undefined && n !== null && n !== '') _maxWeek = +n || 0; }
  function setShifts(cfg) {
    if (!cfg) return;
    Object.keys(cfg).forEach(function (k) {
      if (!SHIFTS[k]) return;
      var c = cfg[k] || {};
      if (c.label) SHIFTS[k].label = c.label;
      if (c.short) SHIFTS[k].short = c.short;
      if (c.start) SHIFTS[k].start = c.start;
      if (c.end) SHIFTS[k].end = c.end;
      if (c.start && c.end) {
        var a = c.start.split(':'), b = c.end.split(':');
        var s1 = (+a[0]) * 60 + (+a[1]), e1 = (+b[0]) * 60 + (+b[1]);
        var mins = e1 - s1; if (mins <= 0) mins += 1440;
        SHIFTS[k].hours = Math.round(mins / 6) / 10;
        SHIFTS[k].overnight = e1 <= s1;
      }
    });
  }
  function setLimits(min, max) {
    if (min) {
      if (+min.day) REQUIREMENT.day = +min.day;
      if (+min.night) REQUIREMENT.night = +min.night;
      if (+min.morning) REQUIREMENT.morning = +min.morning;
      if (+min.afternoon) REQUIREMENT.afternoon = +min.afternoon;
    }
    if (max) {
      if (+max.day) MAXPER.day = +max.day;
      if (+max.night) MAXPER.night = +max.night;
    }
  }

  window.ROTA_DATA = {
    SHIFTS: SHIFTS,
    DEMO: DEMO,
    ORDER: ORDER,
    REQUIREMENT: REQUIREMENT,
    MAXPER: MAXPER,
    setShifts: setShifts,
    setLimits: setLimits,
    setRest: setRest,
    setMaxNights: setMaxNights,
    setMaxWeek: setMaxWeek,
    get REST() { return _rest; },
    get MAXNIGHTS() { return _maxNights; },
    get MAXWEEK() { return _maxWeek; },
    helpers: {
      pad: pad,
      key: key,
      keyOf: keyOf,
      parseKey: parseKey,
      shiftKey: shiftKey,
      daysInMonth: daysInMonth,
      emptyDay: emptyDay,
      canTake: canTake
    },
    setStaff: setStaff,
    setDept: setDept,
    get DEPT() { return _dept; },
    get HEAD() { return _head; },
    get STAFF() { return _staff; },
    get SUPERVISORS() { return _sups; },
    get MONTHS() { return _months || (_months = buildMonths()); },
    currentMonthIndex: currentMonthIndex,
    FIXED_HOLIDAYS: FIXED_HOLIDAYS,
    get TODAY() {
      var n = new Date();
      return { y: n.getFullYear(), m: n.getMonth() + 1, d: n.getDate() };
    }
  };
})();
