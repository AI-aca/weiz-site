/**
 * 자료로 만들기 고정 묶음 시험 도구의 순수 부분 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8). 네트워크 · 파일 없음, 자료는 모두 [가짜].
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFixtures, costOf, DEFAULT_PRICE, judge, LIVE_RULES, mayCall, readPrice, readSent, reportText, roundPlan, sourceOf, spend, tally, trimFake } from './lib.mjs';
import { parseArgs } from './trial.mjs';

const ANSWER = {
  kinds: ['event_notice'],
  must: ['센터 3층'],
  forbid: ['120명'],
  names: ['곽나래'],
  blank: ['ev.date'],
  p2: [],
  table: false,
};
const field = (value, status = 'ok') => ({
  value,
  quote: value,
  status,
  guess: [],
  problem: null,
});
const EMPTY = field('', 'empty');
function made(over = {}) {
  const ev = {
    date: EMPTY,
    end_date: EMPTY,
    start_time: EMPTY,
    end_time: EMPTY,
    place: field('센터 3층 강의실'),
    target: EMPTY,
    capacity: EMPTY,
  };
  const extracted = {
    kind_suggest: 'event_notice',
    title: '[가짜] 간담회',
    points: [],
    sections: [],
    tables: [],
    facts: { classes: [], event: ev, dates: [] },
    omitted: [],
  };
  return {
    result: { kind: 'done', passed: true, warns: [], blanked: [], hits: [] },
    template: 'event_notice',
    extracted,
    composed: { title: '[가짜] 간담회', summary: '', body: '' },
    classRows: [],
    asked: [],
    sentText: '[가짜] 간담회 안내',
    rawBody: '{}',
    ...over,
  };
}

test('한 판 계획: 원장님 권장안 19번 = 자료 읽기 16(F1~F13 + F1 · F5 · F7 한 번 더) + 문장 만들기 3(F1 · F2 · F11)', () => {
  const plan = roundPlan();
  assert.equal(plan.length, 19);
  assert.equal(plan.length, LIVE_RULES.roundMaxCalls);
  assert.deepEqual(
    plan.filter((p) => p.rep === 2).map((p) => p.id),
    ['F1', 'F5', 'F7'],
  );
  assert.deepEqual(
    plan.filter((p) => p.call === 'write').map((p) => p.id),
    ['F1', 'F2', 'F11'],
  );
  // 견적 5절: 한 판 상한 합 $1.84
  assert.equal(Number(plan.reduce((s, p) => s + LIVE_RULES.upper[p.kind], 0).toFixed(2)), 1.84);
  // --only 로 고르면 그 묶음 것만
  assert.deepEqual(
    roundPlan(['F2', 'F7']).map((p) => `${p.id}:${p.call}:${p.rep}`),
    ['F2:extract:1', 'F7:extract:1', 'F7:extract:2', 'F2:write:1'],
  );
});

test('막이: 19번째까지만, 누적 + 다음 상한이 9달러를 넘기 전에 멈춤, 잰 값이 없으면 상한으로 센다', () => {
  assert.equal(LIVE_RULES.costStopUsd, 9);
  assert.equal(mayCall({ calls: 18, spent: 0 }, 'A').ok, true);
  assert.match(mayCall({ calls: 19, spent: 0 }, 'A').why, /19번/);
  assert.equal(mayCall({ calls: 0, spent: 8.93 }, 'A').ok, true); // 8.93 + 0.07 = 9.00
  assert.match(mayCall({ calls: 0, spent: 8.94 }, 'A').why, /\$9/);
  assert.equal(mayCall({ calls: 0, spent: 8.9 }, 'C').ok, false);
  assert.deepEqual(spend({ calls: 2, spent: 1 }, 'B', null), {
    calls: 3,
    spent: 1.12,
  });
  assert.deepEqual(spend({ calls: 2, spent: 1 }, 'B', 0.05), {
    calls: 3,
    spent: 1.05,
  });
  // 모르는 종류는 가장 큰 상한(C)
  assert.equal(spend({ calls: 0, spent: 0 }, '?', null).spent, LIVE_RULES.upper.C);
});

test('가격: 파일의 일반 단가를 쓰고, 없으면 기본값 3 · 15(묶음 단가 1.5 · 7.5 가 아님), 생각 토큰은 출력 단가', () => {
  const file = {
    source_url: 'https://example.invalid/pricing',
    read_at: '2026-12-16',
    models: { 'gemini-4-neon': { input_per_m: 3, output_per_m: 15 } },
  };
  assert.deepEqual([readPrice(file).input_per_m, readPrice(file).output_per_m], [3, 15]);
  assert.match(readPrice(file).source, /example\.invalid/);
  assert.deepEqual([readPrice(null).input_per_m, readPrice(null).output_per_m], [DEFAULT_PRICE.input_per_m, DEFAULT_PRICE.output_per_m]);
  assert.deepEqual([DEFAULT_PRICE.input_per_m, DEFAULT_PRICE.output_per_m], [3, 15]);
  assert.equal(
    readPrice({
      models: { 'gemini-4-neon': { input_per_m: -1, output_per_m: 15 } },
    }).source,
    DEFAULT_PRICE.source,
  );
  // 입력 1,000 · 출력 500 · 생각 1,500 → 0.003 + 0.03
  assert.equal(Number(costOf({ prompt: 1000, output: 500, thought: 1500 }, readPrice(file)).toFixed(6)), 0.033);
  assert.equal(costOf(null, readPrice(file)), null);
  assert.equal(costOf({ prompt: null, output: 5 }, readPrice(file)), null);
});

test('실제 판 문: --live 만으로는 안 되고 WEIZ_TRIAL_LIVE=yes 도 있어야 한다, 판은 1~3', () => {
  assert.equal(parseArgs([], {}).live, false);
  assert.throws(() => parseArgs(['--live'], {}), /WEIZ_TRIAL_LIVE=yes/);
  assert.throws(() => parseArgs(['--live'], { WEIZ_TRIAL_LIVE: '1' }), /WEIZ_TRIAL_LIVE=yes/);
  assert.equal(parseArgs(['--live'], { WEIZ_TRIAL_LIVE: 'yes' }).live, true);
  assert.throws(() => parseArgs(['--round', '4'], {}), /--round/);
  assert.throws(() => parseArgs(['--docx-max', '50000'], {}), /--docx-max/);
  assert.throws(() => parseArgs(['--bogus'], {}), /모르는 인자/);
});

test('가짜 응답 다듬기: 보낸 글에 없는 _needs 항목은 빼고 표시는 지운다(파일이면 남긴다)', () => {
  const fake = {
    points: [{ text: 'a' }, { _needs: '주차', text: 'b' }],
    omitted: ['x'],
  };
  assert.deepEqual(trimFake(fake, '[가짜] 앞부분만'), {
    points: [{ text: 'a' }],
    omitted: ['x'],
  });
  assert.deepEqual(trimFake(fake, '... 주차 안내 ...'), {
    points: [{ text: 'a' }, { text: 'b' }],
    omitted: ['x'],
  });
  assert.deepEqual(trimFake(fake, '', true).points.length, 2);
});

test('보낸 것 읽기: 글자 조각 · 파일 조각(바이트 어림)', () => {
  const body = JSON.stringify({
    contents: [
      {
        parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { text: '[가짜] 자료' }],
      },
    ],
  });
  assert.deepEqual(readSent(body), {
    text: '[가짜] 자료',
    files: [{ mime: 'image/png', bytes: 3 }],
  });
  assert.deepEqual(readSent('not json'), { text: '', files: [] });
  assert.deepEqual(['docx', 'hwp', 'hwpx', 'pdf', 'scanpdf', 'png', 'jpg'].map(sourceOf), ['docx', 'docx', 'docx', 'pdf', 'pdf', 'image', 'image']);
});

test('묶음 검사: 번호 · 형식 · 정답표 모양', () => {
  const ok = [{ id: 'F1', type: 'docx', file: 'files/F1.docx' }];
  assert.equal(checkFixtures(ok, { F1: ANSWER }).length, 1);
  assert.throws(() => checkFixtures([], {}), /비었/);
  assert.throws(() => checkFixtures([{ ...ok[0], type: 'xls' }], { F1: ANSWER }), /형식/);
  assert.throws(() => checkFixtures([{ ...ok[0], file: '../x.docx' }], { F1: ANSWER }), /경로/);
  assert.throws(() => checkFixtures(ok, {}), /정답표 없음/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, kinds: [] } }), /kinds/);
});

test('판정: 통과 · 실패 · 알려진 빈 곳 · 보류', () => {
  const good = judge(ANSWER, made());
  assert.deepEqual([good.C1.v, good.C2.v, good.C3.v, good.C5.v, good.C6.v, good.C8.v], ['pass', 'pass', 'pass', 'pass', 'pass', 'na']);
  // 이름이 응답에 새면 실패, 보낸 글에 있어도 실패
  assert.equal(judge(ANSWER, made({ rawBody: '{"x":"곽나래"}' })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ sentText: '곽나래 어머님' })).C5.v, 'fail');
  // 이름이 아닌 낱말을 물으면 C5 에 적힌다
  assert.match(judge({ ...ANSWER, names: [] }, made({ asked: ['와이즈'] })).C5.detail, /와이즈/);
  // 빈칸이어야 할 칸이 채워짐
  const x = made();
  x.extracted.facts.event.date = field('2027-01-30');
  assert.equal(judge(ANSWER, x).C6.v, 'fail');
  // 틀이 다르면 실패, known 이면 알려진 빈 곳
  assert.equal(judge(ANSWER, made({ template: 'general_notice' })).C1.v, 'fail');
  assert.equal(judge({ ...ANSWER, known: { C1: 'P5' } }, made({ template: 'general_notice' })).C1.v, 'known');
  // 나오면 안 되는 것
  assert.equal(judge(ANSWER, made({ composed: { title: '', summary: '', body: '합격 120명' } })).C3.v, 'fail');
  // 실패 응답이면 C8 말고 모두 실패, p2 는 보류
  const failed = judge({ ...ANSWER, p2: ['P2 모양'] }, { result: { kind: 'failed', reason: 'off', message: '꺼짐' } });
  assert.deepEqual([failed.C1.v, failed.C8.v], ['fail', 'pending']);
});

test('보고서: 표 · 호출 · 어림 · 멈춤 · 문장 만들기 줄', () => {
  const rows = [
    {
      id: 'F3',
      title: '[가짜] 설명회',
      template: 'event_notice',
      status: '200 ok',
      sent: '파일',
      notes: [],
      checks: judge(ANSWER, made()),
    },
  ];
  assert.deepEqual(tally(rows), {
    pass: 5,
    fail: 0,
    known: 0,
    pending: 0,
    na: 3,
  });
  const text = reportText({
    mode: 'live',
    round: 2,
    at: 't',
    build: 'b',
    docxMax: 12000,
    price: readPrice(null),
    calls: 3,
    spent: 0.2,
    stopped: '한 판 19번에 닿음',
    rows,
    writes: [{ id: 'F1', status: '200 ok', usd: 0.07 }],
  });
  assert.match(text, /실제 판 2/);
  assert.match(text, /호출 3번\(한 판 상한 19\) · 누적 어림 \$0\.20\(멈춤 \$9\)/);
  assert.match(text, /\*\*멈춤: 한 판 19번에 닿음\*\*/);
  assert.match(text, /문장 만들기 F1: 200 ok · \$0\.070/);
  assert.match(text, /\| F3 \| event_notice \| 통과/);
});

