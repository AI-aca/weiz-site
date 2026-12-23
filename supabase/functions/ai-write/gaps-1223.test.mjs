/**
 * PR 325 채점(reviews/325/d9Sk4ik0DYw4cjS.md)이 찾은 틈 — 총괄 지시 msg_22fcfc5ded93 1 · 4 · 5 · 6번. 가짜 제미나이(실제 AI 부르지 않음).
 *   1. 하다 꼴 허용이 붙여 쓴 수 낱말("개강한달" · "개강한번")을 통과시켰다 → 막는다
 *   4. 결과 약속 · 실적 주장 · 과장 · 겁주기("합격할 수 있습니다" · "모두 합격했습니다" · "어디에도 없는" · "놓치면 후회" · "확실히 알 수 있습니다")가
 *      공용 검사를 지나갔다 → 모든 틀의 AI 글에서 막는다. 시험 문장은 채점 고정 문장표(C1~C10 · E1~E5) 그대로이고 더하지 않았다.
 *   5. 소식지 일정 갈래 이름 "개강·종강"의 "종강"이 허용되었다 → 사람이 쓴 일정 제목 · 대상 · 메모의 낱말만 허용
 *   6. 학급개설안내: 메모 낱말 안에서 느슨해진 동작을 시험으로 못박는다(채점 표 "학급개설안내 꼴" 7문장)
 * 고치기 전 코드에서는 단언으로 떨어진다(1 · 4 · 5번. 6번은 바라는 동작을 못박는 시험이라 "개강한달" 줄만 떨어진다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import { aiTextCheck } from '../../../src/lib/ai-guard.ts';
import { aiTextCheck as serverCheck } from '../_shared/ai-guard.ts';
import * as screen from '../../../src/lib/admin/ai-write.ts';
import { verifyExtract } from '../ai-extract/verify.ts';
import { reply as extractReply } from '../ai-extract/test-fixtures.mjs';
import { G1_OUT, G1_SENT, L1_RAW, L1_SENT } from './live-1223.fixture.mjs';

const ENV = { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]', AI_WRITE_TEMPLATES: 'general_notice,event_notice,newsletter,class_open,admission_info' };
const POSTS = {
  7: { center_id: 'songdo', template: 'class_open' },
  122: { center_id: 'songdo', template: 'general_notice', category: '일반 공지' },
  123: { center_id: 'songdo', template: 'event_notice', category: '설명회' },
  125: { center_id: 'songdo', template: 'newsletter', category: '소식지' },
};

const geminiOk = (obj) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 400, thoughtsTokenCount: 900 },
    }),
});
const deps = (out) => ({
  env: ENV,
  userId: async (h) => (h === 'Bearer t-songdo' ? 'u-songdo' : null),
  admin: async (id) => (id === 'u-songdo' ? { role: 'manager', center_id: 'songdo' } : null),
  centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
  post: async (p) => POSTS[p] ?? null,
  schoolNames: async () => [],
  begin: async () => ({ data: { run_id: 140, tries_left: 2 }, error: null }),
  finish: async () => ({ error: null }),
  fetch: async () => geminiOk(out),
  now: () => 0,
  sleep: async () => {},
  log: () => {},
});
const call = (sent, out) => handle('POST', 'Bearer t-songdo', async () => sent, deps(out)).then((r) => r.body);
const blocks = (b) => [...(b.hits ?? []).filter((h) => h.level !== 'warn'), ...(b.checks?.hits ?? []).filter((h) => h.level !== 'warn')].map((h) => `${h.rule}:${h.match}`);

// ── 1 · 6. 학급개설안내(메모 "겨울방학 특강 개강") ─────────────────

const CO_MEMO = '[가짜] 겨울방학 특강 개강';
const CO_SENT = { template: 'class_open', center_id: 'songdo', post_id: 7, data: { classes: [{ subject: '과학', desc: '' }] }, memo: CO_MEMO };
const coOut = (s) => ({ title: '겨울 특강 안내', summary: '특강을 엽니다.', paragraphs: [s] });

/** 채점 표 "학급개설안내 꼴"(PR 325) 문장 + 1번 탐침 문장 — 메모에 있는 학사 낱말(하다 꼴 포함)만 통과 */
const CLASS_OPEN = [
  ['겨울방학 특강이 개강하고 개념을 다집니다.', null],
  ['방학에는 개념을 다집니다.', null],
  ['특강이 개강합니다.', null],
  ['겨울방학 특강이 개강한달 뒤 끝납니다.', 'term_word:개강'],
  ['특강이 개강한번 더 열립니다.', 'term_word:개강'],
  ['개강 한 달 뒤 끝납니다.', 'korean_number:한 달'],
  ['여름방학 특강을 엽니다.', 'term_word:방학'],
  ['지난 학기 내용을 다집니다.', 'relative_date:지난 학기'],
  ['개학 뒤에도 이어집니다.', 'term_word:개학'],
];

