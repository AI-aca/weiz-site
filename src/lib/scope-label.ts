/**
 * 구역 머리 작은 윗글(.kicker)의 범위 글자 — 어느 센터 · 어느 범위의 것인지 알려 주는 자리에만 쓴다(docs/03 "화면끼리 같은 요소").
 * 짝이 되는 화면(통합 메인 구역 ↔ 하위 페이지 머리)이 같은 함수를 불러 같은 글자가 나오게 한다(ui-same 검사가 짝끼리 같은지 본다).
 * 센터 한 곳의 구역은 센터 이름(center.name)을 그대로 쓴다.
 */
import { centerCountWord } from './centers';

/** 여러 센터 글을 모은 목록 · 일정("다섯 개 센터 통합" 꼴): 공지 · 입시정보 · 설명회 */
export const hubScopeLabel = (centerCount: number): string => `${centerCountWord(centerCount)} 센터 통합`;

/** 센터 모두("다섯 개 센터" 꼴): 센터 고르기 · 예약 */
export const hubCentersLabel = (centerCount: number): string => `${centerCountWord(centerCount)} 센터`;

/** 합격 실적 범위 줄("다섯 개 센터 · 역대 누적" 꼴 — 다른 윗글과 같은 숫자 쓰는 법): 통합 메인 숫자판 · /results/ */
export const resultsScopeLabel = (centerCount: number): string => `${centerCountWord(centerCount)} 센터 · 역대 누적`;

/** 센터 한 곳의 합격 실적("송도센터 · 역대 누적" 꼴): 센터 메인 숫자판 — 통합 숫자판과 같은 자리(윗글)에 범위 */
export const centerResultsLabel = (centerName: string): string => `${centerName} · 역대 누적`;

/** /results/ 머리 소개 한 줄 — 범위 이름("다섯 개 센터" · "송도센터")에 맞춰(센터를 고르면 그 센터로, 총괄 12) */
export const resultsIntro = (scopeName: string): string => `${centerResultsIntro(scopeName)} 센터를 고르면 센터별 실적을 볼 수 있습니다.`;

/** /{센터}/results/ 머리 소개 한 줄(센터 고르기가 없는 화면) */
export const centerResultsIntro = (centerName: string): string => `${centerName} 재원생의 합격 실적입니다.`;