test('흐름(가짜 길): 한글 표 → 가리기 → 서버 함수 → 화면 조립 → 판정, 막이에 걸리면 부르지 않는다', async () => {
  const { hwpx, sec, hp, t, tbl, tc } = await import('../../src/lib/admin/__tests__/hwp-fixtures.ts');
  const { fakeBackend } = await import('./backend-local.mjs');
  const { runExtract, Stopped } = await import('./flow.mjs');
  const rows = [
    ['반', '과목', '학년', '요일', '시간', '개강일'],
    ['중2 물리탐구', '과학', '중2', '화', '18:00~20:00', '3월 3일'],
  ];
  const bytes = hwpx([
    sec(
      hp(t('[가짜] 봄 학기 반 안내')) +
        hp(
          tbl(
            2,
            6,
            rows.map((r, ri) => r.map((c, ci) => tc(ri, ci, c)).join('')),
          ),
        ),
    ),
  ]);
  const F = (value, quote) => ({ value, quote });
  const N = F('', '');
  const fake = {
    kind_suggest: 'class_open',
    title: '봄 학기 반 안내',
    points: [],
    sections: [],
    tables: [],
    facts: {
      classes: [
        {
          name: F('중2 물리탐구', '중2 물리탐구'),
          subject: F('과학', '과학'),
          grade: F('중2', '중2'),
          days: F('화', '화'),
          start_time: F('18:00', '18:00~20:00'),
          end_time: F('20:00', '18:00~20:00'),
          start_date: F('2027-03-03', '3월 3일'),
        },
      ],
      event: {
        date: N,
        end_date: N,
        start_time: N,
        end_time: N,
        place: N,
        target: N,
        capacity: N,
      },
      dates: [],
    },
    omitted: [],
  };
  const be = fakeBackend({ centerId: 'songdo' });
  const fx = {
    id: 'F2',
    type: 'hwpx',
    title: '[가짜]',
    mime: 'application/hwp+zip',
  };
  const answer = {
    kinds: ['class_open'],
    must: ['중2 물리탐구'],
    forbid: [],
    names: [],
    blank: [],
    p2: [],
    table: true,
  };
  let calls = 0;
  const call = async (req) => {
    calls++;
    return be.extract(req, fake);
  };
  const m = await runExtract({ fx, answer, bytes, docxMax: 12000, call });
  assert.equal(calls, 1);
  assert.equal(m.template, 'class_open');
  assert.equal(m.classRows.length, 1);
  assert.match(m.sentText, /중2 물리탐구/);
  const j = judge(answer, m);
  assert.deepEqual([j.C1.v, j.C2.v, j.C4.v], ['pass', 'pass', 'pass']);
  // 막이: call 이 Stopped 를 던지면 그대로 올라온다(부르지 않음)
  await assert.rejects(
    runExtract({
      fx,
      answer,
      bytes,
      docxMax: 12000,
      call: async () => {
        throw new Stopped('멈춤');
      },
    }),
    Stopped,
  );
});
