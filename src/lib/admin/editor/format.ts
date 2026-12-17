/**
 * 글쓰기 서식 버튼이 본문(제한된 마크다운, src/lib/post-body.ts)에 넣는 글자 — 순수 함수(DOM 없음, 시험: editor.test.ts).
 * 버튼은 방문자 화면이 이미 그리는 문법만 넣는다: ## 소제목 · **굵게** · - 목록 · 1. 목록 · [글자](주소) · [이미지 N].
 * 버튼을 쓰지 않고 글만 써도 문단·줄바꿈 그대로 보인다.
 */

export interface Edit {
  value: string;
  /** 고친 뒤 선택(커서) 범위 */
  start: number;
  end: number;
}

const lineStart = (v: string, at: number) => v.lastIndexOf('\n', at - 1) + 1;
const lineEnd = (v: string, at: number) => {
  const i = v.indexOf('\n', at);
  return i < 0 ? v.length : i;
};

/** 선택한 글자를 **…** 로 감싼다. 선택이 없으면 자리 글자를 넣고 그 글자를 선택해 둔다. 이미 감싸져 있으면 푼다. */
export function toggleBold(value: string, start: number, end: number, placeholder = '굵게 할 글자'): Edit {
  const selected = value.slice(start, end);
  if (selected.startsWith('**') && selected.endsWith('**') && selected.length >= 4) {
    const inner = selected.slice(2, -2);
    return { value: value.slice(0, start) + inner + value.slice(end), start, end: start + inner.length };
  }
  if (value.slice(start - 2, start) === '**' && value.slice(end, end + 2) === '**') {
    return { value: value.slice(0, start - 2) + selected + value.slice(end + 2), start: start - 2, end: end - 2 };
  }
  // 한 줄 안에서만 굵게(여러 줄은 줄마다 감싼다)
  const text = selected || placeholder;
  const wrapped = text
    .split('\n')
    .map((line) => (line.trim() ? `**${line.trim()}**` : line))
    .join('\n');
  const next = value.slice(0, start) + wrapped + value.slice(end);
  return selected ? { value: next, start, end: start + wrapped.length } : { value: next, start: start + 2, end: start + 2 + text.length };
}

export type LineKind = 'heading' | 'bullet' | 'ordered';

