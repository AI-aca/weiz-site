/**
 * 사이트 공통 상수.
 * BRAND 는 사이트 이름 글자다. 로고 그림은 원장님이 준 로고 파일의 빨간색을 홈페이지 남색으로 바꿔 쓰고
 * (원장님 지시 2026-12-15, src/components/common/Logo.astro · scripts/logo.mjs), 이름 글자 WEIZMANN 은 그대로 둔다
 * (로고 안 세로 글자는 머리 · 바닥의 작은 크기에서 읽히지 않는다). HANDOFF 3절.
 */
export const BRAND = 'WEIZMANN';

export interface NavItem {
  label: string;
  href: string;
}

/**
 * 통합 헤더 메뉴(docs/02 "공통 메뉴", docs/04 헤더).
 * 브랜드 소개는 별도 페이지(/about)를 두지 않고 통합 메인 첫 화면 /#brand 로 연결한다(소유자 결정, docs/02).
 */
export const HUB_NAV: readonly NavItem[] = [
  { label: '브랜드 소개', href: '/#brand' },
  { label: '합격 실적', href: '/results/' },
  { label: '센터 찾기', href: '/#centers' },
  { label: '입학 절차', href: '/#process' },
  { label: '입시정보', href: '/admission/' },
  // 일정 목록 이름 하나(lib/post-event.ts EVENTS_LIST_TITLE 과 같은 글자 — 머리 묶음에 그 모듈을 넣지 않으려고 글자로 둔다, 다듬기 7차 3-5)
  { label: '설명회·간담회·행사 일정', href: '/events/' },
];

/**
 * 센터 페이지 칩 띠(docs/05 0절, 원장님 결정 2026-11-30). id 는 센터 메인의 섹션 id 와 같다.
 * 차례는 화면 칸 차례와 같다(원장님 결정 2026-12-17: 센터 소개 · 센터 이야기 · 공지사항 · 학습 과정 · 로드맵 · 오시는 길),
 * 그 사이 공지사항 뒤에 입시정보 링크를 둔다.
 * 글이 없는 칸(센터 이야기·공지사항)도 칩을 감추지 않는다(칸에 '준비 중입니다' 표시, 원장님 결정 2026-12-05).
 * href 가 있는 칩은 센터 섹션이 아니라 다른 쪽으로 가는 링크다(공지사항 뒤 입시정보 → /admission/, 원장님 결정 2026-12-17 Item 158).
 * 이런 칩은 data-chip 을 달지 않아 현재 섹션 강조(CenterNavState) · 구역 이동 시험(jump.e2e) 대상에서 빠진다.
 */
export const CENTER_CHIPS: readonly { id: string; label: string; href?: string }[] = [
  { id: 'about', label: '센터 소개' },
  { id: 'stories', label: '센터 이야기' },
  { id: 'notice', label: '공지사항' },
  { id: 'admission', label: '입시정보', href: '/admission/' },
  { id: 'program', label: '학습 과정' },
  { id: 'roadmap', label: '로드맵' },
  { id: 'map', label: '오시는 길' },
];

/** 센터 메인 경로. 끝 슬래시 정책(docs/02)에 맞춘다. */
export function centerPath(centerId: string): string {
  return `/${centerId}/`;
}
