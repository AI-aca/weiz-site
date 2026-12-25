/**
 * 방문 기록 한 칸이 어느 문서의 것인지(상황 따라가기 2026-12-24).
 * 창을 연 채 새로 고치면 그 칸은 온전한 화면(글 · 일정 · 예약)이 된다. 그 앞 칸은 다른 문서인데 브라우저는 같은 문서로 보고 popstate 만 보내,
 * 전에는 뒤로 가도 주소만 바뀌고 화면은 그대로였다. 창을 여는 화면(PostModal.astro)과 새로 고치면 뜨는 /reserve/ 가 함께 쓴다.
 * 기록 칸: pmodal 창 주소 · pdoc 창을 연 문서의 주소(modal.ts) · pfull 새로 고쳐 온전한 화면이 된 칸.
 */
import { modalPath } from './modal-path';

type Entry = { pmodal?: unknown; pdoc?: unknown; pfull?: unknown } | null;
const entry = () => history.state as Entry;
const here = () => location.pathname + location.search;

/** 기록에 든 창 주소를 다시 검사한다(다른 스크립트가 history.state 를 바꿔도 창으로 열 수 있는 주소만, 채점 #110 경미 1). */
export const savedPath = (): string | null => {
  const at = entry()?.pmodal;
  if (typeof at !== 'string') return null;
  try {
    return modalPath(new URL(at, location.origin));
  } catch {
    return null;
  }
};

/** 지금 떠 있는 문서의 주소 */
const home = here();
const full = Boolean(savedPath() || entry()?.pfull);
// 창을 연 채 새로 고친 글은 맨 위부터: 이 칸에 적힌 자리는 뒤에 있던 목록의 것이라, 그대로 되살리면 글 중간에서 열려 제목 · 돌아가기 줄이 가렸다.
// 되살리기가 끝난 뒤에는 돌려놓아, 다음 새로 고침 · 뒤로 가기는 이 글에서 보던 자리로 온다
if (savedPath() && !location.hash) {
  history.scrollRestoration = 'manual';
  scrollTo({ top: 0, behavior: 'instant' });
  const again = () => setTimeout(() => (history.scrollRestoration = 'auto'), 300);
  if (document.readyState === 'complete') again();
  else addEventListener('load', again, { once: true });
}
if (full) history.replaceState({ ...entry(), pmodal: undefined, pdoc: undefined, pfull: true }, '');

/** 지금 기록 칸이 다른 문서의 것이면 true — 부른 쪽이 새로 받는다. 목록은 찾기로 ?q= 만 바뀌므로 보통 문서는 쿼리를 뺀 주소로 견준다 */
export const otherDoc = (): boolean => {
  const s = entry();
  const doc = !savedPath() ? here() : typeof s?.pdoc === 'string' ? s.pdoc : home;
  return full || s?.pfull ? doc !== home : doc.split('?')[0] !== home.split('?')[0];
};
