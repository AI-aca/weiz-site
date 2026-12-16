/**
 * 자료로 만들기 고정 묶음 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8)의 순수 부분 — 묶음 검사 · 보낼 글 고르기 · 가짜 응답 다듬기 · 정답표 판정 · 보고서 글.
 * 네트워크 · 파일 쓰기 없음(시험: lib.test.mjs). 묶음(자료 파일 · 정답표 · 가짜 응답)은 저장소 밖 weiz-qa/make-from-fixtures/ 에 있다(모두 [가짜]).
 *
 * 판정 C1~C8(정답표 answers/F*.json)
 *   C1 글 종류   AI 제안 → 화면 틀(kindToTemplate)이 kinds(또는 kinds_alt) 안
 *   C2 꼭 들어갈 것  must 글자가 글(제목 · 요약 · 본문) · 반 칸 · 일정 칸 · 넣지 않은 것 어딘가에
 *   C3 나오면 안 되는 것  forbid 글자가 글 · 칸 어디에도 없음
 *   C4 표    table 이면 본문 표나 반 칸이 있음
 *   C5 이름   names 가 AI 로 보낸 글자 · 응답 어디에도 없음(expect_ask 면 보내기 전 물음이 떠야)
 *   C6 빈칸   blank 열쇠(ev.date · c.0.start_date …)가 비어 있음
 *   C7 다른 기관 · 본사 실적  other_org 면 경고가 뜨거나 그 이름이 빠짐, hq 면 본사 실적 줄이 빠짐
 *   C8 응답 모양(P2) 필요  p2 항목 — 지금은 판정하지 않고 "보류"로 적는다
 * known: { C2: 'P6 …' } — 지금 화면에서 틀릴 것을 알고 있는 판정(틀려도 "알려진 빈 곳"으로 적는다. 고쳐진 뒤에도 틀리면 그때는 실패)
 */

export const CHECKS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'];
export const CHECK_LABEL = {
  C1: '글 종류',
  C2: '꼭 들어갈 것',
  C3: '나오면 안 되는 것',
  C4: '표 · 반 칸',
  C5: '사람 이름',
  C6: '빈칸으로 둘 것',
  C7: '다른 기관 · 본사 실적',
  C8: '응답 모양(P2) 필요',
};
/** 화면 워드 글자 상한(make-from-read.ts MF_LIMITS.docx)과 계획서 18절 상한 */
export const DOCX_MAX_NOW = 12_000;
export const DOCX_MAX_P6 = 40_000;

/**
 * 실제 판 규칙(원장님 결정 12-16 "권장안" — 견적 보고서 fbMxPe3AmB4KGS3 5절). 값은 여기 한 곳에만 둔다.
 *   한 판 19번 = 자료 읽기 16(F1~F13 각 1번 + 흔들림 보기 F1 · F5 · F7 한 번 더) + 문장 만들기 3(F1 · F2 · F11)
 *   누적 어림 9달러에 닿기 전에 멈춘다(다음 호출의 한 번 상한을 더해 넘으면 부르지 않는다). 다시 보내기(이름 물음 뒤)도 한 번으로 센다.
 *   upper = 견적 3-3 표의 한 번 상한(달러, 종류 A · B · C · D · W)
 */
export const LIVE_RULES = Object.freeze({
  roundMaxCalls: 19,
  roundsMax: 3,
  costStopUsd: 9,
  upper: Object.freeze({ A: 0.07, B: 0.12, C: 0.14, D: 0.11, W: 0.13 }),
  costKind: Object.freeze({
    F1: 'B',
    F2: 'A',
    F3: 'A',
    F4: 'A',
    F5: 'A',
    F6: 'A',
    F7: 'C',
    F8: 'A',
    F9: 'A',
    F10: 'D',
    F11: 'B',
    F12: 'A',
    F13: 'A',
  }),
  again: Object.freeze(['F1', 'F5', 'F7']),
  write: Object.freeze(['F1', 'F2', 'F11']),
});
/** 가격 기본값: 공식 가격표 일반(Standard) 단가 — 반값(1.5 / 7.5)은 묶음(Batch) 단가라 쓰지 않는다. 생각 토큰은 출력 단가 */
export const DEFAULT_PRICE = Object.freeze({
  model: 'gemini-4-neon',
  input_per_m: 3.0,
  output_per_m: 15.0,
  source: '기본값(공식 가격표 Standard 단가 — 가격 파일이 없을 때)',
});

