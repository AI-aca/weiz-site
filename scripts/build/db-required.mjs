/**
 * DB 조회가 실패한 빌드는 정식 주소로 내보내지 않는다(공개 날 예행연습 2026-12-25) — astro.config.mjs 의 integrations 에 등록한다.
 *
 * 왜: 빌드 때 DB 를 읽지 못하면 센터는 src/data/centers.fallback.json 의 옛 값으로, 글 · 일정 · 합격 실적은 "없음"으로 그리고 빌드가 성공한다(개발 때 편하게).
 * 정식 주소 배포에서 그러면 공개한 글이 모두 사라진 사이트가 검사까지 통과해 나간다. 자동 반영(AUTO_DEPLOY)은 사람이 보지 않아 더 위험하다.
 * 무엇을: 빌드 동안 /rest/v1/ 요청의 끝을 적어 두고, 끝까지 실패로 남은 것이 있으면 정식 주소 빌드를 실패시킨다(앞의 배포가 그대로 남는다).
 * 테스트 주소(*.pages.dev) · 주소 없는 빌드는 알림만. 실패로 보는 것: 응답 없음(받다 끊긴 것 포함) · 400 이상 · 센터 0곳.
 * 조회 하나라도 실패하면 실패로 남는다 — 같은 표의 다른 조회가 되었다고 지우지 않는다(글 목록 400 뒤에 글 제목 조회가 되면 글 0건인 채 나갔다, PR 384 채점).
 * 빼는 것은 "그 조회를 다시 물어 받은 것" 둘과, 표가 없으면 저장소의 값으로 만들기로 정한 교습비 하나뿐이다:
 *   ① 통신 도구(postgrest-js)가 스스로 다시 물은 것 — 주소가 같고 머리글 X-Retry-Count 가 바로 다음 번호
 *   ② 없는 칸(400)이라 칸만 줄여 다시 읽은 일정(events) — 나머지 조건이 모두 같을 때(대상 칸, src/lib/post-event.ts isMissingEventTargetColumn)
 *   ③ 교습비 표(center_tuition)가 아직 없다는 답(묶음 TU 넣기 전, src/lib/tuition.ts isTuitionMissing)
 */
import { isTestSite } from '../../src/components/seo/test-site.mjs';

/** 조회 주소를 고른 칸과 나머지 조건으로 나눈다 */
function parts(url) {
  const q = new URL(url).searchParams;
  const cols = (q.get('select') ?? '').split(',').map((c) => c.trim());
  q.delete('select');
  q.sort();
  return { cols, rest: q.toString() };
}
/** 실패한 일정 조회 f 를 칸만 줄여 다시 읽은 것이 url 인가 */
function fewerColumns(f, url) {
  const [a, b] = [parts(f.url), parts(url)];
  return a.rest === b.rest && b.cols.length < a.cols.length && b.cols.every((c) => a.cols.includes(c));
}

/** 교습비 표가 아직 없다는 답인가 */
const noTuitionTable = async (path, res) => path === 'center_tuition' && res.status === 404 && ['PGRST205', '42P01'].includes((await res.clone().json().catch(() => null))?.code);

/** @returns {import('astro').AstroIntegration} */
export default function dbRequired() {
  /** @type {{ url: string, path: string, why: string, nth: number }[]} 끝까지 남은 실패. nth = 몇 번째로 다시 물은 것인지(처음 0) */
  let failed = [];
  let original = null;
  let site;
  return {
    name: 'weiz-db-required',
    hooks: {
      'astro:config:done': ({ config }) => void (site = config.site),
      'astro:build:start': () => {
        failed = [];
        const base = globalThis.fetch;
        original = base;
        globalThis.fetch = async (input, init) => {
          const url = String(input instanceof Request ? input.url : input);
          const at = url.indexOf('/rest/v1/');
          if (at < 0) return base(input, init);
          const path = url.slice(at + '/rest/v1/'.length).split('?')[0];
          const nth = Number(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('X-Retry-Count') ?? 0);
          const again = nth ? failed.findIndex((f) => f.url === url && f.nth === nth - 1) : -1;
          if (again >= 0) failed.splice(again, 1);
          try {
            const res = await base(input, init);
            const text = res.ok ? await res.clone().text() : '';
            if (await noTuitionTable(path, res)) return res;
            if (!res.ok) failed.push({ url, path, nth, why: String(res.status) });
            else if (path === 'centers' && text.trim() === '[]') failed.push({ url, path, nth, why: '0줄' });
            else if (path === 'events') failed = failed.filter((f) => !(f.path === 'events' && f.why === '400' && fewerColumns(f, url)));
            return res;
          } catch (err) {
            failed.push({ url, path, nth, why: '응답 없음' });
            throw err;
          }
        };
      },
      'astro:build:done': ({ logger }) => {
        if (original) globalThis.fetch = original;
        original = null;
        if (!failed.length) return;
        const what = [...new Set(failed.map((f) => `${f.path}(${f.why})`))].join(' · ');
        if (!site || isTestSite(site)) return logger.warn(`DB 조회 실패가 남은 빌드입니다: ${what} — 정식 주소에서는 배포를 막습니다`);
        throw new Error(`DB 를 읽지 못한 채 만든 사이트라 내보내지 않습니다: ${what}. 지금 공개된 사이트는 그대로입니다. Supabase 상태와 저장소 변수(PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY)를 확인하고 다시 배포하세요(docs/17).`);
      },
    },
  };
}
