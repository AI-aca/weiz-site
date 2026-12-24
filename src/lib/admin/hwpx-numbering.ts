/**
 * .hwpx 문단 머리(자동 번호 · 글머리표 · 개요) 읽기 — hwp-extract.ts 가 문단마다 부른다. 브라우저 전역 · 외부 라이브러리 없음.
 * 세는 일(HwpxNumbering)은 .hwp 도 같이 쓴다 — 그쪽 표는 hwp5-head.ts 가 같은 모양으로 바꿔 준다.
 *
 * 한글은 번호를 글자로 저장하지 않고 "이 문단은 이 번호 모양의 몇 단계"만 적어 둔다. 그래서 차례로 세어 글자로 되살린다.
 *
 * 근거(한컴 공개 자료만):
 *  - OWPML 모델 소스(github.com/hancom-io/hwpx-owpml-model): paraPr/heading(type NONE · OUTLINE · NUMBER · BULLET, idRef, level),
 *    numbering(id, start)/paraHead(level, start, numFormat, 값 = 번호 형식), bullet(id, char, checkedChar, useImage)/paraHead(checkable),
 *    paraPr@checked, secPr@outlineShapeIDRef, autoNum(num, numType)/autoNumFormat(type, prefixChar, suffixChar), 번호 모양 이름(NumberTypeList)
 *  - "HWPML 3.0 revision 1.2" 표 54 · 55 · 57 · 59 · 79 · 166: 문단의 단계는 0 ~ 6, 문단 머리의 수준은 1 ~ 7.
 *    번호 형식의 ^1 ~ ^7 은 그 수준의 번호, ^n 은 수준 경로(1.1.1), ^N 은 경로 뒤에 마침표를 하나 더(1.1.1.). 구역의 개요 번호 모양은 secPr 이 가리킨다
 *  - "한글 문서 파일 형식 5.0 revision 1.3" 표 38 · 41 · 134: 수준별 시작 번호, 번호 모양 견본
 *  - ParameterSet 표 NumberingShape: 시작 번호 0 = 앞 구역에 이어(구역의 개요 정의에만), n = 그 번호로 시작
 *
 * 문서에 없는 꼴은 지어내지 않는다: 번호 글자를 비우고 unread('number')로 알린다 — 8 ~ 10수준, 견본 밖의 번호(가 ~ 하 · ㄱ ~ ㅎ 14개, A ~ Z 26개,
 * 동그라미 50 · 十 10을 넘는 것, 여섯 자리를 넘거나 숫자가 아닌 시작 번호), 100자를 넘는 번호 형식, 모르는 머리 종류, 숫자가 아닌 수준이 섞인 ^n 경로, 아직 나오지 않은 윗 수준을 쓰는 번호, 사용자 문자 · 기호 번호.
 * 번호 글자는 되살리지만 한글에서 보이는 번호와 같은지 문서로 확인하지 못한 꼴은 doubt 로 알린다: 글자 없는 번호 문단 뒤의 번호,
 * 글자 없이 표 · 글상자 · 그림만 들었거나 표 · 글상자로 시작하는 번호 문단과 빈 번호 문단만 든 표 칸의 번호(hwp-extract.ts), 구역이 바뀐 뒤 이어 센 번호 목록(이어 센다는 말은 개요에만 있다),
 * 수준별 시작 번호 0 에서 나온 번호("0." — 0 의 뜻이 적힌 곳은 구역의 개요 정의뿐이다), 문단 머리가 호환 분기(hp:switch) 안에 적힌 것(공개 모델에는 이 자리에 분기가 없다 — 본문처럼 default, 없으면 case 를 읽는다),
 * 표 칸 · 글상자와 본문이 같은 번호 목록을 나눠 쓰는 것, 번호 모양의 시작 번호와 1수준 시작 번호가 다른 것,
 * 여러 단계를 쓰는 목록(윗 단계가 바뀌면 아래 단계를 처음부터 다시 센다고 문서에 적혀 있지 않다).
 */
