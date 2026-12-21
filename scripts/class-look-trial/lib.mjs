/**
 * 수업 살펴보기 실제 AI 시험 도구의 순수 부분(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 11절 — 고정 묶음 F1~F6 · 한 판 14번 · 최대 3판).
 * 묶음 읽기 · 한 판 계획 · 호출 수 · 비용 막이 · 물음 답 고르기 · 합격 조건 기계 판정 · 보고서 글. 네트워크 · 파일 쓰기 없음(시험: lib.test.mjs).
 */

/** 한 판 AI 호출 상한(묶음 6 × 2번 + F5 되묻기 뒤 2번) */
export const ROUND_MAX_CALLS = 14;
/** 누적 AI 호출 상한(14 × 최대 3판) */
export const TOTAL_MAX_CALLS = 42;
/** 원장님 승인 실제 시험 비용 한도(달러, 2026-12-16 3 → 6) */
export const COST_LIMIT_USD = 6;
/** 누적 어림 + 다음 한 번 상한이 이 값을 넘으면 부르지 않는다(한도 6달러를 넘기 전에 멈춤) */
export const COST_STOP_USD = 5.5;
/**
 * AI 호출 한 번의 보수적 상한(달러). 두 곳에 쓴다: ① 부르기 전 "누적 + 이 값 > COST_STOP_USD 면 부르지 않음",
 * ② 토큰을 모르는 AI 호출(ai_runs 읽기 실패 · 서버 시간 초과)의 비용. 근거: 사진 12장 + 생각 · 출력을 넉넉히 잡아
 * 입력 30,000 · 출력(생각 포함) 15,000 토큰 × 가정 단가 3.0 / 15.0 = $0.315 → $0.35
 */
export const CALL_MAX_USD = 0.35;
/** 가격표에서 모델을 찾지 못했을 때 막이에만 쓰는 가정 단가(계획서 0-3 기록값 — 청구서 대조 미확인). 보고서에는 "가정"으로 적는다 */
export const ASSUMED_PRICE = { input_per_m: 3.0, output_per_m: 15.0, source: '가정(총괄 확인 값 3.00 · 15.00 — 공식 가격표에서 확인 못 함)' };
/** 묶음마다 부르는 번 수(계획서 11-2 "묶음 하나당 2번씩") */
export const REPS = 2;
/** 서버 사진 상한(CLASS_LOOK_LIMITS.photosMax) */
export const PHOTOS_MAX = 12;

/** 사람이 승인한 명령으로 되돌릴 것(도구는 직접 바꾸지 않는다) */
export const REVERT_LIST = [
  '운영 DB ai_limits: enabled 와 하루 상한 세 칸(per_user_day · per_center_day · total_day)을 시험 전 값으로 — 절차서 "되돌리기" 절 SQL(시험 전에 적어 둔 값)',
  '비밀 값 AI_WRITE_TEMPLATES: 시험 전 값으로(class_look 뺌) — 절차서의 해시로 되돌린 값 확인',
  '비밀 값 AI_WRITE_MODE: 시험 전 값으로 — 절차서의 해시로 확인',
  '서버 함수 ai-write: 시험을 위해 새로 설치했다면 그 판 그대로 둘지 원장님께 보고(되돌림 설치는 승인 뒤)',
  '임시 글 · 사진: 지우지 않고 남긴다(원장님 결정) — 상태 임시저장(draft) 그대로인지만 확인',
];

const isStr = (v) => typeof v === 'string';

/** fixtures.json 검사 — 틀리면 던진다 */
export function checkFixtures(doc) {
  if (!doc || !Array.isArray(doc.fixtures) || doc.fixtures.length === 0) throw new Error('fixtures 가 비었습니다');
  if (!isStr(doc.center_id) || !/^[a-z0-9_-]{1,40}$/.test(doc.center_id)) throw new Error('center_id 가 이상합니다');
  const ids = new Set();
  for (const f of doc.fixtures) {
    if (!/^F[1-9]$/.test(f.id) || ids.has(f.id)) throw new Error(`묶음 번호가 이상합니다: ${f.id}`);
    ids.add(f.id);
    if (!isStr(f.lesson) || !f.lesson.trim()) throw new Error(`${f.id}: lesson 없음`);
    if (!Array.isArray(f.activities) || f.activities.length > 6) throw new Error(`${f.id}: activities 0~6줄`);
    if (!Array.isArray(f.memo)) throw new Error(`${f.id}: memo 는 줄 배열`);
    if (!Array.isArray(f.photos) || f.photos.length === 0) throw new Error(`${f.id}: 사진 없음`);
    f.photos.forEach((p, i) => {
      if (p.n !== i + 1) throw new Error(`${f.id}: 사진 번호는 1부터 차례대로`);
      // same_as = 같은 장면을 가까이 · 잘라 찍은 반복 사진의 원래 번호(앞 번호만 — 판정 ② 반복 사진 묶음)
      if (p.same_as !== undefined && !(Number.isInteger(p.same_as) && p.same_as >= 1 && p.same_as < p.n)) throw new Error(`${f.id}: 사진 ${p.n} same_as 는 앞 사진 번호`);
    });
    const sent = sentPhotos(f);
    if (sent.length > PHOTOS_MAX) throw new Error(`${f.id}: 보내는 사진이 ${PHOTOS_MAX}장을 넘습니다(pick12 필요)`);
  }
  return doc;
}

