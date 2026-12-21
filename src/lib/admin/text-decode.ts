/**
 * 메모장 · 한글 · 워드에서 [텍스트로 저장]한 .txt 파일 읽기(원장님 요구 2026-12-22 "TXT파일 … 잘 들어갈 수 있는 구조").
 * 운영실 PC 의 .txt 는 세 가지가 섞여 있다: UTF-8(요즘 메모장 기본) · UTF-16(메모장 "유니코드" 저장) · CP949(옛 메모장 "ANSI" — 한글 윈도우).
 *
 * 고르는 차례(글자 깨짐 없이 — 짐작이 틀리면 깨진 글이 AI 로 가므로 모르면 읽지 않고 쉬운 안내):
 *   1) BOM: EF BB BF → UTF-8, FF FE → UTF-16LE, FE FF → UTF-16BE
 *   2) BOM 없는 UTF-16: 짝수(또는 홀수) 자리 바이트의 30% 넘게 0 이면 그 쪽 UTF-16
 *   3) UTF-8 로 엄격하게(틀린 바이트가 하나라도 있으면 실패) 읽히면 UTF-8
 *   4) 아니면 CP949(브라우저 · Node 의 'euc-kr' 디코더 = windows-949). 바꿀 수 없는 글자(U+FFFD)가 나오면 실패
 *   그 밖: 0 바이트가 섞인 그림 · 실행 파일 같은 것은 실패('binary')
 * 화면 · DOM 에 기대지 않는 순수 함수(node --test).
 */

export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'cp949';
export type TextDecodeResult = { ok: true; text: string; encoding: TextEncodingName } | { ok: false; code: 'encoding' | 'binary' | 'empty' };

export const TEXT_DECODE_MESSAGE = {
  encoding: '텍스트 파일의 글자를 읽지 못했습니다(글자 깨짐). 메모장에서 열어 [다른 이름으로 저장] → 인코딩 "UTF-8"로 저장한 뒤 올리거나, 글을 복사해 메모 칸에 붙여 넣어 주세요.',
  binary: '텍스트 파일이 아닙니다. 글자만 든 .txt 파일을 올려 주세요.',
  empty: '텍스트 파일에 글자가 없습니다.',
} as const;

export const ENCODING_LABEL: Readonly<Record<TextEncodingName, string>> = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16',
  'utf-16be': 'UTF-16',
  cp949: '한글 완성형(CP949)',
};

/** 홀 · 짝 자리 0 바이트 비율(앞 4,000 바이트) */
function zeroRatio(b: Uint8Array, odd: 0 | 1): number {
  const n = Math.min(b.length, 4000);
  let zeros = 0;
  let all = 0;
  for (let i = odd; i < n; i += 2) {
    all += 1;
    if (b[i] === 0) zeros += 1;
  }
  return all ? zeros / all : 0;
}

function decodeWith(label: string, b: Uint8Array, fatal: boolean): string | null {
  try {
    return new TextDecoder(label, { fatal, ignoreBOM: false }).decode(b);
  } catch {
    return null;
  }
}

/** 그럴듯한 글자 비율: 한글 음절 · 자모, 영문 · 숫자 · 띄어쓰기 · 줄바꿈, 흔한 문장 부호(앞 2,000자) */
export function plausible(t: string): number {
  const chars = [...t.slice(0, 2000)];
  if (!chars.length) return 0;
  const ok = chars.filter((c) => /[\uAC00-\uD7A3\u3131-\u318E\u0020-\u007E\t\n\r\u00B7\u2010-\u203B\u2190-\u21FF\u2460-\u24FF\u25A0-\u25FF\u3000-\u303F\uFF01-\uFF5E\u00A0]/.test(c)).length;
  return ok / chars.length;
}

/** 줄 끝(\r\n · \r)을 \n 으로, 끝 빈칸 정리 */
const tidy = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');

export function decodeText(bytes: Uint8Array): TextDecodeResult {
  if (!bytes.length) return { ok: false, code: 'empty' };
  const done = (text: string, encoding: TextEncodingName): TextDecodeResult => {
    const t = tidy(text);
    if (!t.trim()) return { ok: false, code: 'empty' };
    // 제어 글자(탭 · 줄바꿈 빼고)가 많으면 텍스트가 아니다
    const ctrl = (t.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) ?? []).length;
    if (ctrl > Math.max(2, t.length * 0.01)) return { ok: false, code: 'binary' };
    return { ok: true, text: t, encoding };
  };
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) {
    const t = decodeWith('utf-8', bytes.subarray(3), true);
    return t === null ? { ok: false, code: 'encoding' } : done(t, 'utf-8');
  }
  if (a === 0xff && b === 0xfe) {
    const t = decodeWith('utf-16le', bytes.subarray(2), true);
    return t === null ? { ok: false, code: 'encoding' } : done(t, 'utf-16le');
  }
  if (a === 0xfe && b === 0xff) {
    const t = decodeWith('utf-16be', bytes.subarray(2), true);
    return t === null ? { ok: false, code: 'encoding' } : done(t, 'utf-16be');
  }
  // BOM 없는 UTF-16: 띄어쓰기 · 줄바꿈 · 영문 · 숫자는 한쪽 자리 바이트가 0 이다(한글 글자도 가끔 0). 0 이 어느 쪽이든 5% 넘으면
  // 두 바이트 차례로 다 읽어 보고, 그럴듯한 글자(한글 · 영문 · 숫자 · 띄어쓰기 · 흔한 문장 부호)가 90% 넘는 쪽을 고른다. 둘 다 아니면 글자 파일이 아니다(아래 binary)
  if (bytes.length >= 4 && bytes.length % 2 === 0 && Math.max(zeroRatio(bytes, 0), zeroRatio(bytes, 1)) > 0.05) {
    const tries = (['utf-16le', 'utf-16be'] as const)
      .map((enc) => ({ enc, t: decodeWith(enc, bytes, true) }))
      .filter((x): x is { enc: 'utf-16le' | 'utf-16be'; t: string } => x.t !== null)
      .map((x) => ({ ...x, p: plausible(x.t) }))
      .sort((x, y) => y.p - x.p);
    if (tries[0] && tries[0].p >= 0.9) return done(tries[0].t, tries[0].enc);
  }
  if (bytes.includes(0)) return { ok: false, code: 'binary' };
  const u8 = decodeWith('utf-8', bytes, true);
  if (u8 !== null) return done(u8, 'utf-8');
  const k = decodeWith('euc-kr', bytes, false);
  if (k === null || k.includes('\uFFFD') || plausible(k) < 0.9) return { ok: false, code: 'encoding' };
  return done(k, 'cp949');
}

/** 상한(코드 포인트 수)에서 자르기 — 잘랐으면 cut true */
export function cutText(text: string, max: number): { text: string; cut: boolean; length: number } {
  const chars = [...text];
  return chars.length > max ? { text: chars.slice(0, max).join(''), cut: true, length: chars.length } : { text, cut: false, length: chars.length };
}