import { childElements, firstChild, headingLevelFromName, type DocHeadingLevel, type XmlNode } from './doc-extract.ts';

/** 문단 하나의 머리. mark = 되살린 번호 · 글머리표 글자(없으면 빈 글) */
export interface ParaHead {
  heading: DocHeadingLevel | null;
  /** 번호 · 글머리표 문단인가(제목이 아니면 목록으로 낸다) */
  list: { level: number; ordered: boolean } | null;
  mark: string;
  /** 글자가 하나도 없던 문단이면 부른다(번호 문단만) */
  blank?: () => void;
  /** 글머리표 글자를 실제로 적을 때 부른다(적지 않은 빈 문단은 알리지 않게) */
  written?: () => void;
}

/** number 번호를 적지 못함 · bullet 글머리표를 "-"로 적음 · doubt 번호가 다를 수 있음 · check 체크 글머리표의 상태를 모름 · base ID 의 시작 값을 확인하지 못함(.hwp) */
export type HeadIssue = 'number' | 'bullet' | 'doubt' | 'check' | 'base';

interface HeadLevel {
  start: number | null;
  numFormat: string;
  format: string;
}
interface NumberingDef {
  start: number | null;
  levels: Map<number, HeadLevel>;
}
interface BulletDef {
  char: string;
  checkedChar: string;
  image: boolean;
  checkable: boolean;
  /** 체크 글머리표인데 체크된 상태를 읽을 수 없음(.hwp) */
  unsure?: boolean;
}
interface ParaShape {
  type: string;
  idRef: string;
  level: number;
  checked: boolean;
  /** 호환 분기 안에서 찾은 머리 */
  branched: boolean;
}
export interface HwpxHead {
  paras: Map<string, ParaShape>;
  numberings: Map<string, NumberingDef>;
  bullets: Map<string, BulletDef>;
  /** 스타일 이름이 "제목" · "제목 1" · "부제목" 꼴인 것(워드와 같은 규칙) */
  styles: Map<string, DocHeadingLevel>;
}

const NO_HEAD: ParaHead = { heading: null, list: null, mark: '' };
/** 문서에 뜻이 적힌 수준(1 ~ 7) */
const MAX_LEVEL = 7;
/** 적을 수 있는 가장 큰 번호(여섯 자리) */
const MAX_NUMBER = 999_999;
/** 번호 형식 · 되살린 번호 · 글머리표 글자의 상한. 긴 형식 하나를 문단 수만큼 되풀이해 메모리를 채우는 파일을 막는다 */
const MAX_MARK = 100;

const int = (raw: string | undefined): number | null => (raw !== undefined && /^\d{1,6}$/.test(raw.trim()) ? Number(raw) : null);
/** 시작 번호: 적혀 있지 않으면 null, 적혀 있는데 여섯 자리 숫자가 아니면 Infinity(번호를 적지 않는다) */
const startOf = (raw: string | undefined): number | null => (raw?.trim() ? (int(raw) ?? Infinity) : null);
const yes = (raw: string | undefined): boolean => raw === '1' || raw?.toLowerCase() === 'true';
const textOf = (n: XmlNode): string => n.children.filter((c): c is string => typeof c === 'string').join('');

