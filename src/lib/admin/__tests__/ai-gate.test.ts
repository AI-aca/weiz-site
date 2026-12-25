/**
 * AI 로 나가는 문(../ai-gate.ts) — PR 391 세 번째 채점 (문-1) · (문-4): 확인 표시가 없는 그림은 어디서 왔든 요청 본문에 실리지 않는다.
 * 실제 AI · 서버를 부르지 않는다(functions.invoke 는 흉내).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearSeen, gateBody, markSeen, sendAi, seenBy, type AiPicture } from '../ai-gate.ts';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pic = (key: string, text = key): AiPicture => ({ key, blob: new Blob([text], { type: 'image/jpeg' }), mime: 'image/jpeg' });
const b64 = (s: string) => Buffer.from(s).toString('base64');

test('표시 없음 → 빠짐, 표시 있음 → 실림(차례 그대로), 뺀 것은 left 로 알려 준다', async () => {
  const [a, b, c] = [pic('a'), pic('b'), pic('c')];
  markSeen(a.blob, 'picked');
  markSeen(c.blob, 'text');
  const g = await gateBody({ source: 'docx', text: '[가짜]' }, { pictures: [a, b, c] });
  assert.deepEqual(g.body, { source: 'docx', text: '[가짜]', files: [{ mime: 'image/jpeg', data: b64('a') }, { mime: 'image/jpeg', data: b64('c') }] });
  assert.deepEqual([g.sent, g.left], [['a', 'c'], ['b']]);
});

test('표시한 그림이 하나도 없으면 파일 칸 자체가 없다', async () => {
  for (const one of [true, false]) {
    const g = await gateBody({ source: 'docx' }, { pictures: [pic('x'), pic('y')], one });
    assert.deepEqual(g.body, { source: 'docx' });
    assert.deepEqual(g.left, ['x', 'y']);
  }
});

test('표시는 한 번 보내는 데만: 같은 그림을 다시 보내면 빠진다 · 거둔 표시도 빠진다 · 옛 서버에 못 실은 둘째 그림의 표시도 거둔다', async () => {
  const a = pic('a');
  markSeen(a.blob, 'picked');
  assert.equal((await gateBody({}, { pictures: [a] })).sent.length, 1);
  assert.deepEqual((await gateBody({}, { pictures: [a] })).body, {});
  markSeen(a.blob, 'picked');
  clearSeen(a.blob);
  assert.deepEqual((await gateBody({}, { pictures: [a] })).body, {});
  const [x, y] = [pic('x'), pic('y')];
  markSeen(x.blob, 'picked');
  markSeen(y.blob, 'picked');
  const g = await gateBody({}, { pictures: [x, y], one: true });
  assert.deepEqual(g.body, { file: { mime: 'image/jpeg', data: b64('x') } });
  assert.deepEqual([g.sent, g.left], [['x'], []]);
  assert.equal(seenBy(y.blob), null);
});

test('같은 내용의 다른 그림에는 표시가 옮아 가지 않는다', async () => {
  const [a, copy] = [pic('a', 'same'), pic('copy', 'same')];
  markSeen(a.blob, 'picked');
  assert.deepEqual((await gateBody({}, { pictures: [copy] })).left, ['copy']);
});

test('부르는 쪽이 요청 글에 직접 넣은 파일 칸은 늘 버린다 · 부르는 쪽 객체는 그대로', async () => {
  const request = { source: 'image', file: { mime: 'image/png', data: 'AAAA' }, files: [{ mime: 'image/png', data: 'AAAA' }] };
  assert.deepEqual((await gateBody(request)).body, { source: 'image' });
  assert.equal(request.files.length, 1);
});

test('주소로 보내는 사진(글에 올린 사진): 가리기 창의 가림 기록이 있는 것만', async () => {
  const [seen, not] = ['https://example.invalid/a.webp', 'https://example.invalid/b.webp'];
  const checks = [{ url: seen, faces: 1, boxes: 0, auto: 1, none: false }];
  const g = await gateBody({ mode: 'look', data: { lesson: '[가짜]', photos: [seen, not] } }, { checks });
  assert.deepEqual(g.body.data, { lesson: '[가짜]', photos: [seen] });
  assert.deepEqual(g.left, [not]);
  assert.deepEqual((await gateBody({ data: { photos: [seen, not] } })).body.data, { photos: [] });
});

test('sendAi: 서버 함수가 받는 본문에 표시 없는 그림이 0장', async () => {
  const got: { fn: string; body: Record<string, unknown> }[] = [];
  const supabase = { functions: { invoke: async (fn: string, o: { body: Record<string, unknown> }) => (got.push({ fn, body: o.body }), { data: { ok: true }, error: null }) } } as unknown as SupabaseClient;
  const a = pic('a');
  const r = await sendAi(supabase, 'ai-extract', { source: 'pdf', files: [{ mime: 'x', data: 'AAAA' }] }, { pictures: [a, pic('b')] });
  assert.deepEqual(got[0], { fn: 'ai-extract', body: { source: 'pdf' } });
  assert.deepEqual([r.sent, r.left, r.data], [[], ['a', 'b'], { ok: true }]);
});

test('AI 를 부르는 곳은 이 문뿐이고, 확인 표시를 붙이는 곳은 고르기 화면의 답을 받은 자리 둘뿐이다', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => /\.(ts|astro|mjs)$/.test(f) && !/__tests__|\/tests\//.test(f));
  const has = (re: RegExp) => files.filter((f) => re.test(readFileSync(path.join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))).sort();
  // accounts.ts: 관리자 계정(invite-admin) — AI 아님
  assert.deepEqual(has(/\.functions\b/), ['lib/admin/accounts.ts', 'lib/admin/ai-gate.ts']);
  // supabase.ts: 주소를 보고 제한 시간만 고른다(부르지 않음)
  assert.deepEqual(has(/functions\/v1/), ['lib/supabase.ts']);
  assert.deepEqual(has(/\bmarkSeen\(/), ['lib/admin/pdf-pages.ts', 'lib/admin/picture-look.ts']);
});
