/**
 * 화면에서 같은 요소의 값을 뽑는다(computed style · 치수 · DOM 글자). 점검(audit.mjs)과 저장소 검사(same.e2e.mjs)가 같이 쓴다.
 * 모든 함수는 page.evaluate 안에서 돈다 — 바깥 변수를 쓰지 않는다.
 */

/** 구역 머리 · 더 보기 단추 · 카드 묶음 · 움직임 표시를 구역마다 뽑는다. */
export function sectionsInPage() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const vis = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const shape = (el) => {
    const s = getComputedStyle(el);
    return {
      h: Math.round(el.getBoundingClientRect().height),
      radius: px(s.borderTopLeftRadius),
      border: s.borderTopStyle === 'none' || px(s.borderTopWidth) === 0 ? 'none' : `${px(s.borderTopWidth)}px ${s.borderTopColor}`,
      bg: s.backgroundColor,
      color: s.color,
      fs: px(s.fontSize),
      fw: s.fontWeight,
      underline: s.textDecorationLine.includes('underline'),
    };
  };
  const MORE = /(보기|전체)\s*(→)?$/;
  const out = [];
  const roots = [...document.querySelectorAll('main section, main .page-head, main .plist')].filter((s) => !s.parentElement.closest('main section'));
  for (const s of roots) {
    const shown = vis(s);
    const title = [...s.querySelectorAll('h1, h2')].find((h) => vis(h) && !h.classList.contains('sr-only') && !h.closest('dialog, [data-tpl], template'));
    const id = s.id || (s.classList.contains('page-head') ? 'page-head' : s.classList.contains('plist') ? 'plist' : s.className.split(' ')[0]);
    const entry = { id, cls: s.className, shown, motion: [...new Set([...s.querySelectorAll('[data-motion]')].map((e) => e.dataset.motion))] };
    if (!shown) {
      out.push(entry);
      continue;
    }
    const ss = getComputedStyle(s);
    entry.box = box(s);
    entry.bg = ss.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'transparent' : ss.backgroundColor;
    entry.padTop = px(ss.paddingTop);
    entry.padBottom = px(ss.paddingBottom);
    if (title) {
      const ts = getComputedStyle(title);
      const head = title.parentElement;
      const kicker = head.querySelector(':scope > .kicker, :scope > .eyebrow, :scope > p:first-child:not(:only-child)');
      const kick = kicker && kicker !== title && kicker.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING ? kicker : null;
      const tr = title.getBoundingClientRect();
      const cont = (title.closest('.container') ?? s).getBoundingClientRect();
      const cs = getComputedStyle(title.closest('.container') ?? s);
      const innerL = cont.left + px(cs.paddingLeft);
      const innerR = cont.right - px(cs.paddingRight);
      // 글자 실제 폭(줄 상자)으로 정렬을 본다
      const range = document.createRange();
      range.selectNodeContents(title);
      const lr = range.getBoundingClientRect();
      const mid = (lr.left + lr.right) / 2;
      const align = Math.abs(mid - (innerL + innerR) / 2) < 6 ? 'center' : lr.left - innerL < 6 ? 'left' : `other(${Math.round(lr.left - innerL)})`;
      // 머리 다음 내용: 머리 상자(제목의 부모가 구역 · 컨테이너가 아니면 부모, 아니면 제목) 다음 형제 중 보이는 첫 요소
      const headBox = head === s || head.classList.contains('container') ? title : head;
      let next = headBox.nextElementSibling;
      while (next && (!vis(next) || next.tagName === 'TEMPLATE')) next = next.nextElementSibling;
      if (!next && headBox.parentElement.classList.contains('container')) {
        next = headBox.parentElement.nextElementSibling;
        while (next && (!vis(next) || next.tagName === 'TEMPLATE')) next = next.nextElementSibling;
      }
      entry.head = {
        tag: title.tagName.toLowerCase(),
        text: text(title).slice(0, 30),
        fs: px(ts.fontSize),
        fw: ts.fontWeight,
        lh: Math.round((px(ts.lineHeight) / px(ts.fontSize)) * 100) / 100,
        ls: ts.letterSpacing,
        color: ts.color,
        align,
        kicker: kick ? { text: text(kick).slice(0, 24), fs: px(getComputedStyle(kick).fontSize), fw: getComputedStyle(kick).fontWeight, color: getComputedStyle(kick).color, gap: Math.round(tr.top - kick.getBoundingClientRect().bottom) } : null,
        gapBelow: next ? Math.round(next.getBoundingClientRect().top - headBox.getBoundingClientRect().bottom) : null,
        nextCls: next ? `${next.tagName.toLowerCase()}.${String(next.className).split(' ')[0]}` : null,
        titleTop: Math.round(tr.top - s.getBoundingClientRect().top),
      };
      entry.titleRect = box(title);
    }
    // 더 보기 단추: 글자가 "…보기 →" · "전체"로 끝나는 링크(카드 안 링크 · 동의 링크 제외)
    entry.more = [...s.querySelectorAll('a, button')]
      .filter((a) => vis(a) && MORE.test(text(a)) && !a.closest('li, article, form, dialog, .hero__cards, nav'))
      .map((a) => {
        const r = a.getBoundingClientRect();
        const t = title?.getBoundingClientRect();
        const sr = s.getBoundingClientRect();
        let where = 'section-end';
        if (t && r.top < t.bottom && r.left >= t.right - 2) where = 'head-beside';
        else if (t && r.top >= t.bottom - 2 && r.top - t.bottom < 120 && a.closest('header, [class*="head"]')) where = 'head-below';
        else if (sr.bottom - r.bottom < 200) where = 'section-end';
        else where = 'middle';
        // 단추가 둘 이상 나란히 놓인 묶음([data-more-row] — 센터 공지사항 머리)은 묶음의 가운데로 본다(원장님 지적 2026-12-22)
        const g = a.closest('[data-more-row]')?.getBoundingClientRect() ?? r;
        const hAlign = Math.abs((g.left + g.right) / 2 - (sr.left + sr.right) / 2) < 8 ? 'center' : 'left';
        return { text: text(a), cls: a.className, where, align: hAlign, arrow: /→/.test(a.textContent), ...shape(a), rect: box(a) };
      });
    // 카드 묶음: 목록(ul · ol · 격자)의 자식이 둥글기 · 테두리/바탕을 가진 칸
    const groups = [];
    for (const list of s.querySelectorAll('ul, ol, dl, [class*="grid"], [class*="stats"]')) {
      if (!vis(list) || list.closest('nav, form, dialog, template, [data-tpl]')) continue;
      const kids = [...list.children].filter(vis);
      if (!kids.length) continue;
      const cardOf = (k) => {
        for (const c of [k, ...k.querySelectorAll(':scope > a, :scope > article, :scope > div')]) {
          const cs2 = getComputedStyle(c);
          const hasFace = (cs2.borderTopStyle !== 'none' && px(cs2.borderTopWidth) > 0) || (cs2.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs2.backgroundColor !== entry.bg) || cs2.boxShadow !== 'none';
          if (px(cs2.borderTopLeftRadius) > 0 && hasFace) return c;
        }
        return null;
      };
      const cards = kids.map(cardOf).filter(Boolean);
      if (cards.length < Math.min(2, kids.length) || cards.length === 0) continue;
      if (groups.some((g) => g.el.contains(list))) continue;
      const c0 = cards[0];
      const cs0 = getComputedStyle(c0);
      const media = c0.querySelector('img, picture, [class*="media"]');
      const mediaEl = media?.closest('[class*="media"]') ?? media;
      const mr = mediaEl?.getBoundingClientRect();
      // 카드 글만 잰다 — 대표 사진 위 글자(.pcard__over, 사진 폭에 견준 크기)는 posts/tests/find.e2e.mjs 가 따로 잰다
      const inCard = (c, sel) => [...c.querySelectorAll(sel)].find((e) => !e.closest('.pcard__over')) ?? null;
      const titleEl = inCard(c0, '[class*="title"], h3, strong');
      const textEl = inCard(c0, '[class*="text"], [class*="body"]') ?? c0;
      const lineCount = (el) => {
        if (!el) return null;
        const lh = px(getComputedStyle(el).lineHeight) || px(getComputedStyle(el).fontSize) * 1.5;
        return Math.round(el.getBoundingClientRect().height / lh);
      };
      // 같은 줄(위 끝이 같은) 카드 높이
      const rows = new Map();
      for (const c of cards) {
        // 글 카드는 아래 신청 상태 칸까지 한 카드(li.pcard)
        const r = (c.classList.contains('pcard__link') ? c.parentElement : c).getBoundingClientRect();
        const key = Math.round(r.top / 4);
        rows.set(key, [...(rows.get(key) ?? []), Math.round(r.height)]);
      }
      // 줄(행) 배치 — 위치는 움직임(translate)에 흔들리지 않게 offsetTop 으로 줄을 나눈다
      const lineMap = new Map();
      // 목록의 바로 아래 칸(li)으로 잰다 — 카드 면(a)의 offsetTop 은 위치를 가진 li 안에서 재면 모두 0 이 된다
      const itemOf = (c) => {
        let el = c;
        while (el.parentElement && el.parentElement !== list) el = el.parentElement;
        return el;
      };
      for (const c of cards) {
        const el = itemOf(c);
        const key = Math.round(el.offsetTop / 8);
        lineMap.set(key, [...(lineMap.get(key) ?? []), el]);
      }
      const lines = [...lineMap.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      const ls0 = getComputedStyle(list);
      const lr0 = list.getBoundingClientRect();
      const innerL = lr0.left + px(ls0.paddingLeft);
      const innerW = list.clientWidth - px(ls0.paddingLeft) - px(ls0.paddingRight);
      const lastLine = lines[lines.length - 1];
      const lastL = Math.min(...lastLine.map((e) => e.getBoundingClientRect().left));
      const lastR = Math.max(...lastLine.map((e) => e.getBoundingClientRect().right));
      // 왼쪽부터 채우기(원장님 지시 2026-12-16): 첫 줄 첫 카드의 왼쪽 끝 − 줄 안쪽 왼쪽 끝, 마지막 줄 첫 카드 − 첫 줄 첫 카드(왼쪽 끝 · 폭)
      const firstL = Math.min(...lines[0].map((e) => e.getBoundingClientRect().left));
      const w0 = (line) => line.reduce((m, e) => (e.getBoundingClientRect().left < m.getBoundingClientRect().left ? e : m)).getBoundingClientRect().width;
      const lr = list.getBoundingClientRect();
      const first = cards[0].getBoundingClientRect();
      const last = cards[cards.length - 1].getBoundingClientRect();
      const ls = getComputedStyle(list);
      groups.push({
        el: list,
        name: `${list.tagName.toLowerCase()}.${String(list.className).split(' ')[0]}`,
        cardCls: String(c0.className).split(' ')[0],
        count: cards.length,
        radius: px(cs0.borderTopLeftRadius),
        border: cs0.borderTopStyle === 'none' || px(cs0.borderTopWidth) === 0 ? 'none' : `${px(cs0.borderTopWidth)}px ${cs0.borderTopColor}`,
        shadow: cs0.boxShadow,
        bg: cs0.backgroundColor,
        media: mr && mr.height > 0 ? Math.round((mr.width / mr.height) * 100) / 100 : null,
        mediaSrc: cards.map((c) => ([...c.querySelectorAll('img')].find((i) => !i.hidden && !i.closest('[hidden]'))?.getAttribute('src') ?? '').split('/').pop().replace(/-\d+\.(avif|webp|jpg|png)$/, '') || null),
        pad: textEl ? px(getComputedStyle(textEl).paddingLeft) : null,
        titleFs: titleEl ? px(getComputedStyle(titleEl).fontSize) : null,
        titleLines: cards.map((c) => lineCount(inCard(c, '[class*="title"], h3, strong'))),
        rowHeights: [...rows.values()],
        rowUneven: [...rows.values()].some((hs) => Math.max(...hs) - Math.min(...hs) > 2),
        widths: cards.map((c) => Math.round(c.getBoundingClientRect().width)),
        lineCounts: lines.map((l) => l.length),
        cardHeights: cards.map((c) => itemOf(c).offsetHeight),
        // 글 카드의 아래쪽 모양: 요약 있음 · 신청 상태 칸만 있음 · 제목으로 끝남. titleGap = 제목 상자 아래 끝에서 카드 아래 끝까지
        cardKinds: cards.map((c) => (inCard(c, '.pcard__summary') ? 'summary' : itemOf(c).querySelector('.pcard__ev:not([hidden])') ? 'event' : 'title')),
        titleGaps: cards.map((c) => {
          const t = inCard(c, '.pcard__title');
          return t ? Math.round(itemOf(c).getBoundingClientRect().bottom - t.getBoundingClientRect().bottom) : null;
        }),
        lineHeights: lines.map((l) => l.map((e) => e.offsetHeight)),
        cardRatio: Math.round((cards[0].getBoundingClientRect().width / innerW) * 100) / 100,
        lastLineOffset: Math.round((lastL + lastR) / 2 - (innerL + innerW / 2)),
        firstLineInset: Math.round(firstL - innerL),
        lastLineShift: Math.round(lastL - firstL),
        lastLineWidthDelta: Math.round(w0(lastLine) - w0(lines[0])),
        layout: ls.overflowX === 'auto' || ls.overflowX === 'scroll' ? (list.scrollWidth > list.clientWidth + 2 ? 'scroll' : 'scroll-fits') : 'wrap',
        leftGap: Math.round(first.left - Math.max(lr.left, 0)),
        rightGap: Math.round(Math.min(lr.right, window.innerWidth) - last.right),
        // 차례로 올라옴 = 목록(또는 감싼 상자)의 stagger-list. 칸마다 따로 단 fade-up 은 차례가 아니다(통합 학습 관리, 총괄 15)
        stagger: Boolean(list.closest('[data-motion="stagger-list"]')),
        rect: box(list),
      });
    }
    entry.cards = groups.map((g) => {
      const { el, ...rest } = g;
      void el;
      return rest;
    });
    out.push(entry);
  }
  return out;
}

