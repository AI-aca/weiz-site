/**
 * 정식 주소로 나가면 안 되는 글자(공개 날 예행연습 2026-12-25): 원장님이 정할 값의 자리표시 · 샘플 표시가 방문자 쪽에 남았는지.
 * site-url.mjs --dist(배포 직전 — deploy.yml)가 정식 주소 빌드면 배포를 막고, 테스트 주소(*.pages.dev) 빌드면 알림만 한다.
 * 예전에는 npm run placeholders 가 기록만 해서, 자리표시가 남은 채로도 배포가 끝까지 갔다.
 *
 * 막는 것
 *   - 코드가 적는 자리표시: "[… 확정 필요]", "[송도센터 법인명]"처럼 센터 이름 + 정해진 말, LITERALS 의 글자 그대로.
 *     새 자리표시를 코드에 더했는데 여기서 모르면 leftovers.test.mjs 가 떨어진다(src 의 대괄호 글자를 모두 훑는다)
 *   - "[샘플]" · "[가짜]": 화면 확인용 글 · 일정이 아직 공개 중이다(docs/17 1-7)
 * 막지 않는 것: 원장님 · 센터 관리자가 쓴 글의 대괄호("[필독]" · "[송도센터] 겨울 특강" · "[예약 필요]"). 글 · 일정 쪽 본문은 표시 글자만 본다.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { CONTENT_PAGE } from './seo-pages.mjs';

/** 센터 이름 뒤에 붙는 말(Footer.astro · privacy · BookingForm · CenterMap · CenterHero) */
const TAILS = ['법인명', '대표자', '사업자등록번호', '학원 등록번호 · 관할 교육지원청', '주소', '전화', '전화번호', '개인정보 보호책임자', '보호책임자 연락처', '영문 표기'];
const LITERALS = ['[센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징]', '[운영 시간]', '[센터 전화번호]', '[센터 전화번호 미정]', '[지도 링크 미정]', '[네이버 지도 · 카카오맵 연결]', '[동 이름]', '[날짜 시간]', '[도메인-미정]'];
const CODE_MARK = [/^\[[^[\]]*확정 필요(?: —[^[\]]*)?\]$/, new RegExp(`^\\[\\S{1,20}센터 (?:${TAILS.join('|')})\\]$`)];
const SAMPLE_MARK = /^\[(?:샘플|가짜)\]$/;

/** 코드가 적는 자리표시인가(대괄호까지 든 글자) */
export const isCodeMark = (s) => LITERALS.includes(s) || CODE_MARK.some((re) => re.test(s));

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

/** 화면 글자와 사람이 읽는 속성에서 [대괄호] 글자를 모두 뽑는다(npm run placeholders 와 같이 쓴다) */
export function extractBrackets(html) {
  const cleaned = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ');
  const texts = [];
  for (const m of cleaned.matchAll(/\s(?:alt|aria-label|title|placeholder|content)\s*=\s*"([^"]*)"/gi)) texts.push(decode(m[1]));
  texts.push(...decode(cleaned.replace(/<[^>]*>/g, '\n')).split('\n'));
  return texts.flatMap((t) => [...t.replace(/\s+/g, ' ').matchAll(/\[[^[\]]{1,200}\]/g)].map((m) => m[0]));
}

/**
 * @param {string} distDir
 * @returns {Promise<string[]>} 남은 글자마다 한 줄(어느 쪽에 있는지 함께)
 */
export async function checkLeftovers(distDir) {
  const at = new Map();
  for (const e of await readdir(distDir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.html')) continue;
    const rel = path.relative(distDir, path.join(e.parentPath, e.name)).split(path.sep).join('/');
    if (rel.startsWith('admin/')) continue;
    const page = rel.replace(/index\.html$/, '');
    const written = CONTENT_PAGE.test(page);
    for (const s of extractBrackets(await readFile(path.join(distDir, rel), 'utf8'))) {
      if (SAMPLE_MARK.test(s) || (!written && isCodeMark(s))) at.set(s, (at.get(s) ?? new Set()).add(`/${page}`));
    }
  }
  return [...at].map(([s, pages]) => {
    const list = [...pages].sort();
    const where = `${list.slice(0, 3).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}쪽` : ''}`;
    return SAMPLE_MARK.test(s) ? `샘플 글이 아직 공개 중입니다: ${s} — ${where}(docs/17 1-7)` : `원장님이 정할 값이 비어 있습니다: ${s} — ${where}(docs/17 1절)`;
  });
}
