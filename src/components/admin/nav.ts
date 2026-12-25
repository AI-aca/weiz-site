/** 관리자 메뉴(docs/08 메뉴 표). ownerOnly 는 총괄 관리자에게만 보인다. */
export interface AdminNavItem {
  key: string;
  label: string;
  href: string;
  ownerOnly?: boolean;
}

/** 메뉴 묶음: 왼쪽 메뉴(1024px 이상)에 작은 회색 묶음 이름으로 보인다. 휴대폰 가로 메뉴는 같은 차례로 한 줄 */
export interface AdminNavGroup {
  key: string;
  label: string;
  items: readonly AdminNavItem[];
}

/**
 * 원장님 결정(2026-11-30): 강좌·수강신청·시간표·내신분석·후기 메뉴를 빼고 글(공지사항·센터 이야기·입시정보)을 넣었다.
 * 원장님 승인(2026-12-17, Item 154): 메뉴를 세 묶음으로 — 운영 현황 · 홈페이지 관리 · 설정. 입시정보(총괄만)는 홈페이지 관리 맨 아래.
 * 원장님 승인(2026-12-17, Item 155): 설정 맨 아래에 활동 로그(총괄만).
 */
export const ADMIN_NAV_GROUPS: readonly AdminNavGroup[] = [
  {
    key: 'ops',
    label: '운영 현황',
    items: [
      { key: 'dashboard', label: '대시보드', href: '/admin/' },
      // 원장님(통합 관리자)의 확인 대기 목록(2단계-나). 건수는 boot.ts 가 채운다.
      { key: 'review', label: '확인 대기', href: '/admin/review/', ownerOnly: true },
      { key: 'inquiries', label: '예약함', href: '/admin/inquiries/' },
    ],
  },
  {
    key: 'site',
    label: '홈페이지 관리',
    items: [
      { key: 'notices', label: '공지사항', href: '/admin/notices/' },
      { key: 'stories', label: '센터 이야기', href: '/admin/stories/' },
      { key: 'events', label: '설명회·간담회·행사', href: '/admin/events/' },
      { key: 'results', label: '합격 실적', href: '/admin/results/' },
      { key: 'admission', label: '입시정보', href: '/admin/admission/', ownerOnly: true },
    ],
  },
  {
    key: 'settings',
    label: '설정',
    items: [
      { key: 'center', label: '센터 정보', href: '/admin/center/' },
      // 총괄 지시(2026-12-25): 교습비 표 — 센터 관리자는 보기만
      { key: 'tuition', label: '교습비 안내', href: '/admin/tuition/' },
      { key: 'accounts', label: '관리자 계정', href: '/admin/accounts/', ownerOnly: true },
      // 원장님 승인(2026-12-17, Item 155): 활동 로그는 총괄 관리자만 — 설정 맨 아래
      { key: 'logs', label: '활동 로그', href: '/admin/logs/', ownerOnly: true },
    ],
  },
];

/** 묶음을 푼 메뉴 차례(묶음 차례 그대로) */
export const ADMIN_NAV: readonly AdminNavItem[] = ADMIN_NAV_GROUPS.flatMap((g) => g.items);
