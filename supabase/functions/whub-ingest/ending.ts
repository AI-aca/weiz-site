/**
 * 말끝만 바뀌었나(원장님 말투 결정 2026-12-29, 총괄 결정 — PR 445 재작업). 순수 모듈.
 * 다듬은 글은 "받은 문장의 마지막 어절에서 프로그램이 만들 수 있는 합니다체 말끝"일 때만 받는다. 나쁜 꼴을 하나씩 막지 않고, 받는 꼴만 정한다.
 *   1. 줄 수 · 줄마다의 문장 수와 차례가 같다(문장 나누기는 _shared/formal-tone.ts 와 같은 규칙).
 *   2. 이미 합니다체인 문장은 글자 그대로다.
 *   3. 아닌 문장은 마지막 어절 앞이 글자 하나까지 같다(여러 칸 빈칸은 한 칸으로 본다).
 *   4. 마지막 어절은 formalEndings() 가 만든 것 가운데 하나다(빈칸은 빼고 견줌. 숫자는 붙은 채로). 끝 부호는 마침표만 다를 수 있다.
 * 말끝 표는 docs/20 3-1-2 에 그대로 적는다(시험이 표의 예를 본다).
 */
import { isFormalSentence, sentencePieces } from '../_shared/formal-tone.ts';

const HANGUL = /[가-힣]/u;
const GA = 0xac00;
/** 끝소리 번호: ㄴ 4 · ㄹ 8 · ㄻ 10 · ㅁ 16 · ㅂ 17 · ㅆ 20 */
const isSyllable = (c: string) => /^[가-힣]$/u.test(c);
const finalOf = (c: string) => (isSyllable(c) ? (c.charCodeAt(0) - GA) % 28 : -1);
const withFinal = (c: string, f: number) => String.fromCharCode(c.charCodeAt(0) - finalOf(c) + f);

/** "임"으로 끝나지만 말끝이 아닌 이름씨(책임 → "책입니다"가 되지 않게) */
export const NOUNS_IN_IM = ['책임', '게임', '모임', '타임', '프레임'] as const;

/** 줄어든 해요체 모음 → 줄기 모음(와 → 오, 워 → 우, 려 → 리, 해 → 하, 돼 → 되) */
const UNCONTRACT: Readonly<Record<string, string>> = { ㅘ: 'ㅗ', ㅝ: 'ㅜ', ㅕ: 'ㅣ', ㅙ: 'ㅚ' };
const VOWELS = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const stemOf = (c: string): string => {
  if (c === '해') return '하';
  const code = c.charCodeAt(0) - GA;
  const to = UNCONTRACT[VOWELS[Math.floor(code / 28) % 21]];
  return to ? String.fromCharCode(c.charCodeAt(0) + (VOWELS.indexOf(to) - (Math.floor(code / 28) % 21)) * 28) : c;
};

/** 줄기에 합니다체를 붙인다: 받침 없음 · ㄹ → ㅂ니다(하 → 합니다, 만들 → 만듭니다), 그 밖 → 습니다(많 → 많습니다) */
function attach(stem: string): string[] {
  const last = stem.slice(-1);
  if (!isSyllable(last)) return [];
  const f = finalOf(last);
  return [f === 0 || f === 8 ? `${stem.slice(0, -1)}${withFinal(last, 17)}니다` : `${stem}습니다`];
}

