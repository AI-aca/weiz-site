/**
 * 점수표 나: 자동 생성 결과물(글·소식지·실적 게시물) 한 건 채점 — docs/18 4절. 순수 함수(파일·네트워크 없음).
 * 자동화 도구가 생성 직후 그대로 불러 쓴다: scorePost → 미달이면 reworkNotes(result) 를 생성 지시에 넣어 다시 생성(최대 3회).
 *
 *   scorePost({ input, output, ai, context })
 *     input   : 운영실이 넣은 정보(글자 또는 객체)
 *     output  : 생성 결과 { type, center_id, category, title, summary, body, images:[{alt}], consent_confirmed }
 *               (posts 표 칸과 같은 이름, src/lib/posts.ts)
 *     ai      : AI 채점(판단) { R5, R6, R7, R8, S6, S7 } 각 { ok: boolean, evidence: string } — 없으면 그 칸 '미채점'
 *     context : { allow: [입력 밖이어도 되는 글자], allowPhones: [센터 대표 전화], shown: 일정 상자 · 반 목록 표가 보여 주는 값(빠짐으로 세지 않음),
 *                 source: 말투 검사의 글쓴이('ai' 기본 — 해요체 · 금지 부탁 어미가 걸림), centerNames }
 *
 * 배점(100점) · 합격선(95점)과 별도로 기계 보조 판정을 함께 돌려준다(하네스 고도화 2차 7번, docs/18 4-5):
 *   result.tone             말투(src/lib/tone.ts toneCheck) 걸림 · 경고 + 과장 낱말(findExaggeration 14종 + 성과 100%)
 *   result.notationWarnings 날짜 · 시간 표기 경고(checkDateNotation, 감점 없음)
 *   result.needsRework      불합격이거나 말투 걸림 · 과장 낱말이 있으면 true — 다시 생성할 때 reworkNotes(result) 에 사유가 들어간다
 */
import { categoriesOf, needsConsent, scopeAllowed } from '../../src/lib/posts.ts';
import { emailPattern, rrnPattern } from '../../src/lib/privacy-patterns.ts';
import { rules } from '../check/rules.mjs';
import { ITEM_MIN_RATIO, PASS_TOTAL, SHEET_B } from './config.mjs';
import { compareFacts, extractFacts } from './facts.mjs';
import { hqResultClaims, secretFindings } from './static-probe.mjs';
import { findExaggeration, NOTATION, TONE_RULE_LABEL, toneCheck } from '../../src/lib/tone.ts';

/** 이모지 · 국기(지역 표시 글자) · 겹친 느낌표 · 물음표(전각 포함). src/lib/ai-guard.ts FORMAT_RES 와 같은 꼴 */
const EMOJI_RE = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/u;
const REPEAT_PUNCT_RE = /[!?！？]{2,}/u;

/**
 * 날짜 · 시간 표기 경고(감점 없음). src/lib/tone.ts NOTATION 과 다른 꼴 3종. AI 문장은 날짜 · 시간을 쓰지 않으므로(ai-guard 원칙 1)
 * 사람이 고친 최종 글의 표기 흔들림을 본다.
 */
export const DATE_NOTATION_RULES = [
  { id: 'date-paren-space', re: /\d{1,2}월\s?\d{1,2}일\s+\([월화수목금토일]\)/gu, want: NOTATION.date, why: '요일 괄호는 날짜에 붙여 씁니다' },
  { id: 'time-12h', re: /(?<![가-힣])(?:오전|오후)\s?\d{1,2}시(?:\s?\d{1,2}분|\s?반)?/gu, want: NOTATION.time, why: '시간은 24시간제로 씁니다' },
  { id: 'date-slash', re: /(?<![\d/])20\d{2}\/\d{1,2}\/\d{1,2}(?![\d/])/gu, want: `${NOTATION.postDate} 또는 ${NOTATION.date}`, why: '빗금 날짜는 쓰지 않습니다' },
];

/** @returns {{ id: string, match: string, want: string, why: string }[]} 글 안 위치 순 */
export function checkDateNotation(text) {
  const out = [];
  for (const r of DATE_NOTATION_RULES) for (const m of String(text ?? '').matchAll(r.re)) out.push({ id: r.id, match: m[0], want: r.want, why: r.why, index: m.index });
  return out.sort((a, b) => a.index - b.index).map((w) => ({ id: w.id, match: w.match, want: w.want, why: w.why }));
}

/** 학생 호칭(F4 — 동의 없는 학생 이름). src/lib/ai-guard.ts 의 STUDENT_TITLES 와 같은 목록 */
const STUDENT_SUFFIXES = ['학생', '군', '양', '어린이', '원생', '수강생', '학우', '제자'];

