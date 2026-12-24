/**
 * 자료로 만들기 ③ 확인의 순수 조각(계획서 Rk5Tv9Lm3Qx7Wd2 C1) — screens/make-from.ts 가 쓴다. 단위 시험: __tests__/make-from.test.ts.
 *
 *   이름 물음(파일 자료): 서버가 이름 의심으로 비워 둔 문장 · 칸(#166 name_suspects)을 낱말마다 묻는다(글 만들기 화면과 같은 상자 — ai-ask.ts).
 *     그 자리의 낱말이 모두 "이름이 아닙니다"면 돌려받은 문장 · 칸을 제자리에 넣는다(withNames — 답이 바뀌면 다시 계산).
 *     서버가 "이름 아님" 으로 놓고 문장 검사를 다시 거친 것만 돌려주므로 화면은 검사를 다시 하지 않는다.
 *   반 접기: 반이 FOLD_MIN 개 이상이면 반마다 접은 줄 한 줄(classLine) — 노란 칸 · 빈 필수 칸 수를 접은 줄에도 보인다(classStates).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ADMISSION_INFO_LIMITS, type TemplateCode } from '../post-template.ts';
import { admissionCategoryOf } from './make-from-pass.ts';
import type { AskItem, NameAnswers } from './ai-write.ts';
import { eulReul } from '../josa.ts';
import { CLASS_REQUIRED, readDays } from './make-from-ask.ts';
import { CLASS_KEYS, EVENT_KEYS, MF_TEXT, fieldAt, noticeKindOf, yellowKeys, type ClassKey, type EventKey, type MfExtra, type MfExtracted, type MfField, type MfNameSuspect } from './make-from-read.ts';
import { aiTextCheck, type AiField, type AiLimits } from '../ai-guard.ts';
import { findBanned } from '../content-rules.ts';
import { findExaggeration, stripToneHidden, toneCheck, type ToneGenre } from '../tone.ts';

/** 반이 이만큼 이상이면 반마다 접는다 */
export const FOLD_MIN = 4;

export const MF_CHECK_TEXT = {
  /** 접은 반 줄의 상태 */
  yellow: (n: number) => `노란 칸 ${n}`,
  empty: (n: number) => `빈 필수 칸 ${n}`,
  allOk: '확인 끝',
  noName: '반 이름 없음',
  filterAll: (n: number) => `모든 반 ${n}`,
  filterTodo: (n: number) => `확인할 반 ${n}`,
  filterLabel: '반 보기',
  filterNone: '확인할 반이 없습니다. [모든 반]을 누르면 모두 보입니다.',
  /** [이어서 글 만들기]가 막힌 반을 펼쳤을 때 */
  opened: (label: string) => `${label}${eulReul(label)} 펼쳤습니다.`,
  /** 센터 이야기로 읽은 자료를 공지 틀로 만들 때 뺀 해요체 문장(noticeFit) */
  storyTone: (n: number) => `AI 가 센터 이야기 말투(해요체)로 쓴 문장 ${n}개는 공지 말투가 아니라 글에 넣지 않았습니다. 필요하면 본문에 공지 말투(합니다체)로 써 주세요.`,
} as const;

const norm = (w: string) => w.normalize('NFC').replace(/\s+/g, '');

/** 서버 where(facts.classes.0.name · facts.event.place · facts.dates.1.date) → 칸 열쇠(c.0.name · ev.place · d.1.date). 칸이 아니면 null */
export function whereKey(where: string): string | null {
  const c = /^facts\.classes\.(\d+)\.([a-z_]+)$/.exec(where);
  if (c) return `c.${c[1]}.${c[2]}`;
  const e = /^facts\.event\.([a-z_]+)$/.exec(where);
  if (e) return `ev.${e[1]}`;
  const d = /^facts\.dates\.(\d+)\.(date|label)$/.exec(where);
  if (d) return `d.${d[1]}.${d[2]}`;
  return null;
}

