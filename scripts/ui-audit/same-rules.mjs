/**
 * 화면끼리 같은 요소 검사의 단언(순수 함수 — 브라우저 없이 자가 시험: scripts/ui-audit/same-rules.test.mjs).
 * 값은 same.e2e.mjs 가 가짜 글 빌드에서 360 · 1440 으로 뽑는다(extract.mjs, 1단계 점검 ui-audit 과 같은 뽑기).
 *
 * 같아야 하는 것(다르면 실패 — 1단계 대조표 a · b · d · e · f · g · h):
 *   heads   구역 제목(h2)의 크기 · 굵기 · 자간 · 행간, 하위 페이지 제목(h1), 작은 윗글(.kicker)의 크기 · 굵기 · 색
 *   more    더 보기 단추: 글자는 허용 목록만, 카드 줄 구역은 머리 아래 가운데 "전체 보기 →" 하나 · 모양 같음
 *   cards   글 카드(PostCard): 둥글기 · 테두리 · 그림자 · 그림 비율 · 안쪽 여백 · 제목 크기, 같은 줄 카드 높이
 *   chips   글 목록 · 실적 범위 칩: 높이 · 둥글기 · 글자 · 고른 표시, 360 에서 마지막 칩을 고르면 화면 안
 *   motion  카드가 여럿인 목록은 차례로 올라옴(stagger-list)
 *   single  360 에서 카드 줄에 1장이면 폭을 채움
 *   empty   글 목록 0건 글자
 * 의도된 차이는 INTENDED 에 이유와 함께 적는다(여기 없는 차이는 실패).
 */

/** 의도된 차이 — 키: 화면 경로 + 구역 id(같은 규칙에서 빼는 것), 값: 이유 */
export const INTENDED = {
  heads: {
    '/#brand': '첫 화면 큰 제목(h1, display 크기 — docs/03 글자 크기 display)',
    '/songdo/#about': '센터 첫 화면 큰 제목(h1, display 크기)',
    '/events/#events': '설명회 목록 안 작은 제목 "다가오는 설명회"(h3 크기 — 페이지 제목 h1 아래 목록 머리)',
    '/results/#results': '실적 줄 머리(res-band, 칸 안 이름 — 구역 제목 아님)',
  },
  more: {
    '실적 전체 보기 →': '숫자판 다음 주 행동이라 골드 알약 · 구역 끝(docs/04 2절 · docs/05 2절, 통합 · 센터 서로 같음)',
    '학년별 과정표 보기 →': '다른 페이지(통합 메인 과정표)로 가는 링크, 센터 과정 칸 머리 아래(분할 배치)',
    '전체 공지사항 보기': '통합 공지 띠 오른쪽 "전체"(보이는 글자, 뒤는 화면 읽기용) — 맨 위 한 줄 띠 꼴(docs/04)',
  },
  chips: {
    'center-header': '센터 머리글의 구역 이동 줄(고정 머리글 안 글자 링크 — 칩이 아닌 탐색, docs/05)',
    'subject-tabs': '센터 학습 로드맵 과목 탭 — 남색 구역 위 세그먼트 탭(글 목록 칩과 다른 요소, docs/03 세그먼트 탭). 고른 색(골드 ↔ 흰 바탕)은 총괄 결정 대기',
  },
  noStagger: {
    'ul.hero__cards': '첫 화면 사진 카드 — 첫 화면 순서 움직임(hero-media)이 맡음(docs/10)',
    'ul.events__list': '통합 설명회 일정 — 목록 상자를 스크립트가 통째로 다시 그려 묶음 fade-up(docs/10)',
    'ul.cprog__extras': '센터 과정 칸 안 덧붙인 과정 두 줄 — 칸(cprog__grid)이 이미 차례로 올라옴',
    'ol.reserve__steps': '예약 구역 안 순서 단계(1 · 2 · 3 — 따라 내려오는 단계 표시, 카드 목록 아님, 공용 ReserveSection)',
    'ul.plist__list': '하위 페이지 목록 — 하위 페이지는 움직임 없음(같은 하위 페이지끼리 같음)',
  },
};

/** 카드 줄 구역(머리 아래 가운데 "전체 보기 →" 하나, 카드 차례로 올라옴) */
export const CARD_ROWS = ['/#admission', '/#events', '/songdo/#stories', '/songdo/#notice'];
const MORE_TEXT = '전체 보기 →';

const sig = (o, keys) => JSON.stringify(keys.map((k) => o?.[k] ?? null));

/** 값 → 무리(서명이 같은 것끼리). 무리가 둘 이상이면 무리마다 예시 자리 셋을 적어 실패 글로 */
function oneLook(items, keys, label, fails) {
  const groups = new Map();
  for (const { where, value } of items) {
    const k = sig(value, keys);
    groups.set(k, [...(groups.get(k) ?? []), where]);
  }
  if (groups.size > 1) {
    const lines = [...groups].sort((a, b) => b[1].length - a[1].length).map(([k, ws]) => `    ${keys.map((x, i) => `${x}=${JSON.parse(k)[i]}`).join(' ')} ← ${ws.slice(0, 4).join(', ')}${ws.length > 4 ? ` 외 ${ws.length - 4}` : ''}`);
    fails.push(`${label}: 화면마다 다름(${groups.size}가지)\n${lines.join('\n')}`);
  }
}