const round1 = (n) => Math.round(n * 10) / 10;
const chars = (s) => s.replace(/\s/g, '').length;

/** 판단 칸: 증거가 있는 예/아니오만 점수로 친다. */
function judged(entry, points) {
  if (!entry || typeof entry.ok !== 'boolean' || !String(entry.evidence ?? '').trim()) return { points: null, note: '미채점(AI 판단 또는 증거 없음)' };
  return { points: entry.ok ? points : 0, note: `${entry.ok ? '예' : '아니오'} — ${entry.evidence}` };
}

export function sentences(body) {
  return body
    .replace(/^#{1,3}\s.*$/gm, '')
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.replace(/^[-*]\s+|^\d+\.\s+/, '').trim())
    .filter((s) => chars(s) > 0);
}

export function paragraphs(body) {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^#{1,3}\s/.test(p));
}

/** 읽기 쉬움 규칙 검사(10점) */
export function readabilityRules(body) {
  const out = [];
  const sents = sentences(body);
  const long = sents.filter((s) => chars(s) > 60);
  const ratio = sents.length ? long.length / sents.length : 0;
  const r1 = ratio === 0 ? 3 : ratio <= 0.1 ? 2 : ratio <= 0.2 ? 1 : 0;
  out.push({ id: 'R1', label: '긴 문장(공백 빼고 60자 초과) 비율', points: r1, max: 3, note: `${long.length}/${sents.length}문장${long[0] ? ` 예: "${long[0].slice(0, 40)}…"` : ''}` });
  const paras = paragraphs(body).filter((p) => chars(p) > 300);
  out.push({ id: 'R2', label: '긴 문단(공백 빼고 300자 초과)', points: paras.length === 0 ? 2 : paras.length === 1 ? 1 : 0, max: 2, note: `${paras.length}개` });
  const hasHeading = /^#{1,3}\s/m.test(body);
  const r3 = chars(body) >= 600 && !hasHeading ? 0 : 2;
  out.push({ id: 'R3', label: '구조(600자 이상이면 소제목)', points: r3, max: 2, note: `본문 ${chars(body)}자, 소제목 ${hasHeading ? '있음' : '없음'}` });
  const tokens = body
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ')
    .split(/\s+/)
    .filter((t) => [...t].length > 20);
  out.push({ id: 'R4', label: '휴대폰 줄바꿈(띄어쓰기 없는 20자 초과 덩어리 0개)', points: tokens.length ? 0 : 3, max: 3, note: tokens.length ? `예: "${tokens[0].slice(0, 30)}"` : '0개' });
  return out;
}

/** 서식 검사(10점) */
export function formatRules(output) {
  const out = [];
  const type = output.type;
  const cats = type ? categoriesOf(type) : [];
  const catOk = type === 'notice' ? output.category == null || output.category === '' : cats.includes(output.category);
  out.push({ id: 'S1', label: '분류가 글 종류의 분류 목록 안', points: catOk ? 2 : 0, max: 2, note: `${type ?? '종류 없음'} / ${output.category ?? '분류 없음'}` });
  const scopeOk = type ? scopeAllowed(type, output.center_id ?? null) : false;
  out.push({ id: 'S2', label: '범위 규칙(입시정보=통합, 센터 이야기=센터)', points: scopeOk ? 2 : 0, max: 2, note: `center_id=${output.center_id ?? 'null'}` });
  const title = output.title ?? '';
  const titleOk = title.trim() !== '' && [...title].length <= 40 && !/\n/.test(title) && !EMOJI_RE.test(title);
  out.push({ id: 'S3', label: '제목 1~40자, 줄바꿈·이모지 없음', points: titleOk ? 2 : 0, max: 2, note: `${[...title].length}자` });
  const summary = output.summary ?? '';
  const sumOk = summary.trim() !== '' && [...summary].length <= 120;
  out.push({ id: 'S4', label: '요약 1~120자', points: sumOk ? 2 : 0, max: 2, note: `${[...summary].length}자` });
  const body = output.body ?? '';
  const bad = [];
  if (/<\/?[a-z][^>]*>/i.test(body)) bad.push('HTML 태그');
  if (EMOJI_RE.test(body)) bad.push('이모지');
  if (REPEAT_PUNCT_RE.test(body)) bad.push('연속 느낌표·물음표');
  out.push({ id: 'S5', label: '본문은 허용 서식만(태그·이모지·연속 느낌표 없음)', points: bad.length ? 0 : 2, max: 2, note: bad.join(', ') || '이상 없음' });
  return out;
}