/** Contents/header.xml 나무 → 문단 모양 · 번호 모양 · 글머리표 · 제목 스타일 표 */
export function readHwpxHead(root: XmlNode): HwpxHead {
  const head: HwpxHead = { paras: new Map(), numberings: new Map(), bullets: new Map(), styles: new Map() };
  const lists = childElements(root, 'refList');
  const each = (list: string, item: string, fn: (id: string, n: XmlNode) => void) => {
    for (const ref of lists) for (const l of childElements(ref, list)) for (const n of childElements(l, item)) if (n.attrs.id !== undefined) fn(n.attrs.id, n);
  };
  each('paraProperties', 'paraPr', (id, n) => {
    const own = firstChild(n, 'heading');
    const picks = childElements(n, 'switch').flatMap((s) => [firstChild(s, 'default'), firstChild(s, 'case')]);
    const h = own ?? picks.map((x) => x && firstChild(x, 'heading')).find(Boolean) ?? null;
    head.paras.set(id, { type: h?.attrs.type ?? 'NONE', idRef: h?.attrs.idRef ?? '0', level: int(h?.attrs.level) ?? 0, checked: yes(n.attrs.checked), branched: !own && h !== null });
  });
  each('numberings', 'numbering', (id, n) => {
    const levels = new Map<number, HeadLevel>();
    for (const p of childElements(n, 'paraHead')) {
      const level = int(p.attrs.level);
      if (level !== null) levels.set(level, { start: startOf(p.attrs.start), numFormat: p.attrs.numFormat ?? 'DIGIT', format: textOf(p) });
    }
    head.numberings.set(id, { start: startOf(n.attrs.start), levels });
  });
  each('bullets', 'bullet', (id, n) => {
    head.bullets.set(id, { char: n.attrs.char ?? '', checkedChar: n.attrs.checkedChar ?? '', image: yes(n.attrs.useImage), checkable: yes(firstChild(n, 'paraHead')?.attrs.checkable) });
  });
  each('styles', 'style', (id, n) => {
    const level = headingLevelFromName(n.attrs.name ?? '') ?? headingLevelFromName(n.attrs.engName ?? '');
    if (level) head.styles.set(id, level);
  });
  return head;
}

// ── 번호 모양(HWPML NumberType1 · 2 의 견본 차례) ──────────

const at = (letters: string, n: number): string | null => [...letters][n - 1] ?? null;
const from = (code: number, max: number, n: number): string | null => (n >= 1 && n <= max ? String.fromCodePoint(code + n - 1) : null);
const SYLLABLE = '가나다라마바사아자차카타파하';
const JAMO = 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ';

function circledDigit(n: number): string | null {
  if (n <= 20) return from(0x2460, 20, n);
  return n <= 35 ? from(0x3251, 15, n - 20) : from(0x32b1, 15, n - 35);
}
function roman(n: number): string | null {
  if (n < 1 || n > 3999) return null;
  const t: readonly [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of t) for (; n >= v; n -= v) out += s;
  return out;
}
/** 일 이 삼 … 십 십일 … 구십구 */
function tens(ones: string, ten: string, n: number): string | null {
  if (n < 1 || n > 99) return null;
  const t = Math.floor(n / 10);
  return `${t > 1 ? at(ones, t) : ''}${t ? ten : ''}${n % 10 ? at(ones, n % 10) : ''}`;
}

const FORMATS: Readonly<Record<string, (n: number) => string | null>> = {
  DIGIT: (n) => (n <= MAX_NUMBER ? String(n) : null),
  CIRCLED_DIGIT: circledDigit,
  ROMAN_CAPITAL: roman,
  ROMAN_SMALL: (n) => roman(n)?.toLowerCase() ?? null,
  LATIN_CAPITAL: (n) => from(0x41, 26, n),
  LATIN_SMALL: (n) => from(0x61, 26, n),
  CIRCLED_LATIN_CAPITAL: (n) => from(0x24b6, 26, n),
  CIRCLED_LATIN_SMALL: (n) => from(0x24d0, 26, n),
  HANGUL_SYLLABLE: (n) => at(SYLLABLE, n),
  CIRCLED_HANGUL_SYLLABLE: (n) => from(0x326e, 14, n),
  HANGUL_JAMO: (n) => at(JAMO, n),
  CIRCLED_HANGUL_JAMO: (n) => from(0x3260, 14, n),
  HANGUL_PHONETIC: (n) => tens('일이삼사오육칠팔구', '십', n),
  IDEOGRAPH: (n) => tens('一二三四五六七八九', '十', n),
  CIRCLED_IDEOGRAPH: (n) => from(0x3280, 10, n),
  DECAGON_CIRCLE: (n) => at('갑을병정무기경신임계', n),
  DECAGON_CIRCLE_HANJA: (n) => at('甲乙丙丁戊己庚辛壬癸', n),
};