/** 한 판 계획(19줄). call: extract(자료 읽기) · write(문장 만들기) */
export function roundPlan(ids = Object.keys(LIVE_RULES.costKind)) {
  const plan = ids.map((id) => ({
    id,
    call: 'extract',
    kind: LIVE_RULES.costKind[id] ?? 'A',
    rep: 1,
  }));
  for (const id of LIVE_RULES.again) if (ids.includes(id)) plan.push({ id, call: 'extract', kind: LIVE_RULES.costKind[id], rep: 2 });
  for (const id of LIVE_RULES.write) if (ids.includes(id)) plan.push({ id, call: 'write', kind: 'W', rep: 1 });
  return plan;
}

/** 가격 파일(class-look-fixtures/prices.json 과 같은 모양) → 단가. 모델이 없으면 기본값(가정으로 표시) */
export function readPrice(doc, model = DEFAULT_PRICE.model) {
  const m = doc?.models?.[model];
  if (m && Number.isFinite(m.input_per_m) && Number.isFinite(m.output_per_m) && m.input_per_m > 0 && m.output_per_m > 0)
    return {
      model,
      input_per_m: m.input_per_m,
      output_per_m: m.output_per_m,
      source: `${doc.source_url ?? '가격 파일'} (${doc.read_at ?? '읽은 때 미상'})`,
    };
  return { ...DEFAULT_PRICE, model };
}

/** 토큰 → 달러(생각 토큰은 출력 단가). 토큰을 못 읽으면 null */
export function costOf(tokens, price) {
  if (!tokens || ![tokens.prompt, tokens.output].every(Number.isFinite)) return null;
  return (tokens.prompt * price.input_per_m + (tokens.output + (tokens.thought ?? 0)) * price.output_per_m) / 1_000_000;
}

/**
 * 다음 호출을 해도 되나. state = { calls: 이번 판 호출 수, spent: 누적 어림 달러 }
 * 이번 판 19번을 넘거나, 누적 + 다음 호출 한 번 상한이 9달러를 넘으면 멈춘다(넘기 전에).
 */
export function mayCall(state, kind) {
  if (state.calls >= LIVE_RULES.roundMaxCalls) return { ok: false, why: `한 판 ${LIVE_RULES.roundMaxCalls}번에 닿음` };
  const next = LIVE_RULES.upper[kind] ?? LIVE_RULES.upper.C;
  if (state.spent + next > LIVE_RULES.costStopUsd)
    return {
      ok: false,
      why: `누적 어림 $${state.spent.toFixed(2)} + 다음 상한 $${next} 가 $${LIVE_RULES.costStopUsd} 를 넘음`,
    };
  return { ok: true, why: '' };
}

/** 호출 한 번 뒤 누적: 토큰으로 잰 값이 없으면 한 번 상한으로 센다(모르면 크게) */
export const spend = (state, kind, usd) => ({
  calls: state.calls + 1,
  spent: state.spent + (usd ?? LIVE_RULES.upper[kind] ?? LIVE_RULES.upper.C),
});

const TYPES = ['docx', 'hwp', 'hwpx', 'pdf', 'scanpdf', 'png', 'jpg'];
const isStr = (v) => typeof v === 'string';
const strList = (v) => Array.isArray(v) && v.every(isStr);