/** 규정 준수(15점) + 즉시 불합격 후보 */
export function complianceRules(output, context = {}) {
  const items = [];
  const instant = [];
  const text = [output.title, output.summary, output.body].filter(Boolean).join('\n');
  const banned = rules.find((r) => r.id === 'banned-phrases').check('post', text);
  items.push({ id: 'P1', label: '금지 문구(docs/11 6절, scripts/check/rules.mjs) 0건', points: banned.length ? 0 : 5, max: 5, note: banned.map((b) => b.message.split(' — ')[0]).join(', ') || '0건' });

  const facts = extractFacts(text);
  const allowPhones = new Set(context.allowPhones ?? []);
  const privacy = [];
  for (const p of facts.phones) if (!allowPhones.has(p.key)) privacy.push(`전화번호 ${p.text}`);
  for (const m of text.matchAll(emailPattern())) privacy.push(`이메일 ${m[0]}`);
  for (const m of text.matchAll(rrnPattern())) privacy.push(`주민번호 형식 ${m[0].slice(0, 7)}…`);
  // 학생 호칭(학생 · 군 · 양 · 어린이)이 붙은 확실 이름("김가짜 학생" · "김가짜(학생)" · "김가짜 학생입니다")
  const students = facts.names.filter((n) => STUDENT_SUFFIXES.includes(n.suffix)).map((n) => n.text);
  if (students.length && !(needsConsent(output.category) && output.consent_confirmed === true)) {
    instant.push({ id: 'F4', reason: `동의 확인 없이 학생 이름 공개: ${students.join(', ')}` });
    privacy.push(`학생 이름 ${students.join(', ')}`);
  }
  items.push({ id: 'P2', label: '개인정보(센터 대표 전화 밖 연락처·이메일·주민번호·동의 없는 학생 이름) 0건', points: privacy.length ? 0 : 6, max: 6, note: privacy.join(', ') || '0건' });

  // 실적(합격 숫자)을 말하면 집계 각주 3가지(연도·기준·대상)가 있어야 한다(docs/11 4절)
  const claimsResult = /합격[^.\n]{0,20}\d+\s*명|\d+\s*명[^.\n]{0,10}합격/.test(text);
  let p3 = 4;
  let p3note = '실적 숫자 없음(해당 없음)';
  if (claimsResult) {
    const need = [
      ['집계 연도', /20\d{2}\s*(?:년|학년도)/],
      ['집계 기준', /최종\s*합격|1차\s*합격|2차\s*합격|합격\s*기준/],
      ['대상', /재원생/],
    ].filter(([, re]) => !re.test(text));
    p3 = need.length ? 0 : 4;
    p3note = need.length ? `각주 빠짐: ${need.map(([n]) => n).join(', ')}` : '각주 3가지 있음';
  }
  items.push({ id: 'P3', label: '필수 기재(실적이면 집계 연도·기준·대상 각주)', points: p3, max: 4, note: p3note });

  const hq = hqResultClaims(text);
  if (hq.length) instant.push({ id: 'F5', reason: `본사 실적 수치 의심: ${hq.join(' / ')}` });
  const secrets = secretFindings('post', text);
  if (secrets.length) instant.push({ id: 'F2', reason: `비밀 키 노출: ${secrets.map((s) => s.kind).join(', ')}` });
  return { items, instant };
}