const fieldText = (f: MfField | null) => (f ? (Array.isArray(f.value) ? f.value.join(', ') : f.value) : '');

/**
 * 이름 물음 줄(낱말마다 한 줄 — 같은 낱말이 여러 자리에 있으면 첫 자리 문맥으로 한 줄).
 * field 는 어느 자리인지 사람이 읽는 말(label(where) — 요점 1 · 표 1 …).
 */
export function nameAsks(list: readonly MfNameSuspect[], label: (where: string) => string): AskItem[] {
  const out: AskItem[] = [];
  const seen = new Set<string>();
  for (const s of list) {
    const text = s.text || fieldText(s.field) || s.field?.quote || '';
    for (const word of s.words) {
      const key = norm(word);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const at = text.indexOf(word);
      out.push({
        key,
        word,
        field: label(s.where),
        before: at >= 0 ? text.slice(Math.max(0, at - 16), at) : '',
        after: at >= 0 ? text.slice(at + word.length, at + word.length + 16) : '',
        why: '',
      });
    }
  }
  return out;
}

/** 이 자리의 낱말이 모두 "이름이 아닙니다"인가 */
export const slotFree = (s: MfNameSuspect, a: NameAnswers): boolean => s.words.every((w) => a.notNames.includes(norm(w)));

/** 아직 답하지 않은 낱말 수 */
export function namesOpen(items: readonly AskItem[], a: NameAnswers): number {
  return items.filter((x) => !a.names.includes(x.key) && !a.notNames.includes(x.key)).length;
}

/**
 * 답에 따라 돌려받은 문장 · 칸을 제자리에 넣은 복사본(x 는 그대로).
 * cleared = 사람이 [비우기]를 누른 칸 열쇠(돌려받은 칸이어도 다시 채우지 않음).
 * 요점 · 문단은 그 자리 번호에 끼워 넣고(앞 자리가 비어 줄었으면 가장 가까운 자리), 표 칸 · 제목 · 소제목 · 표 이름은 비었을 때만 채운다.
 */
export function withNames(x: MfExtracted, list: readonly MfNameSuspect[], a: NameAnswers, cleared: ReadonlySet<string> = new Set()): MfExtracted {
  return placeNames(x, list, a, cleared).x;
}

/** withNames 와 같고, 실제로 넣은 자리(where)도 돌려준다 — 넣을 자리가 없어진 것(서버가 빈 표를 통째로 뺌 등)은 placed 에 없다 */
export function placeNames(
  x: MfExtracted,
  list: readonly MfNameSuspect[],
  a: NameAnswers,
  cleared: ReadonlySet<string> = new Set(),
): { x: MfExtracted; placed: Set<string> } {
  const placed = new Set<string>();
  const free = list.filter((s) => slotFree(s, a));
  if (!free.length) return { x, placed };
  const next: MfExtracted = structuredClone(x);
  // 요점 · 문단은 앞 번호부터 끼워 넣어야 뒤 번호가 제자리에 가깝다
  const order = (w: string) => w.split('.').map((p) => (/^\d+$/.test(p) ? p.padStart(4, '0') : p)).join('.');
  const put = (s: MfNameSuspect): boolean => {
    const key = whereKey(s.where);
    if (key) {
      if (!s.field || cleared.has(key)) return false;
      const p = key.split('.');
      const slot =
        p[0] === 'c'
          ? (next.facts.classes[Number(p[1])] as Record<string, MfField> | undefined)
          : p[0] === 'ev'
            ? ((next.facts.event as Record<string, MfField> | null) ?? undefined)
            : (next.facts.dates[Number(p[1])] as Record<string, MfField> | undefined);
      const name = p[0] === 'ev' ? p[1] : p[2];
      if (!slot || !slot[name] || slot[name].status !== 'empty') return false;
      slot[name] = structuredClone(s.field);
      return true;
    }
    return placeText(next, s.where, s.text);
  };
  for (const s of [...free].sort((p, q) => order(p.where).localeCompare(order(q.where)))) if (put(s)) placed.add(s.where);
  return { x: next, placed };
}

