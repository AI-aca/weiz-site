/**
 * DB 조회가 실패한 빌드는 정식 주소로 내보내지 않는다(공개 날 예행연습 2026-12-25) — astro.config.mjs 의 integrations 에 등록한다.
 *
 * 왜: 빌드 때 DB 를 읽지 못하면 센터는 src/data/centers.fallback.json 의 옛 값으로, 글 · 일정 · 합격 실적은 "없음"으로 그리고 빌드가 성공한다(개발 때 편하게).
 * 정식 주소 배포에서 그러면 공개한 글이 모두 사라진 사이트가 검사까지 통과해 나간다. 자동 반영(AUTO_DEPLOY)은 사람이 보지 않아 더 위험하다.
 * 무엇을: 빌드 동안 /rest/v1/ 요청의 끝을 적어 두고, 끝까지 실패로 남은 것이 있으면 정식 주소 빌드를 실패시킨다(앞의 배포가 그대로 남는다).
 * 테스트 주소(*.pages.dev) · 주소 없는 빌드는 알림만. 실패로 보는 것: 응답 없음 · 400 이상 · 센터 0곳. 다시 물어 받은 것은 뺀다 —
 * 같은 주소, 또는 없는 칸(400 · 404)이라 칸을 줄여 같은 표를 다시 읽은 것(events 의 대상 칸 — src/lib/post-event.ts).
 */
import { isTestSite } from '../../src/components/seo/test-site.mjs';

/** @returns {import('astro').AstroIntegration} */
export default function dbRequired() {
  /** @type {Map<string, { path: string, why: string, column: boolean }>} */
  const failed = new Map();
  let original = null;
  let site;
  return {
    name: 'weiz-db-required',
    hooks: {
      'astro:config:done': ({ config }) => void (site = config.site),
      'astro:build:start': () => {
        failed.clear();
        const base = globalThis.fetch;
        original = base;
        globalThis.fetch = async (input, init) => {
          const url = String(input instanceof Request ? input.url : input);
          const at = url.indexOf('/rest/v1/');
          if (at < 0) return base(input, init);
          const path = url.slice(at + '/rest/v1/'.length).split('?')[0];
          try {
            const res = await base(input, init);
            const none = path === 'centers' && res.ok && (await res.clone().text()).trim() === '[]';
            if (res.ok && !none) {
              failed.delete(url);
              for (const [k, f] of failed) if (f.path === path && f.column) failed.delete(k);
            } else failed.set(url, { path, why: none ? '0줄' : String(res.status), column: res.status === 400 || res.status === 404 });
            return res;
          } catch (err) {
            failed.set(url, { path, why: '응답 없음', column: false });
            throw err;
          }
        };
      },
      'astro:build:done': ({ logger }) => {
        if (original) globalThis.fetch = original;
        original = null;
        if (!failed.size) return;
        const what = [...new Set([...failed.values()].map((f) => `${f.path}(${f.why})`))].join(' · ');
        if (!site || isTestSite(site)) return logger.warn(`DB 조회 실패가 남은 빌드입니다: ${what} — 정식 주소에서는 배포를 막습니다`);
        throw new Error(`DB 를 읽지 못한 채 만든 사이트라 내보내지 않습니다: ${what}. 지금 공개된 사이트는 그대로입니다. Supabase 상태와 저장소 변수(PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY)를 확인하고 다시 배포하세요(docs/17).`);
      },
    },
  };
}
