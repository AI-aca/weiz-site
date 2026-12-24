/**
 * 자료의 칸 이름(장소 · 정원 …)을 사람 이름으로 묻지 않게 한다(상황 따라가기 2026-12-24).
 * 이름 검사(ai-guard.ts)는 "학부모" 같은 직함 뒤에 온 낱말을 묻는데, 설명회 자료는 "대상: 학부모" 다음 줄이 "장소: …" · "정원: 20명"이라
 * 거의 모든 자료에서 물었고, 기본 단추를 누르면 칸 이름이 [이름]으로 가려졌다.
 * 검사 규칙은 그대로 두고, 아래 닫힌 낱말이 칸 이름 자리(줄 · 표 칸의 첫 낱말 + ":" 또는 "|")에 있을 때만 "이름이 아닙니다"로 답해 둔다.
 */
const LABELS =
  '일시 시각 장소 위치 인원 모집인원 신청방법 접수방법 접수기간 신청마감 문의처 순서 주소 비용 참가비 교습비 개강일 종료 혜택 행사명 제목 목적 취지 특징 구성 주차 교통 기타 구분 항목 세부 상세 개요 운영 등록방법 수강료'.split(' ');

/** 줄 · 표 칸의 첫 자리(글머리표 · 번호는 건너뜀) */
const HEAD = '(?:^|[\\n|])[ \\t]*(?:[-•·*]|\\d{1,2}[.)])?[ \\t]*';
const labelAt = (word: string) => new RegExp(`${HEAD}${word}[ \\t]*[:：|]`, 'u');
const SEATS = new RegExp(`${HEAD}정원[ \\t]*[:：|][^\\n|\\d]{0,12}\\d{1,4}[ \\t]*명`, 'gu');

/** 이 글에서 칸 이름으로 쓰인 낱말. "정원"은 사람 이름이기도 해서, 글 속 모든 "정원"이 칸 이름이고 값이 "n명"일 때만 */
export function labelWords(text: string): string[] {
  const out = LABELS.filter((w) => labelAt(w).test(text));
  const seats = text.match(/정원/gu)?.length ?? 0;
  const labelled = text.match(SEATS)?.length ?? 0;
  if (seats > 0 && seats === labelled) out.push('정원');
  return out;
}
