/**
 * 받침에 맞는 조사 고르기(값이 바뀌는 글자 뒤에 '을/를', '으로/로'를 고정해 쓰지 않기 위함).
 *
 * - 한글: 마지막 글자의 받침으로 고른다. 'ㄹ' 받침 뒤에는 '로'.
 * - 숫자: 읽는 소리로 고른다(0 영·3 삼·6 육 = 받침, 1 일·7 칠·8 팔 = ㄹ 받침, 나머지 = 받침 없음).
 *   전화번호처럼 숫자로 끝나는 값에 쓴다.
 * - 끝의 괄호·따옴표·마침표 등은 건너뛰고 그 앞 글자를 본다(예: "[송도센터 전화번호]" → '호').
 * - 그 밖의 글자(영문 등)는 판단하지 않고 '을(를)', '(으)로', '이(가)', '은(는)'을 돌려준다(화면 글자 규칙 check:rules 의 예외 — 이 파일만).
 */

type Final = 'none' | 'rieul' | 'other';

const DIGIT_FINAL: Record<string, Final> = {
  '0': 'other',
  '1': 'rieul',
  '2': 'none',
  '3': 'other',
  '4': 'none',
  '5': 'none',
  '6': 'other',
  '7': 'rieul',
  '8': 'rieul',
  '9': 'none',
};

const SKIP = /[\s\])}>"'”’」』.,·…-]/;

function lastFinal(word: string): Final | null {
  for (let i = word.length - 1; i >= 0; i -= 1) {
    const ch = word[i];
    if (SKIP.test(ch)) continue;
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      if (jong === 0) return 'none';
      return jong === 8 ? 'rieul' : 'other';
    }
    return DIGIT_FINAL[ch] ?? null;
  }
  return null;
}

/** 주격 조사: 받침 있으면 '이', 없으면 '가'. */
export function iGa(word: string): '이' | '가' | '이(가)' {
  const f = lastFinal(word);
  if (f === null) return '이(가)';
  return f === 'none' ? '가' : '이';
}

/** 목적격 조사: 받침 있으면 '을', 없으면 '를'. */
export function eulReul(word: string): '을' | '를' | '을(를)' {
  const f = lastFinal(word);
  if (f === null) return '을(를)';
  return f === 'none' ? '를' : '을';
}

/** 보조사: 받침 있으면 '은', 없으면 '는'. */
export function eunNeun(word: string): '은' | '는' | '은(는)' {
  const f = lastFinal(word);
  if (f === null) return '은(는)';
  return f === 'none' ? '는' : '은';
}

/** 방향·수단 조사: 'ㄹ' 외 받침이면 '으로', 받침 없거나 'ㄹ'이면 '로'. */
export function euroRo(word: string): '으로' | '로' | '(으)로' {
  const f = lastFinal(word);
  if (f === null) return '(으)로';
  return f === 'other' ? '으로' : '로';
}
