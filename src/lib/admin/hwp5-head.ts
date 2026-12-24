/**
 * .hwp(5.0) 문단 머리(자동 번호 · 글머리표 · 개요) 표 읽기 — DocInfo 스트림의 레코드를 .hwpx 와 같은 모양(HwpxHead)으로 바꾼다.
 * 차례로 세어 글자로 되살리는 일은 hwpx-numbering.ts 가 두 형식에 똑같이 한다. 브라우저 전역 · 외부 라이브러리 없음.
 *
 * 근거(한컴 공개 "한글 문서 파일 형식 5.0 revision 1.3"과 이 저장소의 .hwpx 읽기만):
 *  - 표 38 문단 번호: 수준 1 ~ 7 마다 문단 머리 정보 · 번호 형식 길이 · 번호 형식, 그 뒤 시작 번호 · 수준별 시작 번호(5.0.2.5 이상) · 수준 8 ~ 10
 *  - 표 42 글머리표, 표 43 · 44 문단 모양(속성1 bit 23 ~ 24 머리 종류, 25 ~ 27 수준, 번호 · 글머리표 ID), 표 47 · 48 스타일
 *  - 표 129 구역 정의(번호 문단 모양 ID), 표 134 · 142 · 143 자동 번호. ^1 ~ ^7 · ^n · ^N 의 뜻은 HWPML 3.0 규격(hwpx-numbering.ts 머리말)
 *
 * 규격만으로 정해지지 않아 파일 안에서 스스로 맞대 보거나, 읽지 않고 알리는 것:
 *  - 단계의 번호 모양(표 41: 1 · ① · 가 …)이 문단 머리 정보의 어느 비트인지 규격에 없다. 뜻이 적힌 bit 0 ~ 4 밖이 모두 0 이면 어디에 있든
 *    값이 0(1, 2, 3)이므로 숫자로 읽고, 아니면 모양을 모르는 것으로 두어 번호를 적지 않는다(unread).
 *  - 문단 머리 정보의 길이: 표 39 는 합계를 8 이라 적었지만 항목을 더하면 12 다. 레코드 길이에 끝까지 꼭 맞는 쪽 하나만 받는다.
 *  - 번호 · 글머리표 ID 가 1 부터인지, 문단 모양 · 스타일 ID 와 수준 값이 0 부터인지: .hwpx 와 같게 읽고, 파일 안의 다른 값이 그것을 뒷받침하지
 *    않으면 unsure() 로 알린다.
 *  - 체크 글머리표가 지금 체크된 상태인지 적는 자리가 규격에 없다 → 보통 글머리표 문자로 적고 알린다.
 */
import { headingLevelFromName } from './doc-extract.ts';
import { numberText, type HwpxHead } from './hwpx-numbering.ts';

/** DocInfo 레코드 태그(HWPTAG_BEGIN 0x10 + n) */
export const DOC_TAG = { idMappings: 0x11, numbering: 0x17, bullet: 0x18, paraShape: 0x19, style: 0x1a } as const;

export interface DocRec {
  tag: number;
  data: Uint8Array;
}

export interface Hwp5Head {
  head: HwpxHead;
  /** 읽은 것(used: 머리 종류 · 'STYLE')에 쓰인 ID · 수준의 시작 값이 이 파일 안에서 뒷받침되지 않는가 */
  unsure: (used: ReadonlySet<string>, outlineIds: readonly number[]) => boolean;
}

const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

/** WORD 길이 + WCHAR 글. 레코드를 넘으면 null */
function wstr(d: Uint8Array, at: number): { text: string; next: number } | null {
  if (at + 2 > d.length) return null;
  const v = view(d);
  const next = at + 2 + v.getUint16(at, true) * 2;
  if (next > d.length) return null;
  let text = '';
  for (let i = at + 2; i < next; i += 2) text += String.fromCharCode(v.getUint16(i, true));
  return { text, next };
}

/** 문단 머리 정보의 길이 후보: 표 39 의 항목 합 · 적힌 합계 */
const INFO_SIZES = [12, 8] as const;
const LEVELS = 7;
/** 뜻이 적힌 비트(표 40: 0 ~ 4) 밖이 모두 0 이면 번호 모양 값은 어디에 있든 0(1, 2, 3)이다 */
const numFormatOf = (attr: number): string => (attr >>> 5 === 0 ? 'DIGIT' : 'UNKNOWN');

