/**
 * 저장하지 않은 칸이 있을 때 창을 닫거나 다른 메뉴로 가면 브라우저가 한 번 묻게 한다(하루 따라가기 1225 두 번째).
 * 돌려받은 함수로 푼다(화면을 다시 그리거나 창을 닫을 때).
 */
export function guardLeave(dirty: () => boolean): () => void {
  const onLeave = (e: BeforeUnloadEvent): void => {
    if (!dirty()) return;
    e.preventDefault();
    e.returnValue = '';
  };
  window.addEventListener('beforeunload', onLeave);
  return () => window.removeEventListener('beforeunload', onLeave);
}