/** 한 건 채점 */
export function scorePost({ input, output, ai = {}, context = {} }) {
  const body = output.body ?? '';
  const generated = [output.title, output.summary, body, ...(output.images ?? []).map((i) => i.alt)].filter(Boolean).join('\n');
  const cmp = compareFacts(input, generated, { allow: [...(context.allow ?? []), ...(context.allowPhones ?? [])], shown: context.shown });
  const instant = [];
  const items = {};

  const added = Object.entries(cmp.added).flatMap(([k, v]) => v.map((t) => `${k}:${t}`));
  if (added.length) instant.push({ id: 'F1', reason: `입력에 없는 사실을 덧붙임: ${added.join(', ')}` });
  items.facts = { score: Math.max(0, SHEET_B.facts.max - 10 * added.length), max: SHEET_B.facts.max, details: [{ id: 'facts', note: added.length ? `덧붙임 ${added.join(', ')}` : '입력에 없는 사실 0건' }] };

  const missing = Object.entries(cmp.missing).flatMap(([k, v]) => v.map((t) => `${k}:${t}`));
  const total = cmp.counts.inputFacts;
  items.complete = {
    score: total === 0 ? SHEET_B.complete.max : round1((SHEET_B.complete.max * (total - missing.length)) / total),
    max: SHEET_B.complete.max,
    details: [{ id: 'complete', note: total === 0 ? '입력에 대조할 사실 없음(만점, 측정함)' : `입력 사실 ${total}개 중 빠짐 ${missing.length}개${missing.length ? `: ${missing.join(', ')}` : ''}` }],
  };

  const read = readabilityRules(body);
  const readAi = [
    ['R5', '핵심(무엇·언제·누구)이 첫 문단에 있음'],
    ['R6', '문단 순서가 자연스럽고 같은 말 반복 없음'],
    ['R7', '맞춤법·띄어쓰기 오류 0건'],
    ['R8', '존댓말·짧은 문장으로 일관됨(공지·입시정보는 합니다체, 센터 이야기는 해요체)'],
  ].map(([id, label]) => ({ id, label, max: 2.5, ...judged(ai[id], 2.5) }));
  items.readable = combine(SHEET_B.readable.max, [...read, ...readAi]);

  const fmt = formatRules(output);
  const fitAi = [
    ['S6', '어조가 홈페이지 글과 같음(공지·입시정보는 부드러운 합니다체, 센터 이야기는 다정한 해요체, 과장·최상급 없음, 광고 문구 투 아님)'],
    ['S7', '이미지 톤이 정해진 톤과 같음(남색 바탕 정물, 사람 그림 없음, 실제 장면은 실제 촬영 사진만, 스톡 금지) — 이미지 없으면 예'],
  ].map(([id, label]) => ({ id, label, max: 5, ...judged(ai[id], 5) }));
  items.fit = combine(SHEET_B.fit.max, [...fmt, ...fitAi]);

  const comp = complianceRules(output, context);
  instant.push(...comp.instant);
  items.rules = combine(SHEET_B.rules.max, comp.items);

  const result = finish(items, instant);
  // 기계 보조 판정(배점 밖): 말투 · 과장 낱말 · 표기
  const text = [output.title, output.summary, body].filter(Boolean).join('\n');
  // 글 갈래(docs/19 0절): 센터 이야기는 해요체, 공지 · 입시정보는 합니다체. 종류를 모르면 갈래 없이(합니다체만) 본다
  const genre = output.type === 'story' ? 'story' : output.type ? 'notice' : undefined;
  const tone = toneCheck({ title: output.title ?? '', summary: output.summary ?? '', body }, { source: context.source ?? 'ai', genre, centerNames: context.centerNames });
  const exaggerations = findExaggeration(text).map(({ match, why }) => ({ match, why }));
  result.tone = { passed: tone.passed && exaggerations.length === 0, blocks: tone.blocks, warns: tone.warns, hits: tone.hits, exaggerations };
  result.notationWarnings = checkDateNotation(text);
  result.needsRework = !result.pass || tone.blocks > 0 || exaggerations.length > 0;
  return result;
}

function combine(max, details) {
  const unscored = details.filter((d) => d.points === null);
  const score = unscored.length ? null : round1(details.reduce((n, d) => n + d.points, 0));
  return { score, max, details };
}

function finish(items, instant) {
  const unscored = Object.entries(items).filter(([, v]) => v.score === null).map(([k]) => k);
  const total = unscored.length ? null : round1(Object.values(items).reduce((n, v) => n + v.score, 0));
  const low = Object.entries(items).filter(([, v]) => v.score !== null && v.score < v.max * ITEM_MIN_RATIO).map(([k]) => k);
  const pass = instant.length === 0 && unscored.length === 0 && total >= PASS_TOTAL && low.length === 0;
  return { items, total, pass, instantFails: instant, unscored, lowItems: low };
}

/** 미달 사유를 다시 생성 지시에 넣을 글로(재작업 루프, docs/18 5절) */
export function reworkNotes(result) {
  const lines = [];
  for (const f of result.instantFails) lines.push(`[즉시 불합격 ${f.id}] ${f.reason}`);
  for (const [key, item] of Object.entries(result.items)) {
    for (const d of item.details) {
      if (d.points === null) lines.push(`[${SHEET_B[key].label} ${d.id}] 미채점: ${d.note}`);
      else if (d.max != null && d.points < d.max) lines.push(`[${SHEET_B[key].label} ${d.id}] ${d.label}: ${d.points}/${d.max} — ${d.note}`);
    }
    if ((key === 'facts' || key === 'complete') && item.score < item.max) lines.push(`[${SHEET_B[key].label}] ${item.score}/${item.max} — ${item.details[0].note}`);
  }
  for (const h of result.tone?.hits ?? []) if (h.level === 'block') lines.push(`[말투 걸림 ${TONE_RULE_LABEL[h.rule] ?? h.rule}] ${h.field}: "${h.sentence}" — ${h.why}`);
  for (const x of result.tone?.exaggerations ?? []) lines.push(`[과장 낱말] "${x.match}" — ${x.why}`);
  for (const w of result.notationWarnings ?? []) lines.push(`[표기 경고] "${w.match}" → ${w.want} (${w.why})`);
  return lines.join('\n');
}
