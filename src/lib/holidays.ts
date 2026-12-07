/**
 * 공휴일 자료(src/data/holidays.json) 읽기 — 소식지 글을 만들 때 그 달 공휴일을 소식지 자료(template_data.holidays)에 복사하는 데 쓴다.
 * 방문자 화면은 이 파일을 쓰지 않는다(소식지에 복사된 값만 그린다). 그래서 공휴일 표를 고쳐도 이미 만든 소식지는 바뀌지 않는다.
 * 정상수업·휴원은 자료 파일에 없다. 소식지마다(센터마다) 정한다 — 복사할 때 open 의 처음 값은 부르는 쪽이 정한다.
 */
import data from '../data/holidays.json' with { type: 'json' };

export interface Holiday {
  /** YYYY-MM-DD */
  date: string;
  name: string;
  /** 근거 조문(공휴일 규정 제2조 각 호 · 제3조 대체공휴일 · 공직선거법 제34조 등) */
  basis: string;
  /** 근거를 확인한 주소(국가법령정보센터 조문 · 월력요항 공고) */
  urls: readonly string[];
  /** 이 날을 근거와 맞춰 본 날(YYYY-MM-DD) */
  checked: string;
}

export const HOLIDAYS: readonly Holiday[] = data.holidays;
/** 공휴일 자료를 공식 자료와 맞춰 본 날 */
export const HOLIDAYS_CHECKED: string = data.checked;
export const HOLIDAY_SOURCES: readonly { id: string; what: string; title: string; url: string }[] = data.sources;

/** 자료가 있는 해(이 밖의 해는 공휴일을 자동으로 채우지 않는다) */
export function holidayYears(): number[] {
  return [...new Set(HOLIDAYS.map((h) => Number(h.date.slice(0, 4))))].sort((a, b) => a - b);
}

/** 그 달(YYYY-MM)의 공휴일, 날짜순. 자료가 없는 해면 빈 목록. */
export function holidaysOf(month: string): Holiday[] {
  return HOLIDAYS.filter((h) => h.date.startsWith(`${month}-`)).sort((a, b) => a.date.localeCompare(b.date));
}