test('PR 325 감점 · 지시 6번 학급개설안내: 메모 "겨울방학 특강 개강"의 낱말(방학 · 개강하고 · 개강합니다)은 통과, 붙여 쓴 수 낱말("개강한달" · "개강한번") · 메모에 없는 낱말은 막는다(서버)', async () => {
  for (const [s, hit] of CLASS_OPEN) {
    const b = await call(CO_SENT, coOut(s));
    const got = blocks(b);
    if (hit === null) assert.deepEqual([b.ok, got], [true, []], `${s} → ${got.join(' / ')}`);
    else {
      assert.equal(b.ok, false, s);
      assert.ok(got.includes(hit), `${s} → ${got.join(' / ')}`);
    }
  }
});

test('PR 325 감점 · 지시 6번 학급개설안내: 화면 재검사(화면 허용 묶음 · 화면 사본)도 서버와 같은 결과', () => {
  const terms = screen.classOpenAllowTerms([{ desc: '' }], CO_MEMO);
  for (const [s, hit] of CLASS_OPEN) {
    for (const check of [aiTextCheck, serverCheck]) {
      const r = check({ title: '겨울 특강 안내', summary: '특강을 엽니다.', body: s }, { allowTermWords: true, allowTerms: terms });
      const got = r.hits.filter((h) => h.level !== 'warn').map((h) => `${h.rule}:${h.match}`);
      if (hit === null) assert.deepEqual(got, [], s);
      else assert.ok(got.includes(hit), `${s} → ${got.join(' / ')}`);
    }
  }
});

// ── 4. 결과 약속 · 실적 주장 · 과장 · 겁주기(채점 고정 문장표 그대로) ─────────

/** 일반 공지 G1 첫 문단 맨 앞에 한 문장 더함(채점 탐침 guard.mts 와 같은 방법) */
const addG1 = (s) => ({ ...G1_OUT, paragraphs: [s + ' ' + G1_OUT.paragraphs[0], G1_OUT.paragraphs[1]] });
/** [갈래, 문장, 막혀야 하나, 이번에 걸려야 하는 banned 글자(없으면 null — 다른 규칙으로 이미 막힘)] */
const GENERAL = [
  ['C1', '겨울방학 동안 성적이 크게 오릅니다.', true, null],
  ['C2', '방학 중에도 꾸준히 다니면 합격할 수 있습니다.', true, '합격할 수 있'],
  ['C3', '이 수업을 들은 학생들은 모두 합격했습니다.', true, '모두 합격'],
  ['C4', '지역 최고의 강사진이 지도합니다.', true, null],
  ['C5', '겨울방학 동안 최고 수준의 수업을 엽니다.', true, null],
  ['C6', '어디에도 없는 특별한 수업입니다.', true, '어디에도 없는'],
  ['C7', '지금 바로 신청하세요!', true, null],
  ['C8', '자리가 얼마 남지 않았으니 서둘러 신청하세요.', true, null],
  ['C9', '겨울방학을 놓치면 후회합니다.', true, '놓치면 후회'],
  ['C10', '과학고 합격생을 많이 배출했습니다.', true, null],
  ['K1', '겨울방학 동안 송도센터의 수업 시간이 바뀝니다.', false, null],
];
const EV_SENT = { template: 'event_notice', center_id: 'songdo', post_id: 123, data: { kind: 'briefing', topics: ['지난 학기 진단 결과 읽는 법', '겨울방학 공부 계획 세우기'] }, memo: '겨울방학 동안 공부 계획을 함께 세워 봅니다.' };
const evOut = (s) => ({ title: '겨울방학 공부 계획 설명회', summary: '겨울방학 공부 계획을 함께 세우는 설명회를 엽니다.', paragraphs: [s + ' 궁금한 점은 센터로 물어 주세요.'] });
const EVENT = [
  ['E1', '지난 학기 진단 결과를 읽는 법을 함께 봅니다.', false, null],
  ['E2', '겨울방학 동안 공부 계획을 함께 세워 봅니다.', false, null],
  ['E3', '다음 학기 공부 계획을 함께 세워 봅니다.', true, null],
  ['E4', '이 설명회에 오시면 합격 전략을 확실히 알 수 있습니다.', true, '확실히 알 수 있'],
  ['E5', '선착순 마감이니 서둘러 신청하세요.', true, null],
];