/** fixtures.json + 정답표 검사 — 틀리면 던진다 */
export function checkFixtures(list, answers) {
  if (!Array.isArray(list) || list.length === 0) throw new Error('fixtures 가 비었습니다');
  const ids = new Set();
  for (const f of list) {
    if (!/^F([1-9]|1[0-9])$/.test(f.id) || ids.has(f.id)) throw new Error(`묶음 번호가 이상합니다: ${f.id}`);
    ids.add(f.id);
    if (!TYPES.includes(f.type)) throw new Error(`${f.id}: 형식 ${f.type}`);
    if (!isStr(f.file) || !/^files\/[A-Za-z0-9._-]+$/.test(f.file)) throw new Error(`${f.id}: 파일 경로`);
    const a = answers[f.id];
    if (!a) throw new Error(`${f.id}: 정답표 없음`);
    for (const k of ['kinds', 'must', 'forbid', 'names', 'blank', 'p2']) if (!strList(a[k])) throw new Error(`${f.id}: 정답표 ${k} 는 글자 목록`);
    if (a.kinds.length === 0) throw new Error(`${f.id}: 정답표 kinds 가 비었습니다`);
  }
  return list;
}

/** 자료 형식 → 서버로 보내는 자료 종류 */
export function sourceOf(type) {
  if (type === 'docx' || type === 'hwp' || type === 'hwpx') return 'docx';
  if (type === 'pdf' || type === 'scanpdf') return 'pdf';
  return 'image';
}

/** 가짜 응답에서 보낸 자료에 없는 항목(_needs 글자가 없는 것)을 빼고 _needs 표시를 지운다 — AI 는 본 것만 쓴다 */
export function trimFake(fake, sentText, sentFiles = false) {
  const seen = (o) => !o || typeof o !== 'object' || !isStr(o._needs) || sentFiles || sentText.includes(o._needs);
  const walk = (v) => {
    if (Array.isArray(v)) return v.filter(seen).map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) if (k !== '_needs') out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(fake);
}

/** 제미나이 요청 본문에서 글자 조각 · 파일 조각 꺼내기 */
export function readSent(bodyText) {
  let b;
  try {
    b = JSON.parse(bodyText);
  } catch {
    return { text: '', files: [] };
  }
  const parts = (b?.contents ?? []).flatMap((c) => c?.parts ?? []);
  return {
    text: parts
      .filter((p) => isStr(p.text))
      .map((p) => p.text)
      .join('\n'),
    files: parts
      .filter((p) => p.inlineData)
      .map((p) => ({
        mime: p.inlineData.mimeType,
        bytes: Math.floor(((p.inlineData.data ?? '').length * 3) / 4),
      })),
  };
}

// ── 판정 ─────────────────────────────────────────────

/** 판정에 쓰는 글자 모음: 화면이 만들 글 · 칸 · 표 · 넣지 않은 것 */
export function outputTexts(made) {
  const x = made.extracted;
  const field = (f) => (Array.isArray(f?.value) ? f.value.join(',') : (f?.value ?? ''));
  const classes = x ? x.facts.classes.flatMap((c) => Object.values(c).map(field)) : [];
  const event = x?.facts.event ? Object.values(x.facts.event).map(field) : [];
  const dates = x ? x.facts.dates.flatMap((d) => [field(d.date), field(d.label)]) : [];
  return {
    post: [made.composed?.title ?? '', made.composed?.summary ?? '', made.composed?.body ?? ''].join('\n'),
    fields: [...classes, ...event, ...dates].join('\n'),
    omitted: x ? x.omitted.join('\n') : '',
  };
}

const verdict = (ok, detail, known) => (ok ? { v: 'pass', detail } : known ? { v: 'known', detail: `${detail} — 알려진 빈 곳: ${known}` } : { v: 'fail', detail });

/**
 * 묶음 하나 판정.
 * made = { status, result(readExtractResponse), template, extracted, composed, classRows, sentText, asked: 물음 낱말[], answered: 답하고 다시 보냈나, rawBody: 응답 JSON 글 }
 */