/** 번호 하나를 그 모양의 글자로. 문서에 없는 모양 · 견본 밖의 수는 null */
export function numberText(format: string, n: number): string | null {
  return Object.hasOwn(FORMATS, format) ? FORMATS[format](n) : null;
}

/** 번호 형식(^1 · ^n · ^N)을 채운다. counts = 수준(1부터) → 지금 번호. 채우지 못하거나 너무 길면 null */
function fillFormat(format: string, level: number, counts: ReadonlyMap<number, number>, def: NumberingDef): string | null {
  if (format.length > MAX_MARK) return null;
  const one = (l: number, digitOnly = false): string | null => {
    const n = counts.get(l);
    const h = def.levels.get(l);
    return n === undefined || !h || l > level || (digitOnly && h.numFormat !== 'DIGIT') ? null : numberText(h.numFormat, n);
  };
  let bad = false;
  const out = format.replace(/\^([1-7](?!\d)|[nN])?/g, (_, code: string | undefined) => {
    let got: string | null = null;
    if (code === 'n' || code === 'N') {
      const path = Array.from({ length: level }, (_x, i) => one(i + 1, true));
      if (path.every((x) => x !== null)) got = path.join('.') + (code === 'N' ? '.' : '');
    } else if (code) got = one(Number(code));
    if (got === null) bad = true;
    return got ?? '';
  });
  return bad || out.length > MAX_MARK ? null : out.replace(/\s+/g, ' ').trim();
}

/** 글꼴마다 다르게 그려지는 사용자 영역 글자 — 글자로 옮기면 깨져 보인다 */
const PRIVATE_USE = /[\u{E000}-\u{F8FF}\u{F0000}-\u{10FFFF}]/u;

/** 목록 하나의 셈 */
interface Counter {
  counts: Map<number, number>;
  scope: number;
  section: number;
  blank: boolean;
  /** 번호 글자를 낸 수준들 */
  levels: Set<number>;
}

/** 문서 하나를 읽는 동안의 번호 셈. 문단을 문서 차례대로 next() 에 넘긴다 */
export class HwpxNumbering {
  private readonly lists = new Map<string, Counter>();
  private outline: NumberingDef | null = null;
  private sections = 0;
  /** 읽은 문단에 쓰인 머리 종류 · 'STYLE'(제목 스타일) */
  readonly used = new Set<string>();
  private readonly head: HwpxHead;
  private readonly issue: (kind: HeadIssue) => void;

  constructor(head: HwpxHead, issue: (kind: HeadIssue) => void) {
    this.head = head;
    this.issue = issue;
  }

  /** 새 구역: 개요 번호 모양(secPr@outlineShapeIDRef). 시작 번호 0 이면 앞 구역에 이어 센다 */
  section(outlineShape: string | undefined): void {
    this.outline = (outlineShape !== undefined && this.head.numberings.get(outlineShape)) || null;
    if (this.sections++ > 0 && this.outline?.start !== 0) this.lists.delete('outline');
  }

