/**
 * AI 글쓰기 프롬프트 표시 글자(글 자동화 7단계, 계획서 1-I 마지막 줄).
 * 서버 함수 ai-write 는 system_instruction 의 첫 줄을 이 글자로 시작한다.
 * 프롬프트는 서버에만 있어야 한다: src · public · 빌드 결과(dist)에 이 글자가 나오면 npm run check 가 실패한다
 * (scripts/check/rules.mjs 의 ai-prompt-marker). 화면 코드(src)에서 이 파일이나 ai-write 폴더를 import 하지 않는다.
 * 이 파일은 src/lib 의 복사본이 아니다(서버 전용 원본).
 */
export const PROMPT_MARKER = 'WEIZ-AI-WRITE-PROMPT-7Q2K';
