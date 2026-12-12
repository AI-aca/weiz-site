/**
 * 글자 파일 인코딩 검사(npm run check:rules · npm run check:staged 가 같이 쓴다).
 *   utf8-no-bom         : UTF-8 이어야 하고(CP949 등 다른 인코딩이면 실패), 맨 앞 BOM(EF BB BF)이 없어야 한다.
 *   no-replacement-char : 깨짐 문자 U+FFFD(다른 인코딩으로 읽었다가 저장하면 생김)가 없어야 한다.
 * 대상: src · public · supabase · scripts · docs 의 글자 파일(아래 TEXT_EXT). 그림 · 글꼴 등 바이너리는 보지 않는다.
 * 파일 바이트를 그대로 받아 검사하는 순수 함수다(자가 시험: scripts/check/selftest.mjs).
 */

export const ENCODING_ROOTS = ['src', 'public', 'supabase', 'scripts', 'docs'];
export const TEXT_EXT = /\.(astro|html|ts|tsx|js|mjs|cjs|css|json|md|txt|xml|svg|webmanifest|yml|yaml|sql|toml|csv|gs)$/i;

const REPLACEMENT = String.fromCharCode(0xfffd);
const decoder = new TextDecoder('utf-8', { fatal: true });

/** 인코딩 검사 대상(검사 범위 폴더 안의 글자 파일)인지 */
export function isEncodingTarget(rel) {
  return ENCODING_ROOTS.some((r) => rel.startsWith(`${r}/`)) && TEXT_EXT.test(rel);
}

/** 글자 파일인지(범위 폴더와 상관없이 — check:staged 용) */
export function isTextFile(rel) {
  return TEXT_EXT.test(rel);
}

/** UTF-8 이 아닌 첫 바이트의 줄 번호(1부터) */
function firstBadLine(bytes) {
  let line = 1;
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let len = 0;
    if (b < 0x80) len = 1;
    else if (b >= 0xc2 && b <= 0xdf) len = 2;
    else if (b >= 0xe0 && b <= 0xef) len = 3;
    else if (b >= 0xf0 && b <= 0xf4) len = 4;
    if (len === 0 || i + len > bytes.length) return line;
    for (let k = 1; k < len; k += 1) if ((bytes[i + k] & 0xc0) !== 0x80) return line;
    if (b === 0x0a) line += 1;
    i += len;
  }
  return line;
}

/**
 * @param {string} _rel 저장소 기준 경로(메시지용)
 * @param {Uint8Array} bytes 파일 바이트
 * @returns {{ rule: 'utf8-no-bom' | 'no-replacement-char', line: number, message: string, invalidUtf8?: true }[]}
 *   invalidUtf8: UTF-8 로 읽을 수 없는 바이트가 있다(BOM 과 구분 — 이때는 글자 검사를 더 하지 않는다. check:staged 가 본다)
 */
export function checkEncoding(_rel, bytes) {
  const findings = [];
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    findings.push({
      rule: 'utf8-no-bom',
      line: 1,
      message: '파일 맨 앞에 BOM(EF BB BF)이 있습니다. 저장소 규칙은 UTF-8(BOM 없음)입니다. 편집기에서 "UTF-8(BOM 없음)"으로 다시 저장하세요.',
    });
  }
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    findings.push({
      rule: 'utf8-no-bom',
      line: firstBadLine(bytes),
      invalidUtf8: true,
      message: 'UTF-8 이 아닌 바이트가 있습니다(CP949 등으로 저장된 듯). 한글이 깨집니다. 원본을 UTF-8 로 다시 저장하세요(셸 리다이렉트 > 로 만들지 말 것).',
    });
    return findings;
  }
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes(REPLACEMENT)) {
      findings.push({
        rule: 'no-replacement-char',
        line: i + 1,
        message: '깨짐 문자(U+FFFD)가 있습니다. 다른 인코딩으로 읽었다가 저장해 글자가 사라진 흔적입니다. 원래 글자로 되돌리세요(코드에서 꼭 필요하면 \\uFFFD 이스케이프로 쓰기).',
      });
    }
  }
  return findings;
}