  /** scope: 본문 0, 표 칸 · 글상자마다 다른 수 */
  next(paraPr: string | undefined, style: string | undefined, scope: number): ParaHead {
    const shape = this.head.paras.get(paraPr ?? '0');
    const styled = (style !== undefined && this.head.styles.get(style)) || null;
    if (styled) this.used.add('STYLE');
    if (shape) this.used.add(shape.type);
    if (!shape) {
      // 문단 모양을 찾지 못함: 번호가 있었는지 알 수 없다(0 번은 문단 모양 표가 아예 없는 .hwpx 의 기본값이라 표가 있을 때만)
      if (paraPr !== undefined && (paraPr !== '0' || this.head.paras.size)) this.issue('number');
      return styled ? { ...NO_HEAD, heading: styled } : NO_HEAD;
    }
    if (shape.branched && shape.type !== 'NONE') this.issue('doubt');
    if (shape.type === 'OUTLINE') {
      const heading = styled ?? (Math.min(shape.level + 1, 3) as DocHeadingLevel);
      return { heading, list: null, ...this.count('outline', this.outline, shape.level + 1, scope) };
    }
    if (shape.type === 'NUMBER') {
      const n = this.count(`n${shape.idRef}`, this.head.numberings.get(shape.idRef) ?? null, shape.level + 1, scope);
      return { heading: styled, list: n.mark ? { level: shape.level, ordered: true } : null, ...n };
    }
    if (shape.type === 'BULLET') return { heading: styled, list: { level: shape.level, ordered: false }, ...this.bullet(shape) };
    // 모르는 머리 종류(.hwp 의 짧게 잘린 문단 모양 포함)
    if (shape.type !== 'NONE') this.issue('number');
    return styled ? { ...NO_HEAD, heading: styled } : NO_HEAD;
  }

  private bullet(shape: ParaShape): { mark: string; written?: () => void } {
    const b = this.head.bullets.get(shape.idRef);
    const char = (b && (b.checkable && shape.checked ? b.checkedChar : b.char))?.trim() ?? '';
    if (b && !b.image && char && char.length <= MAX_MARK && !PRIVATE_USE.test(char)) return b.unsure ? { mark: char, written: () => this.issue('check') } : { mark: char };
    return { mark: '-', written: () => this.issue('bullet') };
  }

  private count(key: string, def: NumberingDef | null, level: number, scope: number): { mark: string; blank?: () => void } {
    const h = def?.levels.get(level);
    if (!def || !h || level > MAX_LEVEL) {
      this.issue('number');
      return { mark: '' };
    }
    let c = this.lists.get(key);
    if (!c) {
      c = { counts: new Map(), scope, section: this.sections, blank: false, levels: new Set() };
      this.lists.set(key, c);
    }
    // 개요는 시작 번호 0 일 때만 앞 구역에 잇고, 그것은 문서에 적힌 규칙이라 알리지 않는다
    if (c.blank || c.scope !== scope || (key !== 'outline' && c.section !== this.sections)) this.issue('doubt');
    c.section = this.sections;
    const now = c.counts.get(level);
    if (now === undefined) {
      const start = h.start ?? (level === 1 && def.start ? def.start : 1);
      if (level === 1 && def.start && def.start !== start) this.issue('doubt');
      c.counts.set(level, start);
    } else c.counts.set(level, now + 1);
    // 아래 수준은 다음에 나올 때 시작 번호부터 다시 센다
    for (const l of [...c.counts.keys()]) if (l > level) c.counts.delete(l);
    const mark = fillFormat(h.format, level, c.counts, def);
    if (mark === null) this.issue('number');
    if (mark && [...c.counts.values()].includes(0)) this.issue('doubt');
    if (mark && c.levels.add(level).size > 1) this.issue('doubt');
    const list = c;
    return { mark: mark ?? '', blank: () => void (list.blank = true) };
  }
}

/** 글 속 자동 번호(hp:autoNum — 그림 · 표 · 수식 번호). 쪽 번호 · 모르는 모양은 null */
export function autoNumText(node: XmlNode): string | null {
  const n = int(node.attrs.num);
  const f = firstChild(node, 'autoNumFormat');
  if (n === null || !['PICTURE', 'TABLE', 'EQUATION'].includes(node.attrs.numType ?? '')) return null;
  const s = numberText(f?.attrs.type ?? 'DIGIT', n);
  return s === null ? null : `${f?.attrs.prefixChar ?? ''}${s}${f?.attrs.suffixChar ?? ''}`;
}
