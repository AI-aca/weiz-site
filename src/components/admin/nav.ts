/** 관리자 메뉴(docs/08 메뉴 표 순서). ownerOnly 는 통합 관리자에게만 보인다. */
export interface AdminNavItem {
  key: string;
  label: string;
  href: string;
  ownerOnly?: boolean;
}

export const ADMIN_NAV: readonly AdminNavItem[] = [
  { key: 'dashboard', label: '대시보드', href: '/admin/' },
  { key: 'inquiries', label: '예약함', href: '/admin/inquiries/' },
  { key: 'applications', label: '수강신청', href: '/admin/applications/' },
  { key: 'courses', label: '강좌', href: '/admin/courses/' },
  { key: 'notices', label: '공지', href: '/admin/notices/' },
  { key: 'events', label: '설명회', href: '/admin/events/' },
  { key: 'results', label: '합격 실적', href: '/admin/results/' },
  { key: 'timetables', label: '시간표', href: '/admin/timetables/' },
  { key: 'exams', label: '내신분석', href: '/admin/exams/' },
  { key: 'reviews', label: '후기', href: '/admin/reviews/' },
  { key: 'center', label: '센터 정보', href: '/admin/center/' },
  { key: 'accounts', label: '관리자 계정', href: '/admin/accounts/', ownerOnly: true },
];