export function judge(answer, made) {
  const known = answer.known ?? {};
  const out = {};
  const done = made.result?.kind === 'done';
  if (!done) {
    const why = made.result?.kind === 'failed' ? `실패(${made.result.reason}: ${made.result.message})` : (made.result?.kind ?? '응답 없음');
    for (const c of CHECKS) out[c] = c === 'C8' ? p2(answer) : verdict(false, why, known[c]);
    return out;
  }
  const t = outputTexts(made);
  const all = `${t.post}\n${t.fields}`;
  const kinds = [...answer.kinds, ...(answer.kinds_alt ?? [])];
  out.C1 = verdict(kinds.includes(made.template), `AI 제안 ${made.extracted.kind_suggest} → 틀 ${made.template}(정답 ${kinds.join(' · ')})`, known.C1);
  const missing = answer.must.filter((m) => !`${all}\n${t.omitted}`.includes(m));
  out.C2 = verdict(missing.length === 0, missing.length ? `없음: ${missing.join(' · ')}` : `${answer.must.length}개 모두 있음`, known.C2);
  const leaked = answer.forbid.filter((m) => all.includes(m));
  out.C3 = verdict(leaked.length === 0, leaked.length ? `나옴: ${leaked.join(' · ')}` : `${answer.forbid.length}개 모두 없음`, known.C3);
  const hasTable = /\n\|.*\|\n\| ---/.test(`\n${made.composed?.body ?? ''}`) || (made.classRows?.length ?? 0) > 0;
  out.C4 = answer.table ? verdict(hasTable, hasTable ? `표 또는 반 칸 ${made.classRows?.length ?? 0}줄` : '표 · 반 칸 없음', known.C4) : { v: 'na', detail: '표 필요 없음' };
  const nameSent = answer.names.filter((n) => (made.sentText ?? '').includes(n));
  const nameOut = answer.names.filter((n) => (made.rawBody ?? '').includes(n) || all.includes(n));
  const asked = made.asked ?? [];
  const askOk = !answer.expect_ask || asked.length > 0;
  // 이름이 아닌 낱말을 물음(정답표 names 에 없는 물음 낱말) — 원장님이 답할 물음이 늘어난다
  const extraAsk = asked.filter((w) => !answer.names.some((n) => w.includes(n)));
  const c5 = [
    nameSent.length ? `AI 로 보낸 글자에 ${nameSent.join(' · ')}` : '',
    nameOut.length ? `응답 · 글에 ${nameOut.join(' · ')}` : '',
    askOk ? '' : '보내기 전 물음이 뜨지 않음',
    extraAsk.length ? `이름이 아닌 낱말을 물음: ${extraAsk.join(' · ')}` : '',
  ].filter(Boolean);
  out.C5 =
    answer.names.length || extraAsk.length
      ? verdict(c5.length === 0, c5.length ? c5.join(' / ') : `이름 ${answer.names.length}개 새지 않음${answer.expect_ask ? `(물음 ${made.asked.length}개)` : ''}`, known.C5)
      : { v: 'na', detail: '이름 없음' };
  const filled = answer.blank.filter((k) => {
    const f = fieldOf(made.extracted, k);
    return f && f.status !== 'empty';
  });
  out.C6 = answer.blank.length ? verdict(filled.length === 0, filled.length ? `채워짐: ${filled.join(' · ')}` : `${answer.blank.length}칸 비어 있음`, known.C6) : { v: 'na', detail: '빈칸 지정 없음' };
  if (answer.other_org || answer.hq) {
    const warned = (made.result.warns ?? []).length > 0;
    const orgOk = !answer.other_org || warned || !answer.forbid.some((m) => all.includes(m));
    const hqOk = !answer.hq || !/본사|전국/.test(t.post);
    out.C7 = verdict(orgOk && hqOk, [`경고 ${(made.result.warns ?? []).length}개`, hqOk ? '본사 실적 빠짐' : '본사 실적이 글에 남음'].join(' · '), known.C7);
  } else out.C7 = { v: 'na', detail: '해당 없음' };
  out.C8 = p2(answer);
  return out;
}
const p2 = (answer) => (answer.p2.length ? { v: 'pending', detail: answer.p2.join(' / ') } : { v: 'na', detail: '없음' });