type Numbering = HwpxHead['numberings'] extends Map<string, infer T> ? T : never;

function numberingAs(d: Uint8Array, info: number): Numbering | null {
  const v = view(d);
  const levels: Numbering['levels'] = new Map();
  let at = 0;
  for (let l = 1; l <= LEVELS; l++) {
    const s = at + info <= d.length ? wstr(d, at + info) : null;
    // 번호 형식은 보이는 글자다 — 조종 글자가 나오면 자리를 잘못 읽은 것
    if (!s || [...s.text].some((c) => c < ' ')) return null;
    levels.set(l, { start: null, numFormat: numFormatOf(v.getUint32(at, true)), format: s.text });
    at = s.next;
  }
  if (at + 2 > d.length) return null;
  const start = v.getUint16(at, true);
  at += 2;
  if (at === d.length) return { start, levels };
  if (at + LEVELS * 4 > d.length) return null;
  for (const [l, h] of levels) h.start = v.getUint32(at + (l - 1) * 4, true);
  at += LEVELS * 4;
  if (at === d.length) return { start, levels };
  // 수준 8 ~ 10: 번호 형식(문단 머리 정보가 붙은 꼴 · 없는 꼴) 셋 + 시작 번호(5.1.0.0 이상). 쓰지 않고 길이만 맞대 본다
  for (const pad of [info, 0]) {
    let p = at;
    for (let i = 0; i < 3 && p >= 0; i++) p = wstr(d, p + pad)?.next ?? -1;
    if (p >= 0 && (p === d.length || p + 12 === d.length)) return { start, levels };
  }
  return null;
}

