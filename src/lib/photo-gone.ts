/**
 * 올린 사진의 원본이 보관함에서 지워졌는지 묻는다(posts/img-hide.ts — 빌드 때 만든 작은 판은 원본을 지워도 다음 빌드까지 열린다).
 * 1. HEAD(몸통 없음)로 묻는다. 없는 파일에 저장소는 400 이나 404 로 답한다. 서버 오류(5xx)는 지워진 것으로 보지 않는다.
 * 2. 답을 읽지 못하면(다른 출처에 읽기를 허락하지 않음 · 회선 끊김) 읽기 없이(no-cors) 다시 물어 서버에 닿는지만 본다. 닿지 않으면 회선 탓이라 그대로 둔다.
 * 3. 닿는데 답만 못 읽는 저장소면 그림으로 받아 본다 — 그림은 읽기 허락 없이도 열리는지 알 수 있다. 원본 대신 shown(화면이 쓰는 주소, 묶음은 .w800. 판)을 받아 양을 줄인다.
 */
const GONE = [400, 404, 410];

export async function photoGone(original: string, shown: string): Promise<boolean> {
  const ask = (mode: RequestMode) => fetch(original, { method: 'HEAD', cache: 'no-store', priority: 'low', mode });
  try {
    return GONE.includes((await ask('cors')).status);
  } catch {
    // 아래에서 까닭을 가른다
  }
  try {
    await ask('no-cors');
  } catch {
    return false;
  }
  return new Promise((done) => {
    const probe = new Image();
    probe.fetchPriority = 'low';
    probe.onload = () => done(false);
    probe.onerror = () => done(true);
    probe.src = shown;
  });
}