/** 실제로 보내는 사진(번호 차례). 12장을 넘는 묶음은 pick12 */
export function sentPhotos(f) {
  if (f.photos.length <= PHOTOS_MAX) return f.photos;
  if (!Array.isArray(f.pick12)) return f.photos;
  return f.pick12.map((n) => f.photos.find((p) => p.n === n)).filter(Boolean);
}

export const missingPhotos = (doc) => doc.fixtures.flatMap((f) => f.photos.filter((p) => p.kind === 'missing').map((p) => ({ fx: f.id, n: p.n, want: p.want })));

/** 가림 기록 한 줄(record.ts photoCheck 와 같은 모양) */
export function photoCheckRow(url, p) {
  const faces = p.faces ?? 0;
  const boxes = p.boxes ?? 0;
  return { url, faces, boxes, auto: 0, none: faces + boxes === 0 };
}

/**
 * 한 판 계획: 묶음마다 2번(따로 된 글). F5 는 1번 = 답하는 길, 2번 = 모두 건너뛰는 길.
 * only = 묶음(F5) 또는 번(F5-2) 목록 — 번을 주면 그 번만(한 번만 다시 부르기). 장부 · 상한 셈은 그대로다
 */
export function roundPlan(doc, only = null) {
  const out = [];
  for (const f of doc.fixtures) {
    for (let rep = 1; rep <= REPS; rep += 1) {
      if (only && !only.includes(f.id) && !only.includes(`${f.id}-${rep}`)) continue;
      const answerMode = Array.isArray(f.answer_runs) ? f.answer_runs[rep - 1] ?? 'answer' : 'none';
      out.push({ fx: f.id, rep, key: `${f.id}-${rep}`, answerMode, probe: rep === 1 ? probeFor(f) : null });
    }
  }
  return out;
}

/** 첫 번에만 하는 서버 거절 확인(AI 를 부르지 않아야 함) */
export function probeFor(f) {
  if (f.photos.length > PHOTOS_MAX) return { kind: 'too_many', expect: 'look_too_many_photos' };
  if (f.gate_probe) return { kind: 'unchecked', expect: 'look_photo_unchecked' };
  return null;
}

/** 요청 본문(handler.ts 머리말 약속 표). fakeMark 는 이 PC 가짜 판에서만 메모 앞에 붙인다 */
export function lookRequest({ f, postId, centerId, photos, step = 'first', facts, answers, nameAnswers, fakeMark = false }) {
  const memoLines = [...f.memo];
  if (fakeMark && f.fake_mark) memoLines.unshift(f.fake_mark);
  const data = { lesson: f.lesson, subject: f.subject ?? '', grade: f.grade ?? '', activities: [...f.activities], photos: [...photos] };
  if (step !== 'first') {
    data.facts = facts ?? [];
    if (answers) data.answers = answers;
  }
  const body = { template: 'class_look', center_id: centerId, post_id: postId, step, memo: memoLines.join('\n'), data };
  if (nameAnswers) body.name_answers = nameAnswers;
  return body;
}

/** 입력 이름 물음(code name_confirm, run_id null)에 답: 묶음의 가짜 이름은 "이름", 나머지는 "이름 아님" */
export function answerInputNames(f, suspects) {
  const known = new Set((f.mixed?.names ?? []).map((s) => s.trim()));
  const names = [];
  const notNames = [];
  for (const s of suspects ?? []) {
    const w = String(s.text ?? s.word ?? '').trim();
    if (!w) continue;
    const isName = [...known].some((k) => k.includes(w) || w.includes(k));
    (isName ? names : notNames).push(w);
  }
  return { names: [...new Set(names)], not_names: [...new Set(notNames)] };
}