/** 단추(주 · 보조 · 알약 · 칩)와 44px 미만 누를 수 있는 것 */
export function buttonsInPage() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const vis = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const out = [];
  for (const el of document.querySelectorAll('a, button, summary, [role="button"]')) {
    if (!vis(el) || el.closest('template, [data-tpl], dialog:not([open])')) continue;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    const pill = px(s.borderTopLeftRadius) >= r.height / 2 - 1 && r.height > 0;
    const filled = s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    const bordered = s.borderTopStyle !== 'none' && px(s.borderTopWidth) > 0;
    const kind = el.classList.contains('btn--primary') || (pill && filled && /242, 182, 50/.test(s.backgroundColor))
      ? 'primary'
      : el.classList.contains('more-link') || el.classList.contains('btn--secondary') || (pill && bordered)
        ? 'secondary'
        : pill && filled
          ? 'pill-filled'
          : 'text';
    out.push({
      text: t.slice(0, 30),
      cls: String(el.className).split(' ').slice(0, 2).join(' '),
      section: el.closest('section[id]')?.id ?? el.closest('header, footer, nav, main')?.tagName.toLowerCase() ?? '',
      kind,
      w: Math.round(r.width),
      h: Math.round(r.height),
      radius: px(s.borderTopLeftRadius),
      fs: px(s.fontSize),
      fw: s.fontWeight,
      bg: s.backgroundColor,
      border: bordered ? `${px(s.borderTopWidth)}px ${s.borderTopColor}` : 'none',
      small: r.height < 44 || r.width < 44,
    });
  }
  return out;
}

