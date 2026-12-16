/**
 * 자료로 만들기 ③ 확인의 순수 조각(계획서 Rk5Tv9Lm3Qx7Wd2 C1) — screens/make-from.ts 가 쓴다. 단위 시험: __tests__/make-from.test.ts.
 *
 *   이름 물음(파일 자료): 서버가 이름 의심으로 비워 둔 문장 · 칸(#166 name_suspects)을 낱말마다 묻는다(글 만들기 화면과 같은 상자 — ai-ask.ts).
 *     그 자리의 낱말이 모두 "이름이 아닙니다"면 돌려받은 문장 · 칸을 제자리에 넣는다(withNames — 답이 바뀌면 다시 계산).
 *     서버가 "이름 아님" 으로 놓고 문장 검사를 다시 거친 것만 돌려주므로 화면은 검사를 다시 하지 않는다.
 *   반 접기: 반이 FOLD_MIN 개 이상이면 반마다 접은 줄 한 줄(classLine) — 노란 칸 · 빈 필수 칸 수를 접은 줄에도 보인다(classStates).
 */
import type { TemplateCode } from '../post-template.ts';
import type { AskItem, NameAnswers } from './ai-write.ts';
import { CLASS_REQUIRED } from './make-from-ask.ts';
import { MF_TEXT, yellowKeys, type ClassKey, type MfExtracted, type MfField, type MfNameSuspect } from './make-from-read.ts';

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
  opened: (label: string) => `${label}을 펼쳤습니다.`,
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
    const t = s.text.trim();
    if (!t) return false;
    let m: RegExpExecArray | null;
    if (s.where === 'title') {
      if (next.title.trim()) return false;
      next.title = t;
      return true;
    }
    if ((m = /^points\.(\d+)$/.exec(s.where))) {
      next.points.splice(Math.min(Number(m[1]), next.points.length), 0, { text: t, quotes: [] });
      return true;
    }
    if ((m = /^sections\.(\d+)\.heading$/.exec(s.where))) {
      const sec = next.sections[Number(m[1])];
      if (!sec) next.sections.push({ heading: t, paragraphs: [], quotes: [] });
      else if (sec.heading.trim()) return false;
      else sec.heading = t;
      return true;
    }
    if ((m = /^sections\.(\d+)\.paragraphs\.(\d+)$/.exec(s.where))) {
      const sec = next.sections[Number(m[1])] ?? next.sections.at(-1);
      if (sec) sec.paragraphs.splice(Math.min(Number(m[2]), sec.paragraphs.length), 0, t);
      else next.sections.push({ heading: '', paragraphs: [t], quotes: [] });
      return true;
    }
    if ((m = /^tables\.(\d+)\.caption$/.exec(s.where))) {
      const tb = next.tables[Number(m[1])];
      if (!tb || tb.caption.trim()) return false;
      tb.caption = t;
      return true;
    }
    if ((m = /^tables\.(\d+)\.head\.(\d+)$/.exec(s.where))) {
      const tb = next.tables[Number(m[1])];
      const i = Number(m[2]);
      if (!tb || i >= tb.head.length || tb.head[i].trim()) return false;
      tb.head[i] = t;
      return true;
    }
    if ((m = /^tables\.(\d+)\.rows\.(\d+)\.(\d+)$/.exec(s.where))) {
      const row = next.tables[Number(m[1])]?.rows[Number(m[2])];
      const i = Number(m[3]);
      if (!row || i >= row.length || String(row[i] ?? '').trim()) return false;
      row[i] = t;
      return true;
    }
    if ((m = /^omitted\.(\d+)$/.exec(s.where))) {
      next.omitted.splice(Math.min(Number(m[1]), next.omitted.length), 0, t);
      return true;
    }
    return false;
  };
  for (const s of [...free].sort((p, q) => order(p.where).localeCompare(order(q.where)))) if (put(s)) placed.add(s.where);
  return { x: next, placed };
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