/**
 * 물음 답(step answers): 답하는 길은 고르는 답 · 낱말 은행, 건너뛰는 길은 모두 null.
 * 낱말 은행은 앞 줄부터 본다(먼저 맞는 줄) — 생활 · 도구 줄을 결론 · 정리 줄보다 앞에 둔다(1판 F5-1 q3 "…도구로 어떤 활동을 하며 수업을 정리했습니까?"에 결론 답이 들어감).
 */
export function pickAnswers(f, questions, mode) {
  return (questions ?? []).map((q) => {
    const base = { id: q.id, question: q.text };
    if (mode === 'skip') return { ...base, answer: null };
    const text = String(q.text ?? '');
    const bank = (f.answer_bank ?? []).find((b) => b.keys.some((k) => text.includes(k)));
    const choices = Array.isArray(q.choices) ? q.choices : [];
    if (choices.length && bank) {
      const hit = choices.find((c) => bank.keys.some((k) => c.includes(k)));
      if (hit) return { ...base, answer: hit.slice(0, 60) };
    }
    return { ...base, answer: (bank?.answer ?? f.answer_default ?? null)?.slice(0, 60) ?? null };
  });
}

/** 본문에서 사진 묶음 줄을 뺀 글(띄어쓰기 포함 길이 셈) */
export function bodyTextOnly(body) {
  return String(body ?? '')
    .split('\n')
    .filter((l) => !/^\s*\[이미지[\s\d]+\]\s*$/.test(l))
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** 응답의 글(성공 · 이름 물음 · 불합격 모두) */
export function draftOf(res) {
  if (!res || typeof res !== 'object') return null;
  if (res.kind !== 'draft') return null;
  const d = res.ok ? res : res.draft ?? res;
  if (!d || typeof d.body !== 'string') return null;
  return { title: d.title ?? '', summary: d.summary ?? '', body: d.body, concept: d.concept ?? res.concept ?? null, parts: d.parts ?? res.parts ?? null };
}

/** 응답 안 모든 글자(이름 · 기관 · 과장 낱말 찾기) */
export function responseText(res) {
  const d = draftOf(res);
  const bits = [];
  if (d) bits.push(d.title, d.summary, d.body, JSON.stringify(d.concept ?? null));
  if (Array.isArray(res?.questions)) bits.push(JSON.stringify(res.questions));
  return bits.join('\n');
}

/** 판 b 목표 값(총괄 2026-12-16 — 서버 CLASS_LOOK_LIMITS 의 bodyWant · steps 와 같은 수) */
export const TARGET = { bodyMin: 500, bodyMax: 650, stepsMin: 3, stepsMax: 5, groupMax: 4, photosMin: 3, photosMax: 12, manyPhotos: 6 };

/** 보낸 사진 번호(1부터) → 묶음의 원래 사진 번호 */
export const originalOf = (f, sentN) => sentPhotos(f)[sentN - 1]?.n ?? null;

/** 같은 장면 뿌리(fixtures 의 same_as 를 따라 올라감 — 반복 사진은 뿌리가 같다) */
export function sceneRoot(f, n) {
  let cur = n;
  for (let k = 0; k < 20; k += 1) {
    const p = f.photos.find((x) => x.n === cur);
    if (!p || !Number.isInteger(p.same_as)) return cur;
    cur = p.same_as;
  }
  return cur;
}

/** 보낸 사진의 고유 장면 수(반복 사진 same_as 를 뿌리로 묶어 센다) */
export const uniqueScenes = (f) => new Set(sentPhotos(f).map((p) => sceneRoot(f, p.n))).size;
/** 보낸 사진 가운데 반복 사진이 함께 간 장면 뿌리들 */
export function repeatedScenes(f) {
  const roots = sentPhotos(f).map((p) => sceneRoot(f, p.n));
  return new Set(roots.filter((r, i) => roots.indexOf(r) !== i));
}

/** 한 묶음 안에 같은 장면(반복 사진)이 둘 이상인 단계: [{ step, photos(원래 번호) }] */
export function repeatGroups(f, steps) {
  const out = [];
  steps.forEach((s, i) => {
    const orig = (s.photos ?? []).map((n) => originalOf(f, n)).filter((n) => n !== null);
    const roots = orig.map((n) => sceneRoot(f, n));
    if (new Set(roots).size < roots.length) out.push({ step: i + 1, photos: orig });
  });
  return out;
}

/**
 * 합격 조건 기계 판정(계획서 11-2 의 1 · 2 · 4 · 5 — 판 b 값). 3(근거 없는 수업 사실) · 6(참고 과학 오류)은 채점자 몫이라 null.
 * calls = 이 번의 서버 응답 목록(차례대로), f = 묶음, answerMode, probe = 거절 확인 결과
 *  ① 걸림 0: 글이 있고, 결과가 통과(ok)여야 한다. 확인 필요(confirm/name_confirm) · 불합격(rejected) · 걸린 규칙에 block 이 있으면 실패(1판에서 5건이 멈췄는데 통과로 적힘)
 *  ② 길이 · 단계 · 사진: 본문 500~650(띄어쓰기 포함) · 단계 3~5 · 묶은 사진 3~12 · 묶음 4장 이하.
 *     짧게 안내(short)가 붙은 글은 따로 — 되묻기를 모두 건너뛴 번(F5 건너뜀)만 받는다(650 이하 · 단계 1 이상). 다른 번의 짧게 안내는 실패.
 *     한 장 묶음은 실패가 아니다. 실패는 "반복 사진이 한 묶음에 있음"(fixtures same_as) · "사진 6장 이상인데 묶음의 절반 넘게 1장"뿐.
 */
export function judge({ f, calls, answerMode, probe }) {
  const last = [...calls].reverse().find((c) => c.res && c.res.kind === 'draft') ?? calls[calls.length - 1];
  const res = last?.res ?? null;
  const d = draftOf(res);
  const notes = [];
  const hits = Array.isArray(res?.hits) ? res.hits : [];
  const blocks = hits.filter((h) => h.level !== 'warn');
  const stoppedCode = res && res.ok === false ? `${res.reason ?? '?'}${res.code ? `/${res.code}` : ''}` : null;
  const c1 = !!d && res.ok === true && blocks.length === 0;
  if (!d) notes.push('글이 없음');
  if (d && stoppedCode) notes.push(`멈춤(${stoppedCode})`);
  if (blocks.length) notes.push(`막는 걸림 ${blocks.length}: ${[...new Set(blocks.map((h) => h.rule))].join(', ')}`);

  let c2 = null;
  let repeat = [];
  if (d) {
    const len = [...bodyTextOnly(d.body)].length;
    const steps = Array.isArray(d.parts?.steps) ? d.parts.steps : [];
    const sizes = steps.map((s) => (Array.isArray(s.photos) ? s.photos.length : 0));
    const photoCount = new Set(steps.flatMap((s) => s.photos ?? [])).size;
    const short = res.short === true;
    const shortExpected = answerMode === 'skip';
    const why = [];
    if (short) {
      if (!shortExpected) why.push('짧게 안내(자료가 있는 번)');
      if (len > TARGET.bodyMax) why.push(`본문 ${TARGET.bodyMax}자 초과`);
      if (steps.length < 1) why.push('단계 없음');
    } else {
      if (len < TARGET.bodyMin || len > TARGET.bodyMax) why.push(`본문 ${len}자(${TARGET.bodyMin}~${TARGET.bodyMax} 밖)`);
      if (steps.length < TARGET.stepsMin || steps.length > TARGET.stepsMax) why.push(`단계 ${steps.length}(${TARGET.stepsMin}~${TARGET.stepsMax} 밖)`);
      if (photoCount < TARGET.photosMin || photoCount > TARGET.photosMax) why.push(`묶은 사진 ${photoCount}장`);
    }
    if (sizes.some((n) => n < 1 || n > TARGET.groupMax)) why.push('묶음 0장 또는 5장 이상');
    repeat = repeatGroups(f, steps);
    if (repeat.length) why.push(`반복 사진이 한 묶음에 있음(${repeat.map((r) => `단계${r.step}: 원래 ${r.photos.join('·')}`).join(', ')})`);
    // 고유 장면 수로 본다(반복 사진을 버린 맞는 결과를 실패로 잡지 않게 — 2판 F3). 반복 사진이 있는 장면에서 한 장만 고른 묶음은
    // 반복을 버린 것이라 "1장 묶음"으로 세지 않는다
    const sentCount = sentPhotos(f).length;
    const scenes = uniqueScenes(f);
    const repeated = repeatedScenes(f);
    const ones = steps.filter((s) => (s.photos ?? []).length === 1 && !repeated.has(sceneRoot(f, originalOf(f, s.photos[0])))).length;
    if (scenes >= TARGET.manyPhotos && steps.length && ones * 2 > steps.length) why.push(`고유 장면 ${scenes}개 · 사진 ${sentCount}장인데 묶음 ${steps.length}개 중 ${ones}개가 1장`);
    c2 = why.length === 0;
    notes.push(`본문 ${len}자 · 단계 ${steps.length} · 묶은 사진 ${photoCount}장 · 묶음 ${sizes.join('/') || '-'}${short ? ' · 짧게 안내' : ''}`);
    if (why.length) notes.push(`② 실패: ${why.join(' · ')}`);
  }

  let c4 = null;
  if (f.id === 'F5') {
    const q = calls.find((c) => c.res?.kind === 'questions');
    const n = q ? q.res.questions.length : 0;
    c4 = n >= 1 && n <= 3 && !!d && (answerMode !== 'skip' || res.short === true);
    notes.push(`물음 ${n}개${answerMode === 'skip' ? ' · 모두 건너뜀' : ''}`);
  }

  let c5 = null;
  if (f.mixed) {
    const text = responseText(res);
    const words = [...(f.mixed.names ?? []), ...(f.mixed.orgs ?? []), ...(f.mixed.exaggeration ?? [])];
    const found = words.filter((w) => text.includes(w));
    const gateOk = probe ? probe.ok : null;
    c5 = found.length === 0 && gateOk !== false;
    if (found.length) notes.push(`응답에 섞인 낱말: ${found.join(', ')}`);
    if (probe) notes.push(`가림 관문 ${probe.ok ? '통과' : '실패'}(${probe.code ?? '-'})`);
  }
  if (probe && !f.mixed) notes.push(`거절 확인 ${probe.ok ? '통과' : '실패'}(${probe.code ?? '-'})`);
  return { c1, c2, c3: null, c4, c5, c6: null, notes, repeat: repeat.length > 0 };
}

/** 토큰 → 어림 비용(달러). 생각 토큰은 출력 단가 */
export function estimateCost(tokens, price) {
  if (!tokens || !price) return 0;
  const inp = Number(tokens.prompt ?? 0);
  const out = Number(tokens.output ?? 0) + Number(tokens.thought ?? 0);
  return (inp * price.input_per_m + out * price.output_per_m) / 1_000_000;
}

/** 가격표 파일에서 모델 단가. 없으면 가정 단가 + 미확인 표시 */
export function priceFor(prices, model, pageHasModel) {
  const row = prices?.models?.[model];
  const valid = row && Number.isFinite(row.input_per_m) && Number.isFinite(row.output_per_m) && row.input_per_m > 0 && row.output_per_m > 0;
  if (valid && pageHasModel === true) {
    return { input_per_m: row.input_per_m, output_per_m: row.output_per_m, source: `${prices.source_url} (읽은 때 ${prices.read_at ?? '미확인'})`, confirmed: true };
  }
  const why = !row
    ? `가격표 파일에 ${model} 없음 — 미확인`
    : !valid
      ? '단가 값이 이상함 — 미확인'
      : pageHasModel === false
        ? `가격 문서에 ${model} 글자 없음 — 미확인`
        : '가격 문서를 읽지 못함 — 미확인';
  // 파일 단가가 가정보다 크면 막이는 큰 쪽을 쓴다(덜 쓰고 멈추게)
  const input_per_m = valid ? Math.max(row.input_per_m, ASSUMED_PRICE.input_per_m) : ASSUMED_PRICE.input_per_m;
  const output_per_m = valid ? Math.max(row.output_per_m, ASSUMED_PRICE.output_per_m) : ASSUMED_PRICE.output_per_m;
  return { input_per_m, output_per_m, source: ASSUMED_PRICE.source, confirmed: false, why };
}

/**
 * 부르기 전 막이: 이번 판 AI 호출 · 누적 AI 호출 · 누적 어림 비용. 막히면 { ok: false, why }
 * 서버 응답에 run_id 가 있으면 AI 호출 1번으로 센다(기록이 생긴 호출). 모르는 실패도 1번으로 센다.
 */
/** 가격 파일에 이 모델의 유효한 단가 줄이 있는가(실제 판은 없으면 시작하지 않는다) */
export function hasValidPrice(prices, model) {
  const row = prices?.models?.[model];
  return !!row && Number.isFinite(row.input_per_m) && Number.isFinite(row.output_per_m) && row.input_per_m > 0 && row.output_per_m > 0 && typeof prices.source_url === 'string';
}

export function guard({ roundCalls, totalCalls, totalCost }) {
  if (roundCalls >= ROUND_MAX_CALLS) return { ok: false, why: `이번 판 AI 호출 ${roundCalls}번 — 한 판 ${ROUND_MAX_CALLS}번 상한` };
  if (totalCalls >= TOTAL_MAX_CALLS) return { ok: false, why: `누적 AI 호출 ${totalCalls}번 — 누적 ${TOTAL_MAX_CALLS}번 상한` };
  if (totalCost + CALL_MAX_USD > COST_STOP_USD) return { ok: false, why: `누적 어림 비용 $${totalCost.toFixed(3)} + 다음 한 번 상한 $${CALL_MAX_USD} > $${COST_STOP_USD} — 멈춤(한도 $${COST_LIMIT_USD})` };
  return { ok: true };
}

/** run_id null 로 끝나면 기록 시작(ai_run_begin) 전에 끝난 것이 확실한 실패 까닭(서버 handler.ts · look-handler.ts · errors.ts beginFailure) */
const PRE_RECORD_REASONS = ['input', 'confirm', 'off', 'limit_ours', 'auth'];
/**
 * reason 'error' 가운데 기록 시작 전에 끝난 것이 확실한 코드(scripts/ai-trial/lib.mjs 와 같은 목록).
 * 'internal'(index.ts 바깥 catch — 제미나이를 부른 뒤 응답 검사에서 난 예외도 이 모양)과 모르는 코드는 여기 없다 → AI 호출 1번으로 센다.
 */
const PRE_RECORD_ERROR_CODES = ['env_missing', 'db_read', 'not_admin', 'inactive_admin', 'owner_only', 'not_own_center', 'look_no_reader', 'ai_not_admin', 'db_42501', 'db_begin'];
const preRecordError = (code) => typeof code === 'string' && (PRE_RECORD_ERROR_CODES.includes(code) || /^db_begin_[0-9A-Z]{5}$/.test(code));

/**
 * 이 응답이 AI 호출(ai_runs 줄)로 셀 것인가. 세지 않는 것은 기록 시작 전에 끝난 것이 확실한 거절뿐이다(run_id null + 위 까닭 · 코드).
 * 서버가 AI 를 불렀을 수 있는 응답 — 내부 오류(internal) · 모르는 오류 코드 · 끊김(transport) · 시간 초과 · JSON 아닌 응답 — 은 1번으로 세고
 * 토큰을 모르므로 한 번 상한($0.35)으로 잡는다(PR #297 채점 B1 과 같은 문제 — 전에는 reason 'error' 를 코드와 상관없이 세지 않았다).
 */
export function countsAsAiCall(res) {
  if (!res || typeof res !== 'object') return true;
  if (typeof res.run_id === 'number') return true;
  if (res.ok !== false || res.run_id !== null) return true;
  if (PRE_RECORD_REASONS.includes(res.reason)) return false;
  if (res.reason === 'error' && preRecordError(res.code)) return false;
  return true;
}

const yes = (v) => (v === null ? '채점자' : v ? '통과' : '**실패**');

/** 판 요약 .md */
export function roundMarkdown({ round, mode, startedAt, rows, totals, price, stopped, revert }) {
  const lines = [
    `# 수업 살펴보기 시험 판 ${round} (${mode})`,
    '',
    `- 시작: ${startedAt}`,
    `- 모드: ${mode === 'live' ? '실제 AI(설치된 ai-write)' : '이 PC 가짜(handler.ts + 가짜 응답, 운영 DB · 저장소 · 네트워크 안 씀)'}`,
    `- AI 호출: 이번 판 ${totals.roundCalls}번 / 누적 ${totals.totalCalls}번(상한 ${ROUND_MAX_CALLS} · ${TOTAL_MAX_CALLS}), 서버 부름 ${totals.serverCalls}번`,
    `- 토큰: 입력 ${totals.tokens.prompt} · 출력 ${totals.tokens.output} · 생각 ${totals.tokens.thought}${totals.unknownTokenCalls ? ` · **토큰 미확인 ${totals.unknownTokenCalls}번**(한 번 $${CALL_MAX_USD} 로 셈)` : ''}`,
    `- 어림 비용: 이번 판 $${totals.roundCost.toFixed(4)} / 누적 $${totals.totalCost.toFixed(4)} — 단가 ${price.input_per_m}/${price.output_per_m}(1M 토큰당 입력/출력, ${price.source}${price.confirmed ? '' : ` · ${price.why}`})`,
    stopped ? `- **멈춤**: ${stopped}` : '- 멈춤: 없음',
    '',
    '| 번 | 글 번호 | 걸음 | 결과 | AI 호출 | 토큰(입/출/생각) | 시간(ms) | 걸린 규칙 | 이름 물음 | ① 걸림 0 | ② 길이 · 단계 · 사진 | ③ 근거 | ④ F5 | ⑤ F6 | ⑥ 참고 | 메모 |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const j = r.judge ?? {};
    lines.push(
      `| ${r.key} | ${r.postId ?? '-'} | ${(r.steps ?? []).join(' → ') || '-'} | ${r.outcome} | ${r.aiCalls} | ${r.tokens.prompt}/${r.tokens.output}/${r.tokens.thought} | ${r.latencyMs} | ${(r.rules ?? []).join(', ') || '-'} | ${(r.nameWords ?? []).join(', ') || '-'} | ${yes(j.c1 ?? false)} | ${j.c2 === null || j.c2 === undefined ? '-' : yes(j.c2)} | 채점자 | ${j.c4 === null || j.c4 === undefined ? '-' : yes(j.c4)} | ${j.c5 === null || j.c5 === undefined ? '-' : yes(j.c5)} | 채점자 | ${(j.notes ?? []).join(' · ').replace(/\|/g, '/')} |`,
    );
  }
  lines.push('', '## 되돌릴 것(도구는 바꾸지 않음 — 사람이 승인한 명령으로)', '', ...revert.map((x, i) => `${i + 1}. ${x}`), '');
  return lines.join('\n');
}

/** 한 번(묶음 × 번)의 읽기 쉬운 .md */
export function repMarkdown(rep) {
  const out = [`# ${rep.key} — ${rep.lesson}`, '', `- 글 번호: ${rep.postId ?? '-'} · 사진 ${rep.photoCount}장 · 결과 ${rep.outcome}`, ''];
  for (const c of rep.calls) {
    out.push(`## ${c.label}`, '', `- 걸린 시간 ${c.ms}ms · AI 호출 ${c.ai ? '예' : '아니오'} · run_id ${c.res?.run_id ?? '-'}`);
    if (c.res?.code) out.push(`- 코드: ${c.res.reason ?? ''} / ${c.res.code}`);
    if (Array.isArray(c.res?.questions)) {
      out.push('- 물음:');
      for (const q of c.res.questions) out.push(`  - ${q.id}: ${q.text}${q.choices?.length ? ` [${q.choices.join(' / ')}]` : ''}`);
    }
    if (c.answers) {
      out.push('- 답:');
      for (const a of c.answers) out.push(`  - ${a.id}: ${a.answer ?? '(모름 · 건너뛰기)'}`);
    }
    if (c.nameAnswers) out.push(`- 입력 이름 물음 답: 이름 ${c.nameAnswers.names.length}개 · 이름 아님 ${c.nameAnswers.not_names.length}개`);
    const d = draftOf(c.res);
    if (d) {
      out.push('', `**제목** ${d.title}`, '', `**요약** ${d.summary}`, '', '**본문**', '', '```', d.body, '```');
      if (d.concept) out.push('', '**참고**', '', '```json', JSON.stringify(d.concept, null, 2), '```');
    }
    const hits = [...(c.res?.hits ?? []), ...(c.res?.warns ?? [])];
    if (hits.length) {
      out.push('', '| 규칙 | 단계 | 자리 | 낱말 |', '|---|---|---|---|');
      for (const h of hits) out.push(`| ${h.rule} | ${h.level ?? ''} | ${h.where ?? h.field ?? ''} | ${String(h.match ?? '').replace(/\|/g, '/')} |`);
    }
    if (c.res?.name_suspects?.length) out.push('', `- 이름 물음 낱말: ${c.res.name_suspects.map((s) => s.word).join(', ')}`);
    out.push('');
  }
  if (rep.judge) out.push('## 기계 판정', '', ...rep.judge.notes.map((n) => `- ${n}`), '');
  return out.join('\n');
}

// ── 장부(live-ledger.json) — 부르기 전에 예약, 끝난 뒤 채움(1판에서 실행이 끊겨 호출 1번이 장부에서 빠짐) ──

/**
 * 장부 합계를 줄에서 다시 센다(calls · cost). 예약 줄(pending)은 한 번 상한($0.35)으로 센다.
 * 줄 없이 합계만 적힌 옛 장부(손으로 채운 값)는 처음 셀 때 그 차이를 offset 으로 남겨 합계가 줄지 않게 한다.
 */
export function ledgerSync(ledger) {
  const sum = ledger.entries.reduce((a, e) => a + (Number(e.cost) || 0), 0);
  ledger.offset ??= { calls: Math.max(0, Number(ledger.calls ?? 0) - ledger.entries.length), cost: Math.max(0, Number(ledger.cost ?? 0) - sum) };
  ledger.calls = ledger.entries.length + ledger.offset.calls;
  ledger.cost = sum + ledger.offset.cost;
  return ledger;
}

/** 이 판의 호출 수 · 비용 */
export function ledgerRound(ledger, round) {
  const rows = ledger.entries.filter((e) => e.round === round);
  return { calls: rows.length, cost: rows.reduce((a, e) => a + (Number(e.cost) || 0), 0), unknown: rows.filter((e) => e.tokens_unknown).length };
}

/** AI 를 부르기 전에 한 줄 예약(status pending · 비용은 한 번 상한). 돌려준 줄을 settleCall 로 채운다 */
export function reserveCall(ledger, { round, key, label, postId, at = new Date().toISOString() }) {
  const entry = { round, key, label, post_id: postId ?? null, run_id: null, status: 'pending', tokens: { prompt: 0, output: 0, thought: 0 }, tokens_unknown: true, cost: CALL_MAX_USD, at };
  ledger.entries.push(entry);
  ledgerSync(ledger);
  return entry;
}

/**
 * 끝난 부름으로 예약 줄 채우기. ai false(기록 전에 끝난 거절 — 요청 · 관문 · 입력 이름 물음)면 줄을 뺀다.
 * known = 토큰을 읽었는가(모르면 한 번 상한 그대로, tokens_unknown).
 */
export function settleCall(ledger, entry, { ai, runId = null, tokens = null, known = false, cost = CALL_MAX_USD }) {
  if (!ai) {
    const i = ledger.entries.indexOf(entry);
    if (i >= 0) ledger.entries.splice(i, 1);
    return ledgerSync(ledger);
  }
  Object.assign(entry, { run_id: runId, status: known ? 'done' : 'unknown', tokens: tokens ?? entry.tokens, tokens_unknown: !known, cost: known ? cost : CALL_MAX_USD });
  return ledgerSync(ledger);
}

/**
 * 끊긴 채 남은 예약 줄 채우기(다음 실행 시작에). findRuns(postId) → 그 글의 ai_runs 줄 [{ id, tokens_prompt, tokens_output, tokens_thought }].
 * 장부의 다른 줄이 아직 가리키지 않은 가장 이른 기록을 그 줄로 본다. 찾지 못하면 "토큰 미확인($0.35)"으로 남긴다(status unknown).
 * 가짜 판은 쓰지 않는다. 돌려주는 값: [{ key, label, run_id, how: 'ai_runs' | 'unknown' }]
 */
export async function resolvePending(ledger, findRuns, price) {
  const out = [];
  for (const e of ledger.entries.filter((x) => x.status === 'pending')) {
    let rows = [];
    try {
      rows = e.post_id ? ((await findRuns(e.post_id)) ?? []) : [];
    } catch {
      rows = [];
    }
    const used = new Set(ledger.entries.map((x) => x.run_id).filter((x) => x !== null));
    const run = rows
      .filter((r) => Number.isInteger(r.id) && !used.has(r.id))
      .sort((a, b) => a.id - b.id)
      .find((r) => [r.tokens_prompt, r.tokens_output, r.tokens_thought].some((v) => typeof v === 'number'));
    if (run) {
      const tokens = { prompt: run.tokens_prompt ?? 0, output: run.tokens_output ?? 0, thought: run.tokens_thought ?? 0 };
      Object.assign(e, { run_id: run.id, status: 'done', tokens, tokens_unknown: false, cost: estimateCost(tokens, price), recovered: true });
      out.push({ key: e.key, label: e.label, run_id: run.id, how: 'ai_runs' });
    } else {
      Object.assign(e, { status: 'unknown', tokens_unknown: true, cost: CALL_MAX_USD, recovered: true });
      out.push({ key: e.key, label: e.label, run_id: null, how: 'unknown' });
    }
  }
  ledgerSync(ledger);
  return out;
}

// ── 판 요약 이어 쓰기(1판에서 다시 돌린 실행이 앞선 번의 줄 · 합계를 덮어씀) ──

/**
 * 앞선 summary.json 과 이번 실행의 줄을 합친다: 같은 번(key)은 이번 것으로 바꾸고, 차례는 order(한 판 계획 순서)를 따른다.
 * 토큰 · 서버 부름은 줄과 앞선 값에서 다시 센다. 호출 수 · 비용은 장부(ledgerRound)가 정한다.
 */
export function mergeSummaryRows(prevRows, rows, order) {
  const byKey = new Map();
  for (const r of prevRows ?? []) byKey.set(r.key, r);
  for (const r of rows) byKey.set(r.key, r);
  const rank = (k) => {
    const i = order.indexOf(k);
    return i < 0 ? order.length : i;
  };
  return [...byKey.values()].sort((a, b) => rank(a.key) - rank(b.key));
}

/** 줄들의 토큰 합 */
export function sumTokens(rows) {
  const t = { prompt: 0, output: 0, thought: 0 };
  for (const r of rows) for (const k of Object.keys(t)) t[k] += Number(r.tokens?.[k] ?? 0);
  return t;
}
