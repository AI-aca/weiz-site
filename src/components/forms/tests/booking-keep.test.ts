/**
 * 적다가 화면을 떠날 때 고른 값 적기: 화면 양식은 BookingForm.astro 의 앞 스크립트, 글 속 예약 창은 lib/booking-keep.ts — 한 화면에서 둘이 같이 돌아도 한쪽만 적는다.
 * 앞 스크립트는 빌드가 줄이지 않으므로 주석이 방문자에게 내려가지 않는지도 본다(/reserve/ 처음 받는 양 41KB). 브라우저로 보는 되살리기는 badnet.e2e.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepPicks } from '../../../lib/booking-keep.ts';
import { PICKS, PICKS_KEY } from '../../../lib/booking-trip-key.ts';

const read = (file: string) => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const inlineScripts = (file: string) => [...read(file).matchAll(/^<script is:inline[^\n]*>\n([\s\S]*?)^<\/script>/gm)].map((m) => m[1]);

type Handler = (e: { type: string; target?: unknown }) => void;
/** 부르면 걸린 것을 모두 돌리는 가짜 이벤트 자리 */
function events() {
  const on: [string, Handler][] = [];
  return { add: (type: string, f: Handler) => void on.push([type, f]), fire: (type: string, target?: unknown) => on.filter(([t]) => t === type).forEach(([, f]) => f({ type, target })) };
}
/** 고른 값과 이름 · 연락처가 든 가짜 양식 */
function fakeForm(values: Record<string, string>) {
  const ev = events();
  const elements: Record<string, { value: string }> = Object.fromEntries([...PICKS, 'student_name', 'school', 'parent_phone'].map((n) => [n, { value: values[n] ?? '' }]));
  return {
    fire: ev.fire,
    dataset: {} as Record<string, string>,
    hidden: false,
    elements,
    addEventListener: ev.add,
    querySelector: (q: string) => elements[/name="(\w+)"/.exec(q)?.[1] ?? ''] ?? null,
    querySelectorAll: () => [{ value: '수학 교과' }],
  };
}
type Form = ReturnType<typeof fakeForm>;
/** 화면 양식 하나와 (있으면) 열린 창의 양식이 있는 쪽 */
function fakePage(form: Form, dialog: Form | null) {
  const doc = events();
  const win = events();
  const kept = new Map<string, string>();
  const document = {
    visibilityState: 'visible',
    currentScript: { previousElementSibling: { querySelector: () => form, dataset: {} } },
    addEventListener: doc.add,
    querySelector: (q: string) => (q.startsWith('dialog[open]') ? dialog : [form, dialog].find((f) => f && 'touched' in f.dataset) ?? null),
  };
  return {
    document,
    win,
    changed: (f: Form) => (f.fire('change'), doc.fire('change', f)),
    see: (state: 'hidden' | 'visible') => ((document.visibilityState = state), doc.fire('visibilitychange')),
    location: { pathname: '/reserve/', search: '?type=consult' },
    sessionStorage: { setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    saved: () => JSON.parse(kept.get(PICKS_KEY) ?? 'null') as { path: string; v: Record<string, string>; interests: string[] } | null,
  };
}
type Page = ReturnType<typeof fakePage>;
function runInline(p: Page) {
  const [code] = inlineScripts('src/components/forms/BookingForm.astro');
  const names = ['waitText', 'maxMs', 'picks', 'picksKey', 'document', 'location', 'sessionStorage', 'addEventListener', 'removeEventListener'];
  new Function(...names, code)('', 0, PICKS, PICKS_KEY, p.document, p.location, p.sessionStorage, p.win.add, () => {});
}
const PII = { student_name: '가짜학생', school: '[가짜]가람중', parent_phone: '010-0000-0000' };

test('화면 양식: 고친 뒤 떠나면 고른 값만 적고 돌아오면 지운다 · 손대지 않았으면 적지 않는다', () => {
  const form = fakeForm({ kind: 'consult', center_id: 'gimpo', grade: '중1', ...PII });
  const p = fakePage(form, null);
  runInline(p);
  p.see('hidden');
  assert.equal(p.saved(), null, '손대지 않음');
  p.see('visible');
  p.changed(form);
  p.see('hidden');
  assert.deepEqual(p.saved(), { path: '/reserve/?type=consult', v: { kind: 'consult', center_id: 'gimpo', grade: '중1' }, interests: ['수학 교과'] });
  p.see('visible');
  assert.equal(p.saved(), null, '돌아오면 지움');
  p.win.fire('pagehide');
  assert.equal(p.saved()?.v.center_id, 'gimpo', '보이는 채 다른 쪽으로 떠나도(pagehide) 적음');
  p.see('visible');
  form.hidden = true;
  p.see('hidden');
  assert.equal(p.saved(), null, '접수 완료 화면(양식 감춤)이면 적지 않음');
});

test('글 속 예약 창이 열려 있으면 화면 양식의 앞 스크립트는 적지 않고, 창의 고른 값을 booking-keep 이 적는다', (t) => {
  const form = fakeForm({ kind: 'test', center_id: 'songdo', ...PII });
  const dialog = fakeForm({ kind: 'event', center_id: 'baegot', ...PII });
  const p = fakePage(form, dialog);
  runInline(p);
  p.changed(form);
  p.see('hidden');
  assert.equal(p.saved(), null, '앞 스크립트가 창 뒤 양식을 적음');

  const g = globalThis as unknown as Record<string, unknown>;
  const fake: Record<string, unknown> = { document: p.document, location: p.location, sessionStorage: p.sessionStorage, addEventListener: p.win.add, Element: class {} };
  const before = Object.fromEntries(Object.keys(fake).map((k) => [k, Object.getOwnPropertyDescriptor(g, k)]));
  t.after(() => {
    for (const [k, d] of Object.entries(before)) {
      if (d) Object.defineProperty(g, k, d);
      else delete g[k];
    }
  });
  for (const [k, value] of Object.entries(fake)) Object.defineProperty(g, k, { value, configurable: true, writable: true });
  keepPicks();
  p.see('hidden');
  assert.deepEqual(p.saved()?.v, { kind: 'event', center_id: 'baegot' });
  p.see('visible');
  assert.equal(p.saved(), null, '돌아오면 지움');
});

test('예약 화면의 줄이지 않는 스크립트에 주석이 없다(적으면 방문자에게 그대로 내려간다)', () => {
  for (const file of ['src/components/forms/BookingForm.astro', 'src/components/hub/FromCenterBack.astro']) {
    const scripts = inlineScripts(file);
    assert.equal(scripts.length, 1, `${file}: 스크립트를 찾지 못함`);
    assert.deepEqual(scripts[0].split('\n').filter((l) => /^\s*(\/\/|\/\*|\*)/.test(l)), [], file);
  }
});