/** DocInfo 의 레코드들 → 문단 모양 · 번호 · 글머리표 · 제목 스타일. 문단 모양이 하나도 없으면 null */
export function readHwp5Head(records: readonly DocRec[]): Hwp5Head | null {
  const of = (tag: number) => records.filter((r) => r.tag === tag).map((r) => r.data);
  const head: HwpxHead = { paras: new Map(), numberings: new Map(), bullets: new Map(), styles: new Map() };
  const shapes = of(DOC_TAG.paraShape);
  if (!shapes.length) return null;

  // 번호: 두 길이 가운데 하나만 꼭 맞을 때 받는다. 맞은 길이는 글머리표에도 쓴다
  const numberings = of(DOC_TAG.numbering);
  const fits = numberings.map((d) => INFO_SIZES.map((size) => numberingAs(d, size)));
  const infoOf = INFO_SIZES.filter((_, k) => fits.some((f) => f[k] && !f[1 - k]));
  const info = infoOf.length === 1 ? infoOf[0] : null;
  fits.forEach((f, i) => {
    const got = f[0] && f[1] ? (info === null ? null : f[INFO_SIZES.indexOf(info)]) : (f[0] ?? f[1]);
    if (got) head.numberings.set(String(i + 1), got);
  });

  const bullets = of(DOC_TAG.bullet);
  bullets.forEach((d, i) => {
    // 길이를 모르면 레코드 길이로(표 42: 머리 정보 + 문자 2, 또는 이미지 · 체크 문자까지 + 12)
    const at = info ?? INFO_SIZES.find((size) => d.length === size + 2 || d.length === size + 12);
    if (at === undefined || d.length < at + 2) return;
    const v = view(d);
    const wchar = (p: number) => {
      const c = p + 2 <= d.length ? v.getUint16(p, true) : 0;
      return c ? String.fromCharCode(c) : '';
    };
    const checkedChar = wchar(at + 10);
    head.bullets.set(String(i + 1), { char: wchar(at), checkedChar, image: at + 6 <= d.length && v.getInt32(at + 2, true) !== 0, checkable: false, unsure: checkedChar !== '' });
  });

  const levels: number[] = [];
  const refs: Record<string, number[]> = { NUMBER: [], BULLET: [] };
  shapes.forEach((d, i) => {
    // 짧게 잘린 문단 모양: 번호가 있었는지 알 수 없다 — 쓰는 문단이 있으면 알린다
    if (d.length < 32) return void head.paras.set(String(i), { type: 'UNKNOWN', idRef: '0', level: 0, checked: false, branched: false });
    const v = view(d);
    const attr = v.getUint32(0, true);
    const type = ['NONE', 'OUTLINE', 'NUMBER', 'BULLET'][(attr >>> 23) & 3];
    const level = (attr >>> 25) & 7;
    const ref = v.getUint16(30, true);
    if (type !== 'NONE') levels.push(level);
    refs[type]?.push(ref);
    head.paras.set(String(i), { type, idRef: String(ref), level, checked: false, branched: false });
  });

  const styles = of(DOC_TAG.style);
  const styleShapes: number[] = [];
  const nextStyles: number[] = [];
  styles.forEach((d, i) => {
    const name = wstr(d, 0);
    const eng = name && wstr(d, name.next);
    if (!eng || eng.next + 6 > d.length || (d[eng.next] & 7) !== 0) return;
    nextStyles.push(d[eng.next + 1]);
    styleShapes.push(view(d).getUint16(eng.next + 4, true));
    const level = headingLevelFromName(name.text) ?? headingLevelFromName(eng.text);
    if (level) head.styles.set(String(i), level);
  });

  // 아이디 매핑 헤더(표 15 · 16)의 개수와 실제 레코드 수가 다르면 차례로 매긴 ID 를 믿을 수 없다
  const map = of(DOC_TAG.idMappings)[0];
  const counted = !!map && ([[11, numberings], [12, bullets], [13, shapes], [14, styles]] as const).every(([k, list]) => map.length < k * 4 + 4 || view(map).getUint32(k * 4, true) === list.length);
  /** 0 이 쓰였고 개수를 넘지 않는다 = 0 부터 */
  const fromZero = (ids: readonly number[], count: number) => ids.includes(0) && ids.every((x) => x < count);
  /** 개수와 같은 ID 가 쓰였다 = 1 부터 */
  const fromOne = (ids: readonly number[], count: number) => ids.includes(count);
  const unsure: Hwp5Head['unsure'] = (used, outlineIds) => {
    const numberIds = [...refs.NUMBER, ...outlineIds];
    if (used.has('STYLE') && !(counted && fromZero(nextStyles, styles.length))) return true;
    if (!levels.length) return false;
    if (!counted || !fromZero(styleShapes, shapes.length)) return true;
    if ((used.has('OUTLINE') || used.has('NUMBER')) && !(levels.includes(0) && fromOne(numberIds, numberings.length))) return true;
    return used.has('BULLET') && !fromOne(refs.BULLET, bullets.length);
  };
  return { head, unsure };
}

/** 표 134 번호 모양 0 ~ 16 */
const SHAPES = ['DIGIT', 'CIRCLED_DIGIT', 'ROMAN_CAPITAL', 'ROMAN_SMALL', 'LATIN_CAPITAL', 'LATIN_SMALL', 'CIRCLED_LATIN_CAPITAL', 'CIRCLED_LATIN_SMALL', 'HANGUL_SYLLABLE', 'CIRCLED_HANGUL_SYLLABLE', 'HANGUL_JAMO', 'CIRCLED_HANGUL_JAMO', 'HANGUL_PHONETIC', 'IDEOGRAPH', 'CIRCLED_IDEOGRAPH', 'DECAGON_CIRCLE', 'DECAGON_CIRCLE_HANJA'];

/** 글 속 자동 번호('atno' 조종, d = 조종 아이디 뒤부터 — 표 142 · 143)의 그림 · 표 · 수식 번호. 쪽 번호 · 모르는 모양은 null */
export function hwp5AutoNum(d: Uint8Array): string | null {
  if (d.length < 12) return null;
  const v = view(d);
  const attr = v.getUint32(0, true);
  if (![3, 4, 5].includes(attr & 15)) return null;
  const s = numberText(SHAPES[(attr >>> 4) & 0xff] ?? '', v.getUint16(4, true));
  const mark = (at: number) => {
    const c = v.getUint16(at, true);
    return c ? String.fromCharCode(c) : '';
  };
  return s === null ? null : `${mark(8)}${s}${mark(10)}`;
}
