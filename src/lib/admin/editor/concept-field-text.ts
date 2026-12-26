/**
 * [참고] 칸 이름 · 빈 칸 문구: 고치기 칸(./look-concept.ts)과 본문 칸(./concept-body.ts)이 같은 말을 쓴다.
 * 따로 둔 까닭(2026-12-27): 글 목록 화면의 본문 칸은 이 네 줄만 쓰는데 look-concept.ts 가 AI 규칙 파일(ai-guard.ts)까지 끌어왔다.
 */
export const CONCEPT_FIELD_TEXT = {
  titleLabel: '[참고] 제목',
  needTitle: '[참고] 제목을 넣어 주세요.',
  needDefinition: '용어 뜻을 넣어 주세요.',
  needPrinciple: '원리를 넣어 주세요.',
} as const;