/** 마지막 어절(부호 뗌) → 받을 수 있는 합니다체 꼴. 만들 수 없으면 빈 목록(그 문장은 다듬지 못함) */
export function formalEndings(word: string): string[] {
  const w = word.normalize('NFC');
  const x = w.slice(0, -1);
  const c = w.slice(-1);
  const prev = x.slice(-1);
  const out: string[] = [];
  const noun = (NOUNS_IN_IM as readonly string[]).some((n) => w.endsWith(n));
  // 해요체
  if (c === '요') {
    if (/(?:이에|예)$/u.test(x)) out.push(`${x.replace(/(?:이에|예)$/u, '')}입니다`);
    else if (/[아어]$/u.test(x) && finalOf(x.slice(-2, -1)) > 0) out.push(`${x.slice(0, -1)}습니다`);
    else if (isSyllable(prev) && finalOf(prev) === 0 && !/[세네군죠지까나]$/u.test(prev)) out.push(...attach(`${x.slice(0, -1)}${stemOf(prev)}`));
    return out;
  }
  // 반말 "~다"
  if (c === '다' && isSyllable(prev)) {
    if (prev === '이') return [`${x.slice(0, -1)}입니다`];
    const f = finalOf(prev);
    if (prev === '는' && finalOf(x.slice(-2, -1)) > 0) return [`${x.slice(0, -1)}습니다`];
    if (f === 4) return [`${x.slice(0, -1)}${withFinal(prev, 17)}니다`];
    return [...attach(x), ...(f === 0 ? [`${x}입니다`] : [])];
  }
  // "~임" · "~음" · "~됨" · "~함" · 그 밖의 ㅁ 끝
  if (c === '임' && !noun) return [`${x}입니다`];
  // ㄹ 받침 뒤 "음"은 이름씨다(얼음 · 걸음 · 물음)
  if (c === '음' && finalOf(prev) > 0 && finalOf(prev) !== 8) out.push(`${x}습니다`);
  else if (c === '됨') out.push(`${x}됩니다`, `${x}되었습니다`, `${x}됐습니다`);
  else if (c === '함') out.push(`${x}합니다`, `${x}했습니다`, `${x}하였습니다`);
  else if (isSyllable(c) && (finalOf(c) === 16 || finalOf(c) === 10) && x && !noun) {
    out.push(`${x}${withFinal(c, 17)}니다`);
    // ㅂ 이 바뀐 줄기: 쉬움 → 쉽습니다, 어려움 → 어렵습니다
    if (c === '움' && finalOf(prev) === 0) out.push(`${x.slice(0, -1)}${withFinal(prev, 17)}습니다`);
  }
  // 이름씨로 끝난 문장: 그 낱말 뒤에 "입니다"만 붙인다
  if (!/(?:[았었였했겠]음|됨)$/u.test(w)) out.push(`${w}입니다`);
  return out;
}

/** 문장 → 몸 · 괄호 덧말 · 끝 부호(마침표만 빼고) */
function parts(sentence: string): { body: string; tail: string } {
  const s = sentence.normalize('NFC').replace(/[^\S\n]+/gu, ' ').trim();
  const m = /^(.*?)(\s*[(（][^()（）]*[)）])?([^\p{L}\p{N}%)）]*)$/su.exec(s);
  return { body: m?.[1] ?? s, tail: `${m?.[2] ?? ''}${(m?.[3] ?? '').replace(/\./g, '')}` };
}
const squash = (s: string) => s.replace(/\s+/g, '');
const numbers = (s: string) => (s.match(/\d+/g) ?? []).join(' ');

/** 문장 하나가 말끝만 바뀌었나. 걸린 코드 또는 null */
export function checkSentence(from: string, to: string): 'check_front' | 'check_ending' | null {
  const a = parts(from);
  const b = parts(to);
  if (!HANGUL.test(from) || /[:：]$/u.test(from.trim()) || isFormalSentence(from)) return a.body === b.body && a.tail === b.tail ? null : 'check_front';
  const cut = a.body.lastIndexOf(' ') + 1;
  if (!b.body.startsWith(a.body.slice(0, cut)) || a.tail !== b.tail) return 'check_front';
  const last = a.body.slice(cut);
  const ending = b.body.slice(cut);
  // "것같음 → 것 같습니다"처럼 띄어 쓴 것은 받되, 숫자를 가르는 빈칸은 받지 않는다
  return isFormalSentence(to) && numbers(last) === numbers(ending) && formalEndings(last).includes(squash(ending)) ? null : 'check_ending';
}

/** 칸 하나가 말끝만 바뀌었나 */
export function checkEndings(from: string, to: string): 'check_sentences' | 'check_front' | 'check_ending' | null {
  const a = from.split('\n');
  const b = to.split('\n');
  if (a.length !== b.length) return 'check_sentences';
  for (const [i, line] of a.entries()) {
    const x = sentencePieces(line);
    const y = sentencePieces(b[i]);
    if (x.length !== y.length) return 'check_sentences';
    for (const [j, s] of x.entries()) {
      const bad = checkSentence(s, y[j]);
      if (bad) return bad;
    }
  }
  return null;
}
