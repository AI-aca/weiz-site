/**
 * 자료로 만들기 → 센터 이야기 글쓰기(센터 이모저모) 넘기기(PR D, 총괄 승인 msg_a4eb8495af67).
 *
 *   넘기는 것: ③ 이 만든 제목 · 본문 글자만(요약 칸은 넘기지 않고 첫 요점은 본문 첫 줄로). 분류는 '센터 이모저모'.
 *     사진 · 파일 · 자료 원문 · 가린 원문 · 사실 조각은 넘기지 않는다. 이름 물음에 답하지 않았거나 "이름입니다"로 답한 문장은
 *     화면(make-from-check.ts placeNames)이 이미 글에서 빼 두므로 넘어가지 않는다.
 *   두는 곳: 이 탭의 sessionStorage 한 칸(관리자 id 별 열쇠). 서버 · 주소(URL) · localStorage 에는 두지 않는다.
 *   지우는 때: 글쓰기 화면(/admin/stories/#new)이 열리면서 한 번 읽고 바로(takeHandoff), 10분이 지난 값은 읽지 않고,
 *     로그아웃할 때 모든 관리자 몫(forgetHandoffs — 관리자 id 열쇠와 두 겹), 탭을 닫으면 브라우저가.
 *     글 칸에 들어간 뒤로는 글쓰기 자동 보관 규칙(editor/draft.ts)을 따른다.
 */
import { composeText, type MfExtracted } from './make-from-read.ts';

export * from './handoff-store.ts';

/** 넘길 글자: 제목 · 본문(첫 요점은 요약 칸 대신 본문 첫 줄). 일정 표는 넣지 않는다(composeText dates:false) */
export function handoffText(x: MfExtracted, passed: boolean): { title: string; body: string } {
  const t = composeText(x, passed, { dates: false });
  const head = t.summary ? `- ${t.summary}` : '';
  const body = !head ? t.body : t.body.startsWith('- ') ? `${head}\n${t.body}` : [head, t.body].filter(Boolean).join('\n\n');
  return { title: t.title, body };
}
