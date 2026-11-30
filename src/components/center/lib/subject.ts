/**
 * 같은 페이지의 과목 탭(로드맵)이 한 상태를 쓰게 하는 작은 저장소(docs/05 3절).
 * 탭 마크업은 SubjectTabs.astro, 상태를 받는 쪽은 onSubject() 로 구독한다.
 */
import type { Subject } from './format';

const EVENT = 'center:subject';
let current: Subject | null = null;

export function getSubject(fallback: Subject): Subject {
  return current ?? fallback;
}

export function setSubject(subject: Subject): void {
  if (current === subject) return;
  current = subject;
  for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-subject-tab]')) {
    const on = tab.dataset.subjectTab === subject;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  document.dispatchEvent(new CustomEvent<Subject>(EVENT, { detail: subject }));
}

export function onSubject(listener: (subject: Subject) => void): void {
  document.addEventListener(EVENT, (e) => listener((e as CustomEvent<Subject>).detail));
}