/** 칩 줄: 모양 · 고른 표시 */
export function chipRowsInPage() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const rows = [];
  const sel = '.plist__filter ul, .scope__list, .subject-tabs, [data-center-nav] ul, .center-nav ul, [class*="chips"]';
  for (const row of document.querySelectorAll(sel)) {
    if (!row.getClientRects().length) continue;
    const items = [...row.querySelectorAll('a, button')].filter((a) => a.getClientRects().length);
    if (items.length < 2) continue;
    const on = items.find((a) => a.matches('[aria-current="true"], [aria-current="page"], [aria-pressed="true"], [aria-selected="true"]'));
    const off = items.find((a) => a !== on);
    const look = (a) => {
      if (!a) return null;
      const s = getComputedStyle(a);
      return { h: Math.round(a.getBoundingClientRect().height), radius: px(s.borderTopLeftRadius), fs: px(s.fontSize), fw: s.fontWeight, bg: s.backgroundColor, color: s.color, border: `${px(s.borderTopWidth)}px ${s.borderTopColor}` };
    };
    const rs = getComputedStyle(row);
    rows.push({
      name: `${row.closest('nav, section, [class]')?.className?.split?.(' ')[0] ?? ''} > ${String(row.className).split(' ')[0]}`,
      section: row.closest('section[id]')?.id ?? row.closest('nav, header, main')?.tagName.toLowerCase() ?? '',
      labels: items.map((a) => (a.textContent ?? '').replace(/\s+/g, ' ').trim()),
      scrolls: rs.overflowX === 'auto' && row.scrollWidth > row.clientWidth + 2,
      on: look(on),
      off: look(off),
    });
  }
  return rows;
}