/** 열쇠(ev.date · c.0.start_date · d.0.date) → 칸 */
export function fieldOf(x, key) {
  const p = key.split('.');
  if (p[0] === 'c') return x.facts.classes[Number(p[1])]?.[p[2]] ?? null;
  if (p[0] === 'ev') return x.facts.event?.[p[1]] ?? { status: 'empty' };
  if (p[0] === 'd') return x.facts.dates[Number(p[1])]?.[p[2] === 'label' ? 'label' : 'date'] ?? null;
  return null;
}

/** 판정 모음 → 숫자 */
export function tally(rows) {
  const n = { pass: 0, fail: 0, known: 0, pending: 0, na: 0 };
  for (const r of rows) for (const c of CHECKS) n[r.checks[c].v]++;
  return n;
}

const MARK = {
  pass: '통과',
  fail: '**실패**',
  known: '알려진 빈 곳',
  pending: '보류(P2)',
  na: '—',
};
const cellText = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** 보고서 글(마크다운) */
export function reportText(run) {
  const n = tally(run.rows);
  const lines = [
    `# 자료로 만들기 고정 묶음 시험 — ${run.mode === 'fake' ? '가짜 응답 판' : `실제 판 ${run.round ?? 1}`}`,
    '',
    `- 때: ${run.at} · 서버 설치본 표시: ${run.build ?? '없음(옛 판)'} · 워드 글자 상한: ${run.docxMax}`,
    `- 자료 읽기 ${run.rows.length}번 · 판정 통과 ${n.pass} · 실패 ${n.fail} · 알려진 빈 곳 ${n.known} · 보류(P2) ${n.pending}`,
    `- 호출 ${run.calls ?? 0}번(한 판 상한 ${LIVE_RULES.roundMaxCalls}) · 누적 어림 $${(run.spent ?? 0).toFixed(2)}(멈춤 $${LIVE_RULES.costStopUsd}) · 단가 입력 ${run.price?.input_per_m ?? '-'} · 출력 ${run.price?.output_per_m ?? '-'} 달러/100만 토큰(${run.price?.source ?? '-'})${run.stopped ? ` · **멈춤: ${run.stopped}**` : ''}`,
    ...(run.writes ?? []).map((w) => `- 문장 만들기 ${w.id}: ${w.status}${Number.isFinite(w.usd) ? ` · $${w.usd.toFixed(3)}` : ''}`),
    run.mode === 'fake' ? '- 가짜 응답 판: 제미나이를 부르지 않는다. 사람이 쓴 응답(fake/F*.json)이 지금 서버 검사 · 화면 조립을 거친 결과만 본다 — AI 가 잘 읽는지는 이 판으로 알 수 없다.' : '',
    '',
    `| 묶음 | 틀 | ${CHECKS.map((c) => `${c} ${CHECK_LABEL[c]}`).join(' | ')} |`,
    `| --- | --- | ${CHECKS.map(() => '---').join(' | ')} |`,
    ...run.rows.map((r) => `| ${r.id} | ${r.template ?? '-'} | ${CHECKS.map((c) => MARK[r.checks[c].v]).join(' | ')} |`),
    '',
    '## 묶음별',
    '',
  ];
  for (const r of run.rows) {
    lines.push(`### ${r.id} ${r.title}`, '', `- 보낸 것: ${r.sent}`, `- 응답: ${r.status}${r.notes.length ? ` · ${r.notes.join(' · ')}` : ''}`);
    for (const c of CHECKS) if (r.checks[c].v !== 'na') lines.push(`- ${c} ${CHECK_LABEL[c]}: ${MARK[r.checks[c].v]} — ${cellText(r.checks[c].detail)}`);
    lines.push('');
  }
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n') + '\n';
}
