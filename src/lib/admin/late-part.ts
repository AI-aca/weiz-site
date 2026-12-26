/**
 * 쓸 때 받는 화면 조각(2026-12-27 — 관리자 첫 스크립트 나누기). import() 를 누르는 자리마다 흩어 두지 않고 한 모양으로 다룬다.
 *   - 받는 동안 다시 눌러도 한 번만 받는다. 못 받으면 null 을 주고 다음에 다시 받는다(누른 단추가 말없이 끝나지 않게 부르는 쪽이 문구를 보인다).
 *   - warm(): 곧 쓸 것 같을 때 미리 받기 시작한다. 실패해도 조용하다 — 정말 쓸 때 다시 받고 그때 알린다.
 */
export const PART_WAIT_TEXT = {
  failed: '화면의 나머지를 받지 못했습니다. 인터넷 연결을 확인하고 다시 누르세요. 계속 안 되면 쓰던 글을 임시저장한 뒤 새로 고치세요.',
  write: '글 만들기 화면을 여는 중입니다…',
  /** 자료로 만들기: 넣은 자료는 화면에만 있어 새로 고치면 사라진다 */
  writeFailed: '글 만들기 화면을 받지 못했습니다. 넣은 자료는 그대로입니다. 인터넷 연결을 확인하고 다시 누르세요.',
} as const;

export interface LatePart<T> {
  /** 받은 것(못 받았으면 null) */
  get(): Promise<T | null>;
  /** 이미 받았으면 그것 */
  now(): T | null;
  warm(): void;
}

export function latePart<T>(load: () => Promise<T>): LatePart<T> {
  let value: T | null = null;
  let pending: Promise<T | null> | null = null;
  const get = (): Promise<T | null> => {
    if (value) return Promise.resolve(value);
    pending ??= load()
      .then(
        (v) => (value = v),
        () => null,
      )
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  return { get, now: () => value, warm: () => void get() };
}