/** 머리글 · 바닥글 · 휴대폰 아래 고정 줄 */
export function chromeInPage() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const vis = (el) => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const t = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const header = document.querySelector('body > header, .site-header, .center-header');
  const footer = document.querySelector('footer');
  const bar = document.querySelector('.bottom-bar, [class*="bottombar"], [data-bottom-bar]');
  const linksOf = (el) => (el ? [...el.querySelectorAll('a, button')].filter(vis).map((a) => t(a) || a.getAttribute('aria-label') || '').filter(Boolean) : []);
  return {
    header: header ? { cls: String(header.className).split(' ')[0], h: Math.round(header.getBoundingClientRect().height), bg: getComputedStyle(header).backgroundColor, position: getComputedStyle(header).position, links: linksOf(header).slice(0, 20) } : null,
    footer: footer ? { cls: String(footer.className).split(' ')[0], bg: getComputedStyle(footer).backgroundImage !== 'none' ? 'gradient' : getComputedStyle(footer).backgroundColor, links: linksOf(footer).slice(0, 30) } : null,
    bar: vis(bar) ? { cls: String(bar.className).split(' ')[0], h: Math.round(bar.getBoundingClientRect().height), items: linksOf(bar), fs: px(getComputedStyle(bar.querySelector('a, button') ?? bar).fontSize) } : null,
  };
}

