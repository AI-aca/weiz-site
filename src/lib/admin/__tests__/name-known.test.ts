/**
 * 이름으로 정해진 글자열은 어디에 어떤 꼴로 있든 가리고, 남아 있으면 막는다(../name-known.ts · ../name-check.ts · ../make-from-direct.ts — PR 380 재채점).
 * 이름은 모두 프로그램이 무작위로 지은 것. 실행: node --test src/lib/admin/__tests__/name-known.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { directPass } from '../make-from-direct.ts';
import { nameHits, notNameStore } from '../publish-check.ts';
import { noAnswers } from '../ai-write.ts';

/** mulberry32 — 늘 같은 차례 */
const rng = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
const SUR = [...'김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허남심노하곽성차주우구민'];
const GIVEN = [...'서지민준하윤도예은채아현우진수빈별솔담가온율린새봄결찬슬해나라'];
function names(n: number, seed: number): string[] {
  const r = rng(seed);
  const out = new Set<string>();
  while (out.size < n) out.add(pick(r, SUR) + pick(r, GIVEN) + (r() < 0.7 ? pick(r, GIVEN) : ''));
  return [...out];
}
const TAILS = ['만', '처럼', '까지', '부터', '보다', '랑', '로', '아', '야', '네', '이가', '은', '께서', '조차', '마저', '이하은', '반장', '', '!', '\n', ' ', ')', '**', '와', '이라고', '한테'];
const HEADS = ['', '가짜중', '금상', '우리', '학생', '\n', ' ', '(', '**', '·', '1등', '제', '-', '"'];
const ALL = names(200, 380);

test('무작위 이름 200개: 참가자 줄에서 이름으로 정해지면(답함 · 답하지 않음) 다른 자리의 어떤 꼴도 본문 · 메모에 남지 않는다', () => {
  const r = rng(1);
  for (let i = 0; i < ALL.length; i += 5) {
    const group = ALL.slice(i, i + 5);
    const lines = group.flatMap((w) => Array.from({ length: 6 }, () => `결과 ${pick(r, HEADS)}${w}${pick(r, TAILS)} 올랐습니다.`));
    const text = `[가짜] 안내\n참가자: ${group.join(', ')}\n\n${lines.join('\n')}\n${group.join('')}`;
    for (const answers of [noAnswers(), { names: group, notNames: [] }])
      for (const kind of ['general_notice', 'newsletter', 'event_notice']) {
        const p = directPass({ kind, text, answers, base: '2026-12-25', photos: 0, unread: [] });
        const out = [p.body, p.fillMemo, JSON.stringify(p.templateData ?? '')].join('\n');
        assert.deepEqual(group.filter((w) => out.includes(w)), [], `${kind}: ${out.slice(0, 400)}`);
        assert.ok((p.hiddenNames ?? []).length >= group.length, '가린 이름을 넘기지 않음');
      }
  }
});

/** 가짜 post_sources 한 줄 */
function fakeDb() {
  const rows = new Map<string, { score: unknown }>();
  return {
    rows,
    db: { from: () => ({ select: () => ({ eq: (_: string, id: string) => ({ maybeSingle: async () => ({ data: rows.get(String(id)) ?? null, error: null }) }) }), upsert: async (v: { post_id: number; score: unknown }) => (rows.set(String(v.post_id), { score: v.score }), { error: null }) }) } as never,
  };
}
const FIELDS = ['제목', '요약', '본문', '사진 설명'];

test('무작위 이름 200개: 제목 · 요약 · 본문 · 사진 설명 어디에 어떤 꼴로 다시 적어도 막고, 임시저장한 글을 다시 열어도 막는다', async () => {
  const r = rng(2);
  const { db, rows } = fakeDb();
  const store = notNameStore(db);
  store.confirm?.(ALL);
  await store.save(7);
  assert.doesNotMatch(JSON.stringify([...rows.values()]), new RegExp(ALL.join('|')), '이름 글자를 기록에 남김');
  const again = notNameStore(db);
  const missed: string[] = [];
  for (const w of ALL)
    for (const label of FIELDS) {
      const text = `안내 글 ${pick(r, HEADS)}${w}${pick(r, TAILS)} 입니다`;
      const field = { label, text, ...(label === '본문' ? { kind: 'body' as const, honor: true } : {}) };
      for (const s of [store, again]) if (!(await nameHits([field], s, 7)).some((x) => x.match === w)) missed.push(`${label}: ${text}`);
    }
  assert.deepEqual(missed.slice(0, 10), [], `${missed.length}곳을 막지 못함`);
});

test('띄어 쓰거나 굵게 표시를 끼운 꼴도 막고, "이름이 아닙니다"로 답하면 풀린다', async () => {
  const store = notNameStore(fakeDb().db);
  store.confirm?.(['이하은', '김별']);
  const hits = async (text: string) => (await nameHits([{ label: '본문', text, kind: 'body' }], store, null)).map((x) => x.match);
  for (const t of ['축하합니다 이 하은', '이 하 은', '이\n하은', '이**하**은 올랐습니다']) assert.deepEqual(await hits(t), ['이하은'], t);
  assert.deepEqual(await hits('김별처럼'), ['김별']);
  store.set('김별', true);
  assert.deepEqual(await hits('김별처럼'), []);
  assert.deepEqual(await hits('이O은 학생이 올랐습니다'), []);
});