/**
 * @param {{ pages: Record<string, { path: string, width: number, sections: any[], chips: any[] }>, chipSelect: Record<string, { selected: string|null, inView: boolean }[]>, single: Record<string, { card: number, list: number }>, empty: Record<string, string|null> }} v
 * @returns {{ fails: string[], checks: number }}
 */
export function checkSame(v) {
  const fails = [];
  let checks = 0;
  const pages = Object.values(v.pages);
  for (const width of [...new Set(pages.map((p) => p.width))]) {
    const at = pages.filter((p) => p.width === width);
    const heads = [];
    const pageHeads = [];
    const kickers = [];
    const cards = [];
    const rows = [];
    for (const p of at) {
      for (const s of p.sections.filter((x) => x.shown)) {
        const key = `${p.path}#${s.id}`;
        if (s.head && !INTENDED.heads[key]) {
          const item = { where: `${key}@${width}`, value: s.head };
          if (s.head.tag === 'h2') heads.push(item);
          else pageHeads.push(item);
          if (s.head.kicker) kickers.push({ where: item.where, value: s.head.kicker });
        }
        // 더 보기
        for (const m of s.more ?? []) {
          checks += 1;
          if (m.text !== MORE_TEXT && !INTENDED.more[m.text]) fails.push(`더 보기 글자: ${key}@${width} "${m.text}" — "${MORE_TEXT}" 로 쓰거나 INTENDED.more 에 이유를 적으세요`);
        }
        if (CARD_ROWS.includes(key)) {
          checks += 1;
          const mine = (s.more ?? []).filter((m) => m.text === MORE_TEXT);
          if (mine.length !== 1) fails.push(`카드 줄 더 보기: ${key}@${width} "${MORE_TEXT}" ${mine.length}개(1개여야 함)`);
          else {
            if (mine[0].where !== 'head-below' || mine[0].align !== 'center') fails.push(`카드 줄 더 보기 자리: ${key}@${width} ${mine[0].where}/${mine[0].align}(머리 아래 가운데여야 함)`);
            rows.push({ where: `${key}@${width}`, value: mine[0] });
          }
        }
        for (const g of s.cards ?? []) {
          if (g.cardCls === 'pcard__link') {
            cards.push({ where: `${key}@${width}`, value: { ...g, media: Math.round(g.media * 10) / 10 } });
            checks += 1;
            if (g.rowUneven) fails.push(`카드 높이: ${key}@${width} 같은 줄 카드 높이가 다름 ${JSON.stringify(g.rowHeights)}`);
          }
          if (g.count >= 2 && !g.stagger && !INTENDED.noStagger[g.name]) {
            checks += 1;
            fails.push(`움직임: ${key}@${width} ${g.name} 카드 ${g.count}장에 차례로 올라오는 움직임이 없음 — data-motion="stagger-list" 를 붙이거나 INTENDED.noStagger 에 이유를 적으세요`);
          }
        }
      }
    }
    checks += 5;
    oneLook(heads, ['fs', 'fw', 'ls', 'lh'], `구역 제목(h2) ${width}`, fails);
    oneLook(pageHeads, ['fs', 'fw', 'ls', 'lh'], `하위 페이지 제목(h1) ${width}`, fails);
    oneLook(kickers, ['fs', 'fw', 'color'], `작은 윗글(kicker) ${width}`, fails);
    oneLook(rows, ['h', 'radius', 'fs', 'fw', 'border', 'bg', 'arrow'], `카드 줄 "전체 보기 →" 모양 ${width}`, fails);
    oneLook(cards, ['radius', 'border', 'shadow', 'media', 'pad', 'titleFs'], `글 카드 ${width}`, fails);
    const chips = at.flatMap((p) => p.chips.filter((c) => !Object.keys(INTENDED.chips).some((k) => c.name.includes(k))).map((c) => ({ where: `${p.path} ${c.name}@${width}`, value: c })));
    checks += 2;
    oneLook(chips.map((c) => ({ where: c.where, value: c.value.on })), ['h', 'radius', 'fs', 'fw', 'bg', 'color'], `고른 칩 ${width}`, fails);
    oneLook(chips.map((c) => ({ where: c.where, value: c.value.off })), ['h', 'radius', 'fs', 'fw', 'bg', 'color'], `칩 ${width}`, fails);
  }
  for (const [where, list] of Object.entries(v.chipSelect ?? {})) {
    for (const r of list) {
      checks += 1;
      if (!r.selected || !r.inView) fails.push(`칩 고른 표시: ${where} 360 에서 마지막 칩 "${r.selected}" 를 고른 뒤 화면 밖(줄을 옮겨 보이게 — src/lib/chip-row.ts)`);
    }
  }
  for (const [where, s] of Object.entries(v.single ?? {})) {
    checks += 1;
    if (Math.abs(s.card - s.list) > 2) fails.push(`카드 1장: ${where} 360 카드 폭 ${s.card} ≠ 줄 폭 ${s.list}(1장이면 폭을 채움 — posts/card-row.css)`);
  }
  for (const [where, text] of Object.entries(v.empty ?? {})) {
    checks += 1;
    if (text !== '준비 중입니다') fails.push(`빈 상태: ${where} 글 0건 글자 "${text}"(목록은 "준비 중입니다" — docs/05)`);
  }
  return { fails, checks };
}
