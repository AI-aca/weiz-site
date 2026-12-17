/** 관리자 메뉴(docs/08 메뉴 표 순서). ownerOnly 는 총괄 관리자에게만 보인다. */
export interface AdminNavItem {
  key: string;
  label: string;
  href: string;
  ownerOnly?: boolean;
}

/** 원장님 결정(2026-11-30): 강좌·수강신청·시간표·내신분석·후기 메뉴를 빼고 글(공지사항·센터 이야기·입시정보)을 넣었다. */
export const ADMIN_NAV: readonly AdminNavItem[] = [
  { key: 'dashboard', label: '대시보드', href: '/admin/' },
  // 원장님(통합 관리자)의 확인 대기 목록(2단계-나). 건수는 boot.ts 가 채운다.
  { key: 'review', label: '확인 대기', href: '/admin/review/', ownerOnly: true },
  { key: 'inquiries', label: '예약함', href: '/admin/inquiries/' },
  { key: 'notices', label: '공지사항', href: '/admin/notices/' },
  { key: 'stories', label: '센터 이야기', href: '/admin/stories/' },
  { key: 'admission', label: '입시정보', href: '/admin/admission/', ownerOnly: true },
  { key: 'events', label: '설명회', href: '/admin/events/' },
  { key: 'results', label: '합격 실적', href: '/admin/results/' },
  { key: 'center', label: '센터 정보', href: '/admin/center/' },
  { key: 'accounts', label: '관리자 계정', href: '/admin/accounts/', ownerOnly: true },
];
