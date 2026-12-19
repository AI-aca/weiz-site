/**
 * 일정 묶음 이름 검사(event-names) — 설명회 · 간담회 · 행사를 가리키는 이름을 화면마다 하나로(화면 통일 점검 2026-12-19 가6 · F, 총괄 결정).
 *   묶음 이름: "설명회·간담회·행사"(목록 제목 · 머리 메뉴 · 관리자 왼쪽 메뉴 · 화면 제목)
 *   줄여 쓸 자리: "일정"(빈 목록 · 대시보드 칸 · 칩 · 배지)
 *   그대로 두는 것: 공지 분류 이름 "설명회 및 간담회"(원장님 결정 2026-12-14 · 12-17), 낱개 종류 이름 "설명회" · "간담회"(EVENT_KIND_LABEL),
 *   "이 설명회는 …"처럼 한 일정을 가리키는 말.
 * 막는 꼴(정한 이름 밖 묶음 이름): "설명회 목록" · "이번 주 설명회" · "예정된 설명회" · "아직 설명회" · 행사가 빠진 "설명회·간담회".
 * 보는 곳: 코드 문자열(주석 지움 — 관리자 화면 포함) · 빌드된 화면 글자(dist HTML, 태그 · 스크립트 지움). 시험 파일 · 이 검사 자신(scripts/check)은 보지 않는다.
 * 보지 않는 것: 검색 설명 글(meta description — 총괄 확정 문구, scripts/check/page-copy.test.mjs)과 페이지 소스의 description 속성.
 * 다른 PR 이 고치는 줄은 PENDING 에 까닭과 함께(그 PR 이 병합되면 지운다 — 지운 줄이 남아 있으면 검사가 알린다).
 * 순수 함수다(자가 시험: scripts/check/selftest.mjs).
 */
import { stripComments } from './removed-features.mjs';

/** @typedef {{ line: number, message: string }} Finding */

export const EVENT_GROUP_NAME = '설명회·간담회·행사';
export const EVENT_SHORT_NAME = '일정';

/** 정한 이름 밖 묶음 이름 */
export const OFF_NAMES = [
  { re: /설명회\s?목록/g, fix: `"${EVENT_GROUP_NAME} 일정" 또는 "일정 목록"` },
  { re: /이번\s?주\s?설명회/g, fix: '"이번 주 일정"' },
  { re: /예정된\s?설명회/g, fix: '"예정된 일정"' },
  { re: /아직\s?설명회/g, fix: '"아직 일정이 없습니다"' },
  { re: /설명회\s?·\s?간담회(?!\s?·\s?행사)/g, fix: `"${EVENT_GROUP_NAME}"(행사까지) 또는 줄여 "일정"` },
];

/**
 * 다른 PR 이 고치는 줄(겹쳐 고치면 충돌) — 키: 파일, 값: [그 줄에 든 글자, 까닭]. 병합되면 지운다.
 * @type {Record<string, [string, string][]>}
 */
export const PENDING = {
  'src/lib/booking.ts': [['다른 일정은 설명회 목록에서 확인해 주세요', '글 안 예약 창 거절 끝말(POST_REJECT_TAIL) — 화면 통일 가3 PR 이 고침(2026-12-19)']],
  'src/lib/admin/inbox-more.ts': [['설명회·간담회 화면에서 [마감 풀기]', '관리자 예약함 — 예약함 PR 이 고침(2026-12-19)']],
};

const TEST_PATH = /(^|\/)(__tests__|tests)\/|\.test\.|\.e2e\./;
const CODE_EXT = /\.(astro|ts|tsx|js|mjs)$/;

/** @returns {'code' | 'dist' | null} */
export function eventNamesKind(rel) {
  if (rel.startsWith('dist/')) return /\.html$/.test(rel) ? 'dist' : null;
  if (rel.startsWith('src/') && CODE_EXT.test(rel) && !TEST_PATH.test(rel)) return 'code';
  return null;
}

export const isEventNamesTarget = (rel) => eventNamesKind(rel) !== null;

const blankOut = (s) => s.replace(/[^\n]/g, ' ');

/** 빌드된 HTML 에서 화면 글자만 남긴다(태그 · 속성 지움 — 검색 설명 글은 확정 문구라 보지 않는다) */
function htmlText(text) {
  return text
    .replace(/<script\b[\s\S]*?<\/script>/gi, blankOut)
    .replace(/<style\b[\s\S]*?<\/style>/gi, blankOut)
    .replace(/<!--[\s\S]*?-->/g, blankOut)
    .replace(/<[^>]*>/g, blankOut);
}

/**
 * @param {string} rel 저장소 기준 경로
 * @param {string} text 파일 내용
 * @returns {Finding[]}
 */
export function checkEventNames(rel, text) {
  const kind = eventNamesKind(rel);
  if (!kind) return [];
  const body = kind === 'code' ? stripComments(text).replace(/\bdescription=\{?[`'"][^`'"]*[`'"]\}?/g, blankOut) : htmlText(text);
  const pending = PENDING[rel] ?? [];
  /** @type {Finding[]} */
  const out = [];
  const lines = body.split('\n');
  lines.forEach((line, i) => {
    for (const t of OFF_NAMES) {
      t.re.lastIndex = 0;
      const m = t.re.exec(line);
      if (!m) continue;
      if (pending.some(([s]) => line.includes(s))) continue;
      out.push({
        line: i + 1,
        message: `정한 이름 밖 일정 묶음 이름 "${m[0]}" — ${t.fix} 로 쓰세요(묶음 이름 "${EVENT_GROUP_NAME}", 줄여 쓸 자리 "${EVENT_SHORT_NAME}", 공지 분류 "설명회 및 간담회"는 그대로 — 화면 통일 가6, scripts/check/event-names.mjs).`,
      });
    }
  });
  if (kind === 'code') {
    for (const [s, why] of pending) {
      if (!text.includes(s)) out.push({ line: 1, message: `event-names PENDING 의 "${s}"(${why})가 이 파일에 없습니다 — 그 PR 이 고쳤으면 scripts/check/event-names.mjs PENDING 에서 지우세요.` });
    }
  }
  return out;
}