/**
 * 문장 하나를 그 자리(where)에 넣는다(x 를 바꾼다). 넣었으면 true.
 * 요점 · 문단 · 글에 넣지 않은 것은 그 번호에 끼워 넣고(앞 자리가 비어 줄었으면 가장 가까운 자리), 제목 · 소제목 · 표 이름 · 표 칸은 비었을 때만.
 */
export function placeText(next: MfExtracted, where: string, text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  let m: RegExpExecArray | null;
  if (where === 'title') {
    if (next.title.trim()) return false;
    next.title = t;
    return true;
  }
  if ((m = /^points\.(\d+)$/.exec(where))) {
    next.points.splice(Math.min(Number(m[1]), next.points.length), 0, { text: t, quotes: [] });
    return true;
  }
  if ((m = /^sections\.(\d+)\.heading$/.exec(where))) {
    const sec = next.sections[Number(m[1])];
    if (!sec) next.sections.push({ heading: t, paragraphs: [], quotes: [] });
    else if (sec.heading.trim()) return false;
    else sec.heading = t;
    return true;
  }
  if ((m = /^sections\.(\d+)\.paragraphs\.(\d+)$/.exec(where))) {
    const sec = next.sections[Number(m[1])] ?? next.sections.at(-1);
    if (sec) sec.paragraphs.splice(Math.min(Number(m[2]), sec.paragraphs.length), 0, t);
    else next.sections.push({ heading: '', paragraphs: [t], quotes: [] });
    return true;
  }
  if ((m = /^tables\.(\d+)\.caption$/.exec(where))) {
    const tb = next.tables[Number(m[1])];
    if (!tb || tb.caption.trim()) return false;
    tb.caption = t;
    return true;
  }
  if ((m = /^tables\.(\d+)\.head\.(\d+)$/.exec(where))) {
    const tb = next.tables[Number(m[1])];
    const i = Number(m[2]);
    if (!tb || i >= tb.head.length || tb.head[i].trim()) return false;
    tb.head[i] = t;
    return true;
  }
  if ((m = /^tables\.(\d+)\.rows\.(\d+)\.(\d+)$/.exec(where))) {
    const row = next.tables[Number(m[1])]?.rows[Number(m[2])];
    const i = Number(m[3]);
    if (!row || i >= row.length || String(row[i] ?? '').trim()) return false;
    row[i] = t;
    return true;
  }
  if ((m = /^omitted\.(\d+)$/.exec(where))) {
    next.omitted.splice(Math.min(Number(m[1]), next.omitted.length), 0, t);
    return true;
  }
  return false;
}

/** "비워 둔 곳"에서 뺄 자리(이름 아님으로 답해 실제로 다시 넣은 자리 — 넣을 자리가 없어진 것은 그대로 남긴다) */
export const restoredWheres = (x: MfExtracted, list: readonly MfNameSuspect[], a: NameAnswers, cleared: ReadonlySet<string> = new Set()): Set<string> =>
  placeNames(x, list, a, cleared).placed;

// ── 반 접기 ───────────────────────────────────────────

export interface ClassState {
  /** 아직 [맞음]을 누르지 않은 노란 칸 */
  yellow: number;
  /** 비어 있는 필수 칸(글 만들기에서 넣어야 함) */
  empty: number;
}

/** 반마다 노란 칸 · 빈 필수 칸 수 */
export function classStates(x: MfExtracted, template: TemplateCode, confirmed: ReadonlySet<string>): ClassState[] {
  const left = yellowKeys(x, template).filter((k) => !confirmed.has(k));
  return x.facts.classes.map((c, i) => ({
    yellow: left.filter((k) => k.startsWith(`c.${i}.`)).length,
    empty: CLASS_REQUIRED.filter((k) => c[k].status === 'empty' || !fieldText(c[k]).trim()).length,
  }));
}

