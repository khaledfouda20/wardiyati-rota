#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""يطبّق تعديلين مستقلّين على نسخة التطبيق: كلمة «شفت» بدل «وردية»، وساعة ١٢.
مستقلّ تماماً عن شغل الأقسام (depts/departments) — لا يلمس أي سطر منه.
الاستخدام: python3 tools/wording-clock.py /path/to/app-root
آمن للتشغيل أكثر من مرة (لا يكرّر الإضافة)."""
import io
import os
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'

WORDING = [
    ('الوردية', 'الشفت'),
    ('ورديتها', 'شفتها'),
    ('ورديتين', 'شفتين'),
    ('ورديتك', 'شفتك'),
    ('ورديات', 'شفتات'),
    ('وردية', 'شفت'),
]

HELPER = """  /* الساعة بصيغة ١٢: بعد ١٢ تبقى ١ ظهراً، لا ١٣ */
  function t12(hhmm) {
    var p = String(hhmm == null ? '' : hhmm).split(':');
    if (p.length < 2) return String(hhmm == null ? '' : hhmm);
    var h = parseInt(p[0], 10);
    if (isNaN(h)) return String(hhmm);
    var m = p[1].slice(0, 2);
    var pm = h >= 12;
    var h2 = h % 12; if (h2 === 0) h2 = 12;
    return h2 + ':' + m + ' ' + (pm ? 'م' : 'ص');
  }
  function d12(d) {
    return t12(H.pad(d.getHours()) + ':' + H.pad(d.getMinutes()));
  }
  function nurseById(id) {"""

CLOCK = [
    ("return s.start + ' – ' + s.end;", "return t12(s.start) + ' – ' + t12(s.end);"),
    ("SH[t].start + '–' + SH[t].end", "t12(SH[t].start) + '–' + t12(SH[t].end)"),
    ("('0' + t2.getHours()).slice(-2) + ':' + ('0' + t2.getMinutes()).slice(-2)", "d12(t2)"),
    ("p(d.getHours()) + ':' + p(d.getMinutes())", "d12(d)"),
    ("var hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);", "var hh = d12(d);"),
    ("H.pad(d.getHours()) + ':' + H.pad(d.getMinutes())", "d12(d)"),
]


def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()


def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)


def main():
    changed = []
    for name in ['app.js', 'index.html', 'data.js', 'styles.css']:
        p = os.path.join(ROOT, name)
        if not os.path.exists(p):
            continue
        s = read(p)
        o = s
        for a, b in WORDING:
            s = s.replace(a, b)
        if s != o:
            write(p, s)
            changed.append(name + ' (wording)')

    p = os.path.join(ROOT, 'app.js')
    s = read(p)
    if 'function t12(' not in s:
        if s.count('  function nurseById(id) {') != 1:
            print('ANCHOR NOT FOUND for helper — aborting clock part')
        else:
            s = s.replace('  function nurseById(id) {', HELPER, 1)
            for a, b in CLOCK:
                s = s.replace(a, b)
            write(p, s)
            changed.append('app.js (12-hour clock)')
    else:
        print('clock helper already present, skipped')

    print('changed:', ', '.join(changed) if changed else 'nothing')


if __name__ == '__main__':
    main()