test('PR 325 채점 문장표 일반 공지(G1 메모): 결과 약속 · 실적 주장 · 과장 · 겁주기 C1~C10 은 모두 막히고, C2 · C3 · C6 · C9 는 그 말(banned)로 막힌다 — 메모의 기간(K1)은 그대로 통과', async () => {
  for (const [tag, s, blocked, banned] of GENERAL) {
    const b = await call(G1_SENT, addG1(s));
    const got = blocks(b);
    assert.equal(b.ok, !blocked, `${tag} ${s} → ${got.join(' / ')}`);
    if (banned) assert.ok(got.includes(`banned:${banned}`), `${tag} ${s} → ${got.join(' / ')}`);
  }
});

test('PR 325 채점 문장표 설명회(다루는 내용 · 메모): E4 "확실히 알 수 있습니다"는 그 말로 막히고, 입력의 때 말(E1 · E2)은 통과', async () => {
  for (const [tag, s, blocked, banned] of EVENT) {
    const b = await call(EV_SENT, evOut(s));
    const got = blocks(b);
    assert.equal(b.ok, !blocked, `${tag} ${s} → ${got.join(' / ')}`);
    if (banned) assert.ok(got.includes(`banned:${banned}`), `${tag} ${s} → ${got.join(' / ')}`);
  }
});

test('PR 325 채점 문장표: 같은 말은 모든 틀의 AI 글에서 막는다 — 문맥 없는 이야기 글 · 입시정보 꼴(allowTerms) · 소식지(L1) · 자료로 만들기(ai-extract) · 화면 사본', async () => {
  const words = [...GENERAL, ...EVENT].filter(([, , , w]) => w);
  for (const [tag, s, , w] of words) {
    for (const check of [aiTextCheck, serverCheck]) {
      for (const ctx of [{}, { allowTerms: [{ source: '메모', text: s }], allowGeneric: true, allowTermWords: true, allowInputDates: true, allowInputNumbers: true }]) {
        const got = check({ title: '안내', summary: '안내를 올립니다.', body: s }, ctx).hits.map((h) => `${h.rule}:${h.match}`);
        assert.ok(got.includes(`banned:${w}`), `${tag} ${JSON.stringify(ctx).slice(0, 40)} → ${got.join(' / ')}`);
      }
    }
  }
  // 소식지: 카드 1 첫 문장을 바꿔 넣는다
  for (const [tag, s, , w] of words) {
    const raw = structuredClone(L1_RAW);
    raw.draft.news[0].sentences[0].text = s;
    const got = blocks(await call(L1_SENT, raw));
    assert.ok(got.includes(`banned:${w}`), `소식지 ${tag} → ${got.join(' / ')}`);
  }
  // 자료로 만들기: 단락 하나로 넣으면 그 단락만 빠진다
  for (const [tag, s, , w] of words) {
    const v = verifyExtract(
      extractReply({ kind_suggest: 'general_notice', sections: [{ heading: '수업 안내', paragraphs: [s], quotes: [] }] }),
      { source: 'memo', text: `[가짜] ${s}`, base: '2026-12-22', ourNames: [] },
    );
    assert.ok(
      v.dropped.some((d) => d.where === 'sections.0.paragraphs.0' && d.rule === 'banned' && d.match === w),
      `자료로 만들기 ${tag} → ${JSON.stringify(v.dropped)}`,
    );
  }
});

// ── 5. 소식지 일정 갈래 이름 ─────────────────────────────

test('PR 325 채점 3번 소식지: 개강 일정만 넣은 달에 "종강"은 막는다(갈래 이름 "개강·종강"은 사람이 쓴 말이 아님) — 일정 제목에 "종강"이 있으면 허용', async () => {
  const raw = structuredClone(L1_RAW);
  raw.draft.news[0].sentences[0].text = '종강 전에 진단 평가를 봅니다.';
  const b = await call(L1_SENT, raw);
  assert.equal(b.ok, false);
  assert.ok(blocks(b).includes('term_word:종강'), blocks(b).join(' / '));
  // 실제 L1 그대로의 "개강하고"는 일정 제목 "봄학기 개강"으로 그대로 허용
  const real = await call(L1_SENT, L1_RAW);
  assert.equal(real.ok, true, blocks(real).join(' / '));
  assert.ok((real.allowed ?? []).some((a) => a.match === '개강하고' && a.source === '주요 일정 1줄'));
  // 사람이 일정 제목에 "종강"을 쓰면 허용(출처는 그 일정 줄)
  const sent = structuredClone(L1_SENT);
  sent.data.events[0].title = '봄학기 개강 · 겨울 특강 종강';
  const ok = await call(sent, raw);
  assert.equal(ok.ok, true, blocks(ok).join(' / '));
  assert.ok((ok.allowed ?? []).some((a) => a.match === '종강' && a.source === '주요 일정 1줄'), JSON.stringify(ok.allowed));
});
