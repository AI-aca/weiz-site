/**
 * W-HUB 내신분석(유형 A) 글의 말끝을 합니다체로 바꾼다(원장님 결정 2026-12-29). 순수 모듈 — AI 를 부르지 않는다.
 *
 * W-HUB 가 합니다체로 보내는 것이 원칙이고 여기는 안전망이다. 덜 고치더라도 틀리게 고치지 않는다(총괄 결정 — PR 445 재채점):
 * 때와 뜻이 하나로 정해지는 두 꼴만 바꾸고, 그 밖의 문장은 한 글자도 바꾸지 않는다. 남은 문장은 확인 화면에 "말투 확인 필요"로 보인다
 * (src/lib/admin/review-warnings.ts).
 *   음 → 습니다  앞 글자가 ㅆ 받침(많았음 · 있음 · 했음)이거나 STATE 의 글자(없음 · 많음 · 높음)일 때. "받음 · 적음 · 않음"은 때나 뜻이 갈려 두고, "마음 · 얼음 · 웃음"은 이름씨다
 *   임 → 입니다  앞 말이 NOUN 으로 끝나거나 숫자 · % 일 때(시험지임 · 4문항임 · 40%임). "책임 · 프라임 · 담임 · 움직임"은 말끝이 아니다
 * 바꾸는 자리는 문장 맨 끝(뒤가 줄 끝이거나 마침표)뿐이다. 물음표 · 느낌표 · 괄호 덧말로 끝난 문장은 두고, 두 글자 밖(띄어쓰기 · 부호)은 건드리지 않는다.
 * 이 목록은 docs/20 3-1-2 에 그대로 적는다(시험이 견준다).
 */
import { isSentenceLike } from '../_shared/formal-tone.ts';
import type { AnalysisRequest } from './request.ts';

/** "음" 앞에 오면 상태를 말하는 그림씨 · "없다"인 글자 */
export const STATE = ['없', '많', '높', '낮', '같', '좋', '넓', '좁', '깊', '짧'] as const;

/** "임" 앞에 오면 "~이다"가 되는 말(시험 분석에서 쓰는 이름씨) */
export const NOUN = [
  '시험', '시험지', '문제', '문항', '유형', '단원', '개념', '내용', '부분', '과정', '계산', '난이도', '수준', '정도', '비중', '비율', '배점', '점수', '평균',
  '객관식', '주관식', '서술형', '서답형', '구성', '경향', '범위', '형태', '방식', '특징', '핵심', '이유', '때문', '편', '것',
] as const;

/** 문장 끝: 줄 끝, 또는 마침표 뒤가 줄 끝 · 빈칸 · 한글(문장 나누기는 _shared/formal-tone.ts 와 같다) */
const END = '(?=[^\\S\\n]*$|\\.(?:\\s|$|[가-힣]))';
const EUM = new RegExp(`(?<=([가-힣]))음${END}`, 'gmu');
const IM = new RegExp(`(?<=(?:${NOUN.join('|')}|\\d(?:문항|문제|점|번|개|명|배)?|%))임${END}`, 'gmu');

/** ㅆ 받침 글자인가(았 · 었 · 했 · 있 · 겠) */
const ssangSiot = (c: string) => (c.charCodeAt(0) - 0xac00) % 28 === 20;

/** 글의 말끝을 바꾼다(위 두 꼴만) */
export function formalize(text: string): string {
  return text.replace(EUM, (m, prev: string) => (ssangSiot(prev) || (STATE as readonly string[]).includes(prev) ? '습니다' : m)).replace(IM, '입니다');
}

/** 사람이 쓴 칸의 말끝을 바꾼 요청(받은 요청은 바꾸지 않는다). 제목 · 요약 · 표의 값은 보지 않고, 난이도는 문장일 때만 본다 */
export function polishAnalysis(req: AnalysisRequest): AnalysisRequest {
  const a = req.analysis;
  return {
    ...req,
    analysis: {
      ...a,
      overview: formalize(a.overview),
      difficulty: a.difficulty && isSentenceLike(a.difficulty) ? formalize(a.difficulty) : a.difficulty,
      trend: a.trend && formalize(a.trend),
      study_tips: a.study_tips.map(formalize),
      questions: a.questions.map((q) => ({ ...q, note: q.note && formalize(q.note) })),
    },
  };
}