/** 같은 뜻 다른 낱말 · 날짜 표기를 찾을 글자 */
export function wordsInPage() {
  const vis = (el) => el.getClientRects().length > 0;
  const t = (el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const actions = [...document.querySelectorAll('main a, main button, header a, header button, .bottom-bar a, [class*="bottombar"] a')].filter(vis).map(t).filter(Boolean);
  const dates = [...document.querySelectorAll('main time, main [class*="date"], main [data-slot="date"]')].filter(vis).map(t).filter(Boolean);
  return { actions: [...new Set(actions)], dates: [...new Set(dates)].slice(0, 20) };
}

/** 움직임 줄이기에서 숨거나 움직인 채 남은 요소 · 인라인 숨김 */
export function stuckInPage() {
  const out = [];
  for (const el of document.querySelectorAll('[data-motion], [data-motion] > *')) {
    const s = getComputedStyle(el);
    if (!el.getClientRects().length) continue;
    if (parseFloat(s.opacity) < 0.99 || (s.transform !== 'none' && s.transform !== 'matrix(1, 0, 0, 1, 0, 0)')) {
      out.push({ cls: String(el.className).split(' ')[0], motion: el.dataset.motion ?? '(child)', opacity: s.opacity, transform: s.transform });
    }
  }
  return out;
}