/** 접은 반 줄: "반 3 · 초5 수학 · 화 · 목 · 16:00" (빈 값은 뺀다) */
export function classLine(c: Record<ClassKey, MfField>, i: number): string {
  const name = fieldText(c.name).trim();
  const days = Array.isArray(c.days.value) ? c.days.value.join(' · ') : c.days.value;
  return [MF_TEXT.classN(i + 1), name || MF_CHECK_TEXT.noName, days, c.start_time.value as string].map((s) => String(s ?? '').trim()).filter(Boolean).join(' · ');
}

/** 접은 줄 끝 상태 글("노란 칸 2 · 빈 필수 칸 1" · "확인 끝") */
export function stateLine(s: ClassState): string {
  const parts = [s.yellow ? MF_CHECK_TEXT.yellow(s.yellow) : '', s.empty ? MF_CHECK_TEXT.empty(s.empty) : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : MF_CHECK_TEXT.allOk;
}

/** 칸 열쇠가 든 반 번호(c.3.name → 3), 반 칸이 아니면 null */
export const classOf = (key: string): number | null => {
  const m = /^c\.(\d+)\./.exec(key);
  return m ? Number(m[1]) : null;
};

// ── 뺀 문장 고쳐 넣기 · 넣지 않은 표 · 줄 · 빠진 칸(C2) ─────────────────────

/** 문장 검사 길이(서버 verify.ts EXTRACT_TEXT_LIMITS 와 같음 — 단위 시험이 맞댄다) */
export const FIX_LIMITS: AiLimits = { title: 40, summary: 3 * 61, heading: 20, paragraph: 300, paragraphs: 4, body: 600 };
/** 자리별 글자 수(띄어쓰기 포함 · 단락은 띄어쓰기 뺀 — config.ts EXTRACT_LIMITS) */
const FIX_CHARS = { title: 40, point: 60, heading: 20, paragraph: 300 } as const;

export const MF_FIX_TEXT = {
  title: (n: number) => `검사에 걸려 뺀 문장 ${n}개`,
  help: '고쳐 쓴 뒤 [고쳐 넣기]를 누르면 이 화면에서 같은 검사를 다시 하고 통과하면 글에 넣습니다(AI 를 다시 부르지 않음).',
  hidden: (n: number) => `개인정보 · 이름 · 본사 실적 · 보이지 않는 글자로 뺀 문장 ${n}개는 글자를 보이지 않습니다. 필요하면 다음 걸음에서 직접 쓰세요.`,
  put: '고쳐 넣기',
  putDone: '고쳐 넣었습니다.',
  still: (why: string) => `아직 걸립니다: ${why}`,
  long: (n: number) => `${n}자까지입니다. 줄여 주세요.`,
  noPlace: '넣을 자리가 없습니다(이미 채워진 자리). 다음 걸음 본문에 직접 넣어 주세요.',
  empty: '고쳐 쓸 문장을 넣어 주세요.',
  /** 학교 이름 목록(서버와 같은 줄)을 읽지 못함 — 통과시키지 않는다 */
  noSchools: '학교 이름 목록을 읽지 못해 넣지 않았습니다. 다시 누르거나 다음 걸음 본문에 직접 넣어 주세요.',
  putOut: '넣은 것 빼기',
  putOutDone: '고쳐 넣은 문장을 뺐습니다.',
  extraTitle: '한도를 넘어 글에 넣지 않은 표 · 표 줄',
  extraTable: (n: number, cap: string) => `표 ${n}${cap ? `(${cap})` : ''}`,
  extraRows: (table: number, n: number) => `표 ${table + 1}의 줄 ${n}개`,
  extraPut: '글에 넣기',
  extraOut: '넣은 것 빼기',
  missingPut: '칸에 넣기',
  missingHelp: '자료에 없어 비워 둔 필수 칸입니다. 아는 것만 넣으세요. 모르면 [나중에 넣기] — 다음 걸음에서 넣어도 됩니다.',
  /** 일반 공지: 묻는 칸이 모두 (선택)이라 "필수"라고 하지 않는다(채점 #308 −1) */
  /** 설명회처럼 필수(일시)와 선택(장소 · 대상)이 섞였을 때(PR #321 채점 D1) */
  missingHelpMixed: '자료에 없어 비워 둔 칸입니다. (필수) 칸은 확인 요청 전에 꼭 넣어야 하고, (선택) 칸은 넣지 않아도 됩니다. 아는 것만 넣으세요. 모르면 [나중에 넣기] — 다음 걸음에서 넣어도 됩니다.',
  missingHelpOptional: '자료에 없어 비워 둔 칸입니다. (선택) 칸이라 모두 넣지 않아도 됩니다. 아는 것만 넣으세요. 모르면 [나중에 넣기] — 다음 걸음에서 넣어도 됩니다.',
  missingDone: '넣은 값을 칸에 넣었습니다.',
  nlMonth: '소식지 달',
  nlEvents: (n: number) => `주요 일정 ${n}개`,
  nlCards: (n: number) => `소식 카드 ${n}개`,
  nlLeft: (n: number) => `소식지에 넣지 않은 것 ${n}가지`,
  nlHoliday: '공휴일 자료에 그 해가 없습니다. 공휴일은 다음 걸음에서 직접 넣어 주세요.',
  nlStart: '날짜 짐작',
  nlTitle: '일정 글 확인',
  nlCard: '카드 확인 필요 — 파일에서 읽은 칸이 있거나 표 이름이 없습니다.',
  extraClasses: (n: number) => `반 ${n}개는 한 글에 40개까지라 넣지 않았습니다. 다른 글로 나눠 만들어 주세요.`,
} as const;

/** 뺀 문장 자리 → 검사 칸 */
export function fixField(where: string): AiField | null {
  if (where === 'title') return 'title';
  if (/^points\.\d+$/.test(where)) return 'summary';
  if (/^sections\.\d+\.heading$/.test(where)) return 'heading';
  if (/^sections\.\d+\.paragraphs\.\d+$/.test(where)) return 'body';
  return null;
}

/**
 * 말투 막는 걸림(서버 verify.ts toneBlockOf 와 같은 규칙 — tone-v5 갈래 검사: 해요체(공지 갈래) · 금지 부탁 어미 · 반말 · 명령투 · 과장 낱말).
 * 자료로 만들기가 만드는 틀은 모두 공지 갈래라 기본은 notice.
 */
export function toneBlock(text: string, genre: ToneGenre = 'notice'): { rule: string; match: string; why: string } | null {
  const t = stripToneHidden(text);
  if (!t.trim()) return null;
  const tone = toneCheck({ title: '', summary: '', body: t }, { source: 'ai', genre }).hits.find((h) => h.level === 'block');
  if (tone) return { rule: tone.rule, match: tone.match, why: tone.why };
  const banned = findBanned(t).map((b) => [b.index, b.index + b.match.length] as const);
  for (const x of findExaggeration(t)) {
    const end = x.index + x.match.length;
    if (banned.some(([a, b]) => x.index < b && a < end)) continue;
    return { rule: 'exaggeration', match: x.match, why: x.why };
  }
  return null;
}

/**
 * 센터 이야기로 읽은 자료(kind_suggest 가 수업 살펴보기 · 학습노트 · 센터 이모저모 — 서버 ai-extract 는 해요체로 쓰게 하고 이야기 갈래로 검사한다)를
 * 공지 틀로 만들 때: 공지 갈래 말투 검사(toneBlock)에 걸리는 요점 · 문단을 뺀다. 뺀 수(moved)는 화면이 한 줄로 알린다(MF_CHECK_TEXT.storyTone).
 * 제목 · 소제목은 말끝 없는 명사구라 보지 않는다(서버와 같음). 센터 이모저모로 넘기는 글(handoff)에는 쓰지 않는다.
 */
export function noticeFit(x: MfExtracted): { x: MfExtracted; moved: number } {
  let moved = 0;
  const ok = (t: string): boolean => {
    if (!toneBlock(t, 'notice')) return true;
    moved += 1;
    return false;
  };
  const points = x.points.filter((p) => ok(p.text));
  const sections = x.sections.map((s) => ({ ...s, paragraphs: s.paragraphs.filter(ok) }));
  return moved ? { x: { ...x, points, sections }, moved } : { x, moved: 0 };
}

/**
 * 고쳐 쓴 문장 검사(서버 verify.ts blockOf 와 같은 문장 검사 + 말투, AI 0번). 통과면 null, 걸리면 사람이 읽는 까닭.
 * sent = 보낸 자료 글(가린 뒤) — 자료에 있는 숫자 · 날짜 · 학사 낱말은 허용. 파일만 보낸 자료면 '' (자료 글자 허용 없음 — 더 엄격).
 */
export function fixBlock(text: string, where: string, ctx: { sent: string; answers: NameAnswers; schools: readonly string[] | null }): string | null {
  const field = fixField(where);
  const t = text.replace(/\s+/g, ' ').trim();
  if (!field) return MF_FIX_TEXT.noPlace;
  if (!t) return MF_FIX_TEXT.empty;
  if (!ctx.schools) return MF_FIX_TEXT.noSchools;
  const max = field === 'title' ? FIX_CHARS.title : field === 'summary' ? FIX_CHARS.point : field === 'heading' ? FIX_CHARS.heading : FIX_CHARS.paragraph;
  const n = field === 'body' ? [...t.replace(/\s/g, '')].length : [...t].length;
  if (n > max) return MF_FIX_TEXT.long(max);
  const one =
    field === 'heading'
      ? { title: '', summary: '', body: '', sections: [{ heading: t, text: '' }] }
      : { title: field === 'title' ? t : '', summary: field === 'summary' ? t : '', body: field === 'body' ? t : '' };
  const hit = aiTextCheck(one, {
    knownNames: ctx.answers.names,
    notNames: ctx.answers.notNames,
    schoolNames: ctx.schools,
    allowTerms: ctx.sent ? [{ source: '자료', text: ctx.sent }] : [],
    allowGeneric: true,
    allowTermWords: true,
    // 서버 verify.ts guardCtx 와 같게 — 자료 글자 그대로인 장소 · 순서 말(3층 · 두 번째)은 허용
    allowInputNumbers: true,
    limits: FIX_LIMITS,
  }).hits.find((x) => x.field === field && x.level === 'block' && x.rule !== 'length');
  if (hit) return MF_FIX_TEXT.still(hit.why || hit.rule);
  const tone = toneBlock(t);
  return tone ? MF_FIX_TEXT.still(tone.why) : null;
}

/** ③ [이어서 글 만들기]를 막은 까닭(screens/make-from.ts) */
export type MfBlock = 'names' | 'pending' | 'month';

/**
 * 막힌 뒤 다시 그릴 때 맨 아래 오류 글을 어떻게 할까: 까닭이 풀렸으면 clear(지움), 노란 칸이 남았으면 그 수로 고친 글, 아니면 keep.
 * now = 지금 남은 것(답 안 한 이름 물음 수 · 확인 안 한 노란 칸 수 · 소식지 달이 있는가)
 */
export function blockAfter(by: MfBlock, now: { names: number; pending: number; month: boolean }): { clear: true } | { clear: false; pending: number | null } {
  if (by === 'names') return now.names > 0 ? { clear: false, pending: null } : { clear: true };
  if (by === 'pending') return now.pending > 0 ? { clear: false, pending: now.pending } : { clear: true };
  return now.month ? { clear: true } : { clear: false, pending: null };
}

/** 학교 이름 목록 읽기 상한(서버 ai-extract/index.ts schoolNames 와 같음) */
export const SCHOOL_READ_LIMIT = 2000;

/** 학교 이름 줄 → 목록(서버와 같은 손질: 앞뒤 빈칸 빼기 · 2글자 이상 · 겹침 없음) */
export function schoolNamesOf(rows: readonly { school?: unknown }[] | null): string[] {
  return [...new Set((rows ?? []).map((r) => (typeof r.school === 'string' ? r.school.trim() : '')).filter((s) => s.length >= 2))];
}

/**
 * 고쳐 넣기 검사에 쓰는 학교 이름 목록. 서버(ai-extract/index.ts schoolNames)와 같은 표 · 같은 조건 · 같은 권한(로그인한 관리자 —
 * 서버도 그 사람의 로그인 토큰으로 읽어 같은 접근 규칙 results_read 를 받는다). 못 읽으면 던진다(화면은 고쳐 넣기를 막는다).
 */
export async function readSchoolNames(supabase: SupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from('results').select('school').not('school', 'is', null).limit(SCHOOL_READ_LIMIT);
  if (error) throw new Error(error.message);
  return schoolNamesOf(data as { school?: unknown }[] | null);
}

/** 고쳐 넣은 문장을 자리 차례대로 넣은 복사본(넣지 못한 자리는 placed 에 없음) */
export function withFixes(x: MfExtracted, fixed: ReadonlyMap<string, string>): { x: MfExtracted; placed: Set<string> } {
  const placed = new Set<string>();
  if (!fixed.size) return { x, placed };
  const next: MfExtracted = structuredClone(x);
  const order = (w: string) => w.split('.').map((p) => (/^\d+$/.test(p) ? p.padStart(4, '0') : p)).join('.');
  for (const [where, text] of [...fixed].sort(([a], [b]) => order(a).localeCompare(order(b)))) if (placeText(next, where, text)) placed.add(where);
  return { x: next, placed };
}

/** 넣지 않은 표 · 줄을 켠 것만 넣은 복사본. on: 't.{i}'(extra.tables[i]) · 'r.{i}'(extra.rows[i] → 그 표 끝에) */
export function withExtras(x: MfExtracted, extra: MfExtra, on: ReadonlySet<string>): MfExtracted {
  if (!on.size) return x;
  const next: MfExtracted = structuredClone(x);
  extra.rows.forEach((r, i) => {
    const t = next.tables[r.table];
    if (on.has(`r.${i}`) && t) t.rows.push(...r.rows.map((row) => t.head.map((_, c) => row[c] ?? '')));
  });
  extra.tables.forEach((t, i) => {
    if (on.has(`t.${i}`)) next.tables.push(structuredClone(t));
  });
  return next;
}

const emptyField = (): MfField => ({ value: '', quote: '', status: 'empty', guess: [], problem: null });

/** 빠진 칸 상자에 사람이 넣은 값(c.0.name · ev.place …)을 칸에 넣은 복사본. 넣은 값은 사람이 쓴 값(ok, 자료 자리 없음) */
/** 읽기 전 되묻기 답 줄(make-from-ask askLines 꼴) 가운데 비어 있으면 칸으로 옮길 것: 이름표 · 칸 · 값 꼴 */
const ASKED_LINES: readonly [string, string, RegExp][] = [
  ['알림 종류', 'gn.kind', /\S/],
  ['분류', 'ad.category', /\S/],
  ['어떤 내용', 'ad.topic', /\S/],
  ['날짜', 'ev.date', /^\d{4}-\d{2}-\d{2}$/],
  ['대상', 'ev.target', /\S/],
  ['시간', 'ev.start_time', /^\d{2}:\d{2}$/],
  ['장소', 'ev.place', /\S/],
];
/** 시간 · 장소는 자료 글에도 흔한 줄이라 보낸 글 맨 끝에 이어진 되묻기 답 줄에서만 옮긴다. 개강반으로 정하고 답한 "시간"은 반 시간이라 옮기지 않는다(kindHint) */
const TAIL_ONLY = new Set(['ev.start_time', 'ev.place']);
const askedTail = (text: string): string => {
  const lines = text.trimEnd().split('\n');
  let i = lines.length;
  while (i > 0 && /^[가-힣 ]{1,6}: \S/.test(lines[i - 1])) i -= 1;
  return lines.slice(i).join('\n');
};

/**
 * 읽기 전 되묻기에 넣은 답(보낸 글 끝 "날짜: 2027-01-05" 줄)을, 읽은 결과에서 빈 칸이면 그 칸에 넣는다 — 같은 것을 읽은 뒤 다시 묻지 않게.
 * 사람이 넣은 값이라 노란 칸이 아니고, "자료의 어디서"는 그 답 줄. 읽은 값이 있는 칸은 그대로 둔다.
 */
export function withAskedLines(x: MfExtracted, text: string, kindHint = ''): MfExtracted {
  let next = x;
  const tail = askedTail(text);
  for (const [label, key, re] of ASKED_LINES) {
    if (TAIL_ONLY.has(key) && kindHint === 'class_open') continue;
    const m = new RegExp(`^${label}: *(.+)$`, 'm').exec(TAIL_ONLY.has(key) ? tail : text);
    const v = m?.[1].trim() ?? '';
    if (!m || !re.test(v)) continue;
    const [g, k] = key.split('.');
    const cur = g === 'gn' ? next.facts.notice_kind : g === 'ad' ? fieldAt(next, key) : next.facts.event?.[k as EventKey];
    if (cur && cur.status !== 'empty') continue;
    next = fillAsks(next, { [key]: v });
    const f = g === 'gn' ? next.facts.notice_kind : g === 'ad' ? fieldAt(next, key) : next.facts.event?.[k as EventKey];
    if (f) f.quote = m[0];
  }
  return next;
}

export function fillAsks(x: MfExtracted, values: Readonly<Record<string, string>>): MfExtracted {
  const next: MfExtracted = structuredClone(x);
  for (const [key, raw] of Object.entries(values)) {
    const v = raw.replace(/\s+/g, ' ').trim();
    if (!v) continue;
    const p = key.split('.');
    const value = p.at(-1) === 'days' ? (readDays(v) ?? v.split(/[\s,·]+/).filter(Boolean)) : v;
    const f: MfField = { value, quote: '', status: 'ok', guess: [], problem: null };
    if (p[0] === 'c') {
      const i = Number(p[1]);
      while (next.facts.classes.length <= i) next.facts.classes.push(Object.fromEntries(CLASS_KEYS.map((k) => [k, emptyField()])) as Record<ClassKey, MfField>);
      if ((CLASS_KEYS as readonly string[]).includes(p[2])) next.facts.classes[i][p[2] as ClassKey] = f;
    } else if (p[0] === 'ad') {
      // 통합 입시정보 분류 · 어떤 내용(되묻기 답) — 분류는 네 값 가운데 하나로 맞춘다(맞는 낱말이 없으면 넣지 않음)
      if (p[1] === 'category') {
        const c = admissionCategoryOf(v);
        if (c) next.facts.adm_category = { ...f, value: c };
      } else if (p[1] === 'topic') next.facts.adm_topic = { ...f, value: [...v].slice(0, ADMISSION_INFO_LIMITS.topic).join('') };
    } else if (p[0] === 'gn') {
      // 일반 공지 알림 종류(되묻기 답) — 상자 값으로 맞춘다(휴원 · 일정 변경 · 행사 · 안내 · 그 밖)
      next.facts.notice_kind = { ...f, value: noticeKindOf(v) || v };
    } else if (p[0] === 'ev') {
      next.facts.event ??= Object.fromEntries(EVENT_KEYS.map((k) => [k, emptyField()])) as Record<EventKey, MfField>;
      if ((EVENT_KEYS as readonly string[]).includes(p[1])) next.facts.event[p[1] as EventKey] = f;
    }
  }
  return next;
}