const PREFIX: Record<LineKind, RegExp> = {
  heading: /^#{1,3}\s+/,
  bullet: /^\s*[-*]\s+/,
  ordered: /^\s*\d+[.)]\s+/,
};
const ANY_PREFIX = /^(#{1,3}\s+|\s*[-*]\s+|\s*\d+[.)]\s+)/;

/**
 * 선택한 줄(커서가 있는 줄)을 소제목 · 목록 · 번호 목록으로 바꾼다. 모두 이미 그 모양이면 되돌린다.
 * 빈 줄에서 누르면 자리 글자를 넣고 선택해 둔다. 소제목은 한 줄만, 앞뒤를 빈 줄로 띄운다(문단과 붙지 않게).
 */
export function toggleLines(value: string, start: number, end: number, kind: LineKind, placeholder?: string): Edit {
  const from = lineStart(value, start);
  const to = lineEnd(value, Math.max(start, end - (end > start && value[end - 1] === '\n' ? 1 : 0)));
  const lines = value.slice(from, to).split('\n');
  const already = lines.filter((l) => l.trim()).length > 0 && lines.filter((l) => l.trim()).every((l) => PREFIX[kind].test(l));

  let out: string[];
  if (already) {
    out = lines.map((l) => l.replace(PREFIX[kind], ''));
  } else {
    let n = 0;
    const blank = lines.length === 1 && !lines[0].trim();
    const text = (l: string) => l.replace(ANY_PREFIX, '').trim();
    out = (kind === 'heading' ? [lines.map(text).filter(Boolean).join(' ')] : lines).map((l) => {
      const body = blank ? (placeholder ?? '') : text(l);
      if (!blank && !body) return l;
      if (kind === 'heading') return `## ${body}`;
      if (kind === 'bullet') return `- ${body}`;
      n += 1;
      return `${n}. ${body}`;
    });
  }
  let block = out.join('\n');
  let before = value.slice(0, from);
  let after = value.slice(to);
  if (kind === 'heading' && !already) {
    // 소제목은 앞뒤 빈 줄(첫 줄·끝 줄이면 생략)
    if (before && !before.endsWith('\n\n')) before += before.endsWith('\n') ? '\n' : '\n\n';
    if (after.startsWith('\n') && !after.startsWith('\n\n')) after = `\n${after}`;
  }
  const next = before + block + after;
  const blankLine = lines.length === 1 && !lines[0].trim() && !already;
  if (blankLine && placeholder) {
    const prefixLen = block.length - placeholder.length;
    const s = before.length + prefixLen;
    return { value: next, start: s, end: s + placeholder.length };
  }
  block = block || '';
  return { value: next, start: before.length + block.length, end: before.length + block.length };
}

/** 사람이 적은 주소를 링크 주소로: 앞에 http(s):// 가 없으면 https:// 를 붙인다. 쓸 수 없는 값은 null. */
export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** [글자](주소) 를 넣는다(선택한 글자를 바꾼다). 글자가 비면 주소를 글자로 쓴다. 대괄호·줄바꿈은 빈칸으로. */
export function insertLink(value: string, start: number, end: number, text: string, url: string): Edit {
  const label = (text.trim() || url).replace(/[[\]\n]/g, ' ');
  const link = `[${label}](${url})`;
  return { value: value.slice(0, start) + link + value.slice(end), start: start + link.length, end: start + link.length };
}

/** 한 줄짜리 덩어리(예: [이미지 2])를 커서 자리에 자기 줄로 넣는다. 커서는 그 줄 다음 줄 처음으로. */
export function insertLine(value: string, at: number, line: string): Edit {
  const pos = Math.max(0, Math.min(at, value.length));
  let before = value.slice(0, pos);
  let after = value.slice(pos);
  // 줄 가운데면 그 줄 끝으로 옮긴다(글자를 둘로 나누지 않는다)
  if (after && !after.startsWith('\n')) {
    const cut = after.indexOf('\n');
    const rest = cut < 0 ? after : after.slice(0, cut);
    before += rest;
    after = cut < 0 ? '' : after.slice(cut);
  }
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const tail = after.startsWith('\n') ? '' : '\n';
  const next = `${before}${lead}${line}${tail}${after}`;
  const caret = before.length + lead.length + line.length + 1;
  return { value: next, start: Math.min(caret, next.length), end: Math.min(caret, next.length) };
}

export const imageRef = (n: number) => `[이미지 ${n}]`;
/** 사진 줄: [이미지 2] · 사진 묶음 [이미지 2 3 4] · 비슷한 꼴 [이미지 1, 2](방문자 그리기 ../../post-body.ts IMAGE_REF 와 같은 꼴) */
const IMAGE_REF_LINE = /^(\s*)\[이미지\s*(\d+(?:(?:\s*,\s*|\s+)\d+)*)\s*\](\s*)$/;
const refNumbers = (list: string): number[] => list.split(/[\s,]+/).filter(Boolean).map(Number);
/** 묶음 줄 글자: 번호를 띄어 쓴 꼴 하나로(수업 살펴보기 서버가 만드는 [이미지 1 2] 와 같은 꼴) */
export const imageGroupRef = (ns: readonly number[]) => `[이미지 ${ns.join(' ')}]`;

/**
 * 사진 한 장을 새 파일로 바꿨을 때(사진 칸 [바꾸기]) remapImageRefs 에 넘길 "바뀌기 전" 목록: 옛 주소를 새 주소로 적는다.
 * 옛 목록 그대로 넘기면 옛 주소가 빠진 사진으로 보여 본문의 [이미지 n] 줄이 지워지고 뒤 번호가 당겨진다.
 */
export const swapRefs = (before: readonly string[], oldUrl: string, newUrl: string): string[] => before.map((u) => (u === oldUrl ? newUrl : u));

/**
 * 본문 사진 순서가 바뀌거나 빠졌을 때 본문의 [이미지 N] · 묶음 [이미지 a b c] 번호를 맞춘다(묶음은 수업 살펴보기 P5 — #159 에서 넘긴 것).
 * before·after 는 바뀌기 전·후 사진 주소 목록(순서대로). 빠진 사진 번호는 묶음에서 빼고, 남은 번호가 없는 줄은 지운다.
 * 묶음 안 번호 차례는 그대로 둔다(사람이 정한 묶음 안 차례). 사진 주소를 직접 적은 줄(![설명](주소))도 빠진 사진이면 지운다(파일이 지워져 깨진 그림이 되지 않게).
 */
export function remapImageRefs(body: string, before: readonly string[], after: readonly string[]): string {
  if (before.length === after.length && before.every((u, i) => u === after[i])) return body;
  const removed = new Set(before.filter((u) => !after.includes(u)));
  const out: string[] = [];
  for (const line of body.split('\n')) {
    const m = IMAGE_REF_LINE.exec(line);
    if (m) {
      const ns = refNumbers(m[2]);
      // 없는 번호(사진 목록 밖)는 지금처럼 그대로 둔다(방문자 그리기가 건너뛴다)
      const next = ns.flatMap((n) => {
        const url = before[n - 1];
        if (url === undefined) return [n];
        const j = after.indexOf(url);
        return j < 0 ? [] : [j + 1];
      });
      if (!next.length) continue;
      if (ns.length === 1 && next.length === 1 && next[0] === ns[0]) {
        out.push(line);
        continue;
      }
      out.push(`${m[1]}${next.length === 1 ? imageRef(next[0]) : imageGroupRef(next)}${m[3]}`);
      continue;
    }
    const direct = /^\s*!\[[^\]\n]*\]\(([^)\s]+)\)\s*$/.exec(line);
    if (direct && removed.has(direct[1])) continue;
    out.push(line);
  }
  return out.join('\n');
}

/** 본문에 놓인 [이미지 N] · 묶음 [이미지 a b c] 번호들(1부터). */
export function placedRefs(body: string): Set<number> {
  const set = new Set<number>();
  for (const line of body.split('\n')) {
    const m = IMAGE_REF_LINE.exec(line);
    if (m) for (const n of refNumbers(m[2])) set.add(n);
  }
  return set;
}
