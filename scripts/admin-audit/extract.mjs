/**
 * 관리자 화면에서 같은 요소의 값을 뽑는다(computed style · 치수 · 글자). 점검(audit.mjs)과 저장소 검사(same.e2e.mjs)가 같이 쓴다.
 * 모든 함수는 page.evaluate 안에서 돈다 — 바깥 변수를 쓰지 않는다.
 *
 * 돌려주는 items: { kind, variant, text, where, rect, v } — kind 는 요소 종류(h1 · h2 · btn · field · check · chip · badge · card · notice · dialog …),
 * variant 는 같은 종류 안 갈래(주 · 보조 · 위험 · 작은 단추 등), v 는 비교할 값.
 */
export function adminInPage() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const vis = (el) => el && el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  };
  const color = (c) => (c === 'rgba(0, 0, 0, 0)' ? 'none' : c);
  const border = (s) => (s.borderTopStyle === 'none' || px(s.borderTopWidth) === 0 ? 'none' : `${px(s.borderTopWidth)}px ${s.borderTopStyle} ${s.borderTopColor}`);
  const where = (el) => {
    const dlg = el.closest('dialog');
    const sec = el.closest('section[aria-labelledby], fieldset, details, [data-post-actions], .adm-top, .adm-nav, .adm-scope');
    let name = dlg ? 'dialog' : 'main';
    if (sec) name += ` › ${sec.matches('[data-post-actions]') ? '아래 고정 줄' : sec.className ? String(sec.className).split(' ')[0] : sec.tagName.toLowerCase()}`;
    return name;
  };
  const font = (s) => ({ fs: px(s.fontSize), fw: s.fontWeight, lh: Math.round((px(s.lineHeight) / px(s.fontSize)) * 100) / 100 || 'normal', ff: /display|Pretendard/.test(s.fontFamily) ? s.fontFamily.split(',')[0].replace(/"/g, '') : s.fontFamily.split(',')[0] });
  /** 필수 · 선택 표시(총괄 결정 D3): 이름표 안 .adm-req 글자, 이름표 글자 자체에 붙은 "(선택)" · " 선택" · "(필수)" */
  const markOf = (label) => {
    if (!label) return { mark: null, inline: false, own: null };
    const req = label.querySelector('.adm-req');
    const own = [...label.childNodes].filter((n) => n.nodeType === 3 || (n.nodeType === 1 && !n.matches('.adm-req, input, select, textarea, .adm-pick__val'))).map((n) => n.textContent).join('').trim();
    return { mark: req ? req.textContent.trim() : null, inline: /\((선택|필수)\)/.test(own), own: own.replace(/\s+/g, ' ').slice(0, 40) };
  };
  const items = [];
  const push = (kind, variant, el, v) => items.push({ kind, variant, text: text(el) || el.getAttribute('aria-label') || '', where: where(el), cls: String(el.className?.baseVal ?? el.className ?? '').split(' ').filter(Boolean).slice(0, 3).join(' '), rect: box(el), v });
  const scope = [...document.querySelectorAll('body *')].filter((el) => !el.closest('template, [data-preview-frame], iframe'));

  // 제목
  for (const el of scope.filter((e) => /^H[1-4]$/.test(e.tagName) && vis(e) && !e.classList.contains('sr-only'))) {
    const s = getComputedStyle(el);
    const variant = el.classList.contains('adm-h1') ? 'h1' : el.closest('dialog') ? 'dialog-title' : el.classList.contains('adm-h2') ? 'h2(adm-h2)' : `${el.tagName.toLowerCase()}(${String(el.className).split(' ')[0] || '-'})`;
    push('heading', variant, el, { ...font(s), color: s.color, mb: px(s.marginBottom), mt: px(s.marginTop) });
  }
  for (const el of scope.filter((e) => e.tagName === 'LEGEND' && vis(e))) {
    const s = getComputedStyle(el);
    push('heading', 'legend', el, { ...font(s), color: s.color, ...markOf(el) });
  }

  // 누르는 것
  const clickable = scope.filter((e) => e.matches('a[href], button, summary, [role="button"], label.adm-btn, label[class*="btn"]') && vis(e) && !e.closest('.adm-nav'));
  for (const el of clickable) {
    const s = getComputedStyle(el);
    const c = el.classList;
    let variant;
    if (c.contains('adm-chip') || el.matches('[aria-pressed]') && !c.contains('adm-btn')) variant = 'chip';
    else if (c.contains('adm-btn--primary')) variant = 'primary';
    else if (c.contains('adm-btn--danger')) variant = 'danger';
    else if (c.contains('adm-btn--small')) variant = 'small';
    else if (c.contains('adm-fmt')) variant = 'format';
    else if (c.contains('adm-btn')) variant = 'secondary';
    else if (el.tagName === 'SUMMARY') variant = 'summary';
    else if (c.contains('adm-card--button') || c.contains('adm-card')) variant = 'card-button';
    else if (el.tagName === 'A') variant = 'link';
    else variant = `other(${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0] || '-'})`;
    const r = el.getBoundingClientRect();
    push('btn', variant, el, {
      h: Math.round(r.height), w: Math.round(r.width), fs: px(s.fontSize), fw: s.fontWeight, radius: px(s.borderTopLeftRadius),
      bg: color(s.backgroundColor), color: s.color, border: border(s), padX: px(s.paddingLeft), underline: s.textDecorationLine.includes('underline'),
      pressed: el.getAttribute('aria-pressed'), disabled: el.disabled === true,
    });
  }

  // 입력 칸
  for (const el of scope.filter((e) => e.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea') && vis(e))) {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
    const srOnly = Boolean(label && (label.classList.contains('sr-only') || label.getBoundingClientRect().width <= 1));
    const lr = label && vis(label) && !srOnly ? label.getBoundingClientRect() : null;
    const ls = lr ? getComputedStyle(label) : null;
    const labelAt = srOnly ? 'sr-only' : !label ? (el.getAttribute('aria-label') ? 'aria-label' : el.getAttribute('aria-labelledby') ? 'labelledby' : 'none') : !lr ? 'hidden' : lr.bottom <= r.top + 2 ? 'above' : lr.right <= r.left + 2 ? 'left' : label.contains(el) ? 'wrap' : 'other';
    const helpIds = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const help = helpIds.map((id) => document.getElementById(id)).filter((x) => x && vis(x));
    const type = el.tagName === 'INPUT' ? el.type : el.tagName.toLowerCase();
    push('field', type, el, {
      h: Math.round(r.height), fs: px(s.fontSize), border: border(s), radius: px(s.borderTopLeftRadius), padX: px(s.paddingLeft), bg: color(s.backgroundColor),
      labelAt, labelFs: ls ? px(ls.fontSize) : null, labelFw: ls ? ls.fontWeight : null, labelGap: lr && labelAt === 'above' ? Math.round(r.top - lr.bottom) : null,
      help: help.map((x) => ({ cls: String(x.className).split(' ')[0], fs: px(getComputedStyle(x).fontSize), color: getComputedStyle(x).color, at: x.getBoundingClientRect().top >= r.bottom - 1 ? 'below' : 'above', text: text(x) })),
      label: label ? text(label) : el.getAttribute('aria-label') ?? '',
      ...markOf(label),
      // 이름표가 놓인 곳: 목록 위 거르기(.adm-filter) · 카드 안 고르는 칸 · 입력 칸(그 밖)
      labelIn: !label ? null : label.closest('.adm-card') ? 'card' : label.closest('.adm-filter') ? 'filter' : label.closest('.adm-scope') ? 'scope' : label.parentElement?.matches('.adm-field') ? 'field' : 'other',
      // 칸 오류 상태(aria-invalid — 골드 테두리)는 모양 비교에서 뺀다(오류 표시는 의도된 모양)
      invalid: el.getAttribute('aria-invalid') === 'true',
      // 고르는 칸의 첫 줄(빈 값 — 아직 고르지 않음 · 거르지 않음) 글
      first: el.tagName === 'SELECT' ? ([...el.options].find((o) => o.value === '')?.textContent.trim() ?? null) : null,
    });
  }

  // 체크 칸 · 라디오
  for (const el of scope.filter((e) => e.matches('input[type=checkbox], input[type=radio]') && vis(e))) {
    const r = el.getBoundingClientRect();
    const row = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
    const rr = row ? row.getBoundingClientRect() : null;
    push('check', el.type, row ?? el, { box: `${Math.round(r.width)}x${Math.round(r.height)}`, rowH: rr ? Math.round(rr.height) : null, accent: getComputedStyle(el).accentColor, fs: row ? px(getComputedStyle(row).fontSize) : null, rowCls: row ? String(row.className).split(' ')[0] : null });
  }

  // 표시: 상태 꼬리표 · 칩(누르지 않는 것)
  for (const el of scope.filter((e) => e.matches('.adm-badge, [class*="badge"]:not(.adm-badges)') && vis(e))) {
    const s = getComputedStyle(el);
    const variant = [...el.classList].find((c) => /--/.test(c)) ?? 'base';
    push('badge', variant, el, { h: Math.round(el.getBoundingClientRect().height), fs: px(s.fontSize), fw: s.fontWeight, radius: px(s.borderTopLeftRadius), padX: px(s.paddingLeft), bg: color(s.backgroundColor), color: s.color, border: border(s) });
  }

  // 카드
  for (const el of scope.filter((e) => e.matches('.adm-card, .adm-stat, .adm-fieldset, .adm-media__item, [class*="adm-"][class*="__item"]') && vis(e))) {
    const s = getComputedStyle(el);
    const variant = String(el.className).split(' ')[0];
    push('card', variant, el, { pad: `${px(s.paddingTop)} ${px(s.paddingRight)}`, border: border(s), radius: px(s.borderTopLeftRadius), bg: color(s.backgroundColor), shadow: s.boxShadow });
  }

  // 알림 · 빈 상태 · 오류 · 불러오는 중
  for (const el of scope.filter((e) => e.matches('.adm-notice, .adm-count, .adm-form__error, .adm-field__error, .adm-toast, .adm-state, [role="alert"], [role="status"]') && vis(e) && text(e))) {
    const s = getComputedStyle(el);
    const variant = [...el.classList].find((c) => c.startsWith('adm-')) ?? `[role=${el.getAttribute('role')}]`;
    push('notice', variant, el, { fs: px(s.fontSize), fw: s.fontWeight, color: s.color, bg: color(s.backgroundColor), border: border(s), borderL: s.borderLeftStyle === 'none' ? 'none' : `${px(s.borderLeftWidth)}px ${s.borderLeftColor}`, pad: `${px(s.paddingTop)} ${px(s.paddingLeft)}`, role: el.getAttribute('role') });
  }

  // 카드 안 단추 줄: 카드 안쪽 폭을 쓰는가(왼쪽 끝이 카드 안쪽 왼쪽과 같은가)
  for (const el of scope.filter((e) => e.matches('.adm-card > .adm-card__actions, .adm-card .adm-card__actions') && vis(e))) {
    const card = el.closest('.adm-card');
    const cs = getComputedStyle(card);
    const cr = card.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    push('actions', String(card.className).split(' ').slice(0, 2).join(' '), el, { left: Math.round(r.left - cr.left - px(cs.borderLeftWidth) - px(cs.paddingLeft)), fill: Math.round((r.width / (cr.width - px(cs.borderLeftWidth) - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight))) * 100) / 100 });
  }

  // 화면 머리말: 화면 제목 바로 아래 본문 칸의 맨 위 글(목록 위 안내)
  for (const el of scope.filter((e) => e.matches('[data-admin-body] > p, [data-admin-body] > div > p.adm-intro, [data-admin-body] > div > p.adm-help') && vis(e) && text(e))) {
    if (el.closest('li, dialog, form, .adm-card')) continue;
    const s = getComputedStyle(el);
    push('intro', [...el.classList].find((c) => c.startsWith('adm-')) ?? 'p', el, { fs: px(s.fontSize), color: s.color, lh: Math.round((px(s.lineHeight) / px(s.fontSize)) * 100) / 100 || 'normal' });
  }

  // 필수 · 선택 표시 글자 모양(.adm-req)
  for (const el of scope.filter((e) => e.matches('.adm-req') && vis(e))) {
    const s = getComputedStyle(el);
    push('req', el.textContent.trim(), el, { fs: px(s.fontSize), fw: s.fontWeight, color: s.color });
  }

  // 목록 카드 차례(총괄 결정 D1): 꼬리표 줄(.adm-badges, 첫 줄)이 제목(.adm-card__title)보다 앞인가
  for (const card of scope.filter((e) => e.matches('.adm-card') && vis(e))) {
    const own = (sel) => [...card.querySelectorAll(sel)].find((x) => x.closest('.adm-card') === card && !x.closest('dd, dl'));
    const badges = own('.adm-badges');
    const title = own('.adm-card__title');
    if (!badges || !title || !badges.querySelector('.adm-badge')) continue;
    push('cardOrder', String(card.className).split(' ').slice(0, 2).join(' '), title, { badgesFirst: Boolean(badges.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING) });
  }

  // 예약 상태 꼬리표(총괄 결정 D2): 상태 값 · 덧붙임 클래스(목록 카드와 상세 창 같은 모양)
  for (const el of scope.filter((e) => e.matches('[data-status-badge]') && vis(e))) {
    push('status', el.closest('dialog') ? 'dialog' : 'card', el, { value: el.getAttribute('data-status-badge'), tone: [...el.classList].filter((c) => c.includes('--')).sort().join(' ') || 'base' });
  }

  // 목록 화면 차례(총괄 결정 D4): 본문 위쪽 줄(단추 줄 · 거르기 줄) · 건수 · 목록의 문서 차례. 창 · 글 칸 · 카드 안은 보지 않는다
  {
    const bodyEl = document.querySelector('[data-admin-body]');
    const rows = bodyEl ? [...bodyEl.querySelectorAll('.adm-toolbar, .adm-res-tools__btns, .adm-chips, .adm-count, .adm-list')].filter((e) => vis(e) && !e.closest('dialog, form, li, .adm-card, details, [data-post-actions]') && !e.parentElement.closest('.adm-list')) : [];
    const seq = rows.map((e) => {
      if (e.matches('.adm-count')) return 'count';
      if (e.matches('.adm-list')) return 'list';
      const filter = e.querySelector('.adm-filter, .adm-chip') || e.matches('.adm-chips');
      const btn = [...e.querySelectorAll('.adm-btn')].some((b) => !b.matches('.adm-chip'));
      return filter && btn ? 'mixed' : filter ? 'filter' : btn ? 'new' : 'other';
    });
    // 새로 만들기 단추 이름(D4: "새 ○○ 쓰기" · "새 ○○ 만들기")
    const newTexts = rows.filter((e, i) => seq[i] === 'new' || seq[i] === 'mixed').flatMap((e) => [...e.querySelectorAll('.adm-btn--primary')].map((b) => text(b)));
    // 찾기 칸: 거르기 상자 안 맨 앞인가(first) · 상자 안 다른 자리(later) · 상자 밖(outside)
    const find = bodyEl ? [...bodyEl.querySelectorAll('input[type=search]')].find((e) => vis(e) && !e.closest('dialog, li, .adm-card')) : null;
    const box = find?.closest('[data-list-filter]');
    const findAt = !find ? null : !box ? 'outside' : box.firstElementChild?.contains(find) ? 'first' : 'later';
    if (seq.includes('list') && (findAt || seq.some((x) => x === 'new' || x === 'filter' || x === 'mixed'))) push('listOrder', 'page', bodyEl, { seq: seq.join(' '), newTexts, findAt });
  }

  // 목록 위 거르기 줄(종류 · 상태 알약 줄 · 거르기 상자): 화면 본문 칸의 양 끝에서 얼마나 들어갔나
  for (const el of [...document.querySelectorAll('[data-admin-body] [data-list-filter]')].filter((e) => vis(e) && !e.closest('dialog, form'))) {
    const p = el.parentElement;
    const pr = p.getBoundingClientRect();
    const ps = getComputedStyle(p);
    const r = el.getBoundingClientRect();
    push('filterRow', el.matches('.adm-chips') ? 'chips' : 'box', el, { left: Math.round(r.left - pr.left - px(ps.paddingLeft)), right: Math.round(pr.right - px(ps.paddingRight) - r.right) });
  }

  // 대화상자
  for (const el of [...document.querySelectorAll('dialog[open]')]) {
    const s = getComputedStyle(el);
    const foot = el.querySelector('.adm-dialog__footer, [data-post-actions], .adm-form__actions');
    push('dialog', String(el.className).split(' ')[0] || 'dialog', el, { w: Math.round(el.getBoundingClientRect().width), pad: `${px(s.paddingTop)} ${px(s.paddingLeft)}`, radius: px(s.borderTopLeftRadius), border: border(s), foot: foot ? String(foot.className).split(' ')[0] : null });
  }

  // 44px 미만(누르는 것 · 고르는 칸)
  const small = [...clickable, ...scope.filter((e) => e.matches('select, input[type=checkbox], input[type=radio]') && vis(e))]
    .map((el) => {
      const r = el.getBoundingClientRect();
      // 체크 칸은 이름표 줄 높이로 본다(docs/03 라벨 포함 44px)
      const row = el.matches('input') ? el.closest('label') : null;
      const rr = row ? row.getBoundingClientRect() : r;
      return { text: text(el) || el.getAttribute('aria-label') || el.tagName, cls: String(el.className).split(' ')[0], w: Math.round(rr.width), h: Math.round(rr.height) };
    })
    .filter((x) => x.w > 0 && (x.w < 43.5 || x.h < 43.5));

  return { items, small, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
}

/** 포커스 테두리: 누르는 것 · 입력 칸에 차례로 초점을 주고 테두리 값을 읽는다(키보드로 들어온 뒤 부른다 — :focus-visible) */
export function focusRings() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const vis = (el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const els = [...document.querySelectorAll('a[href], button:not([disabled]), summary, input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])')].filter((e) => vis(e) && !e.closest('template, iframe'));
  const out = [];
  for (const el of els.slice(0, 80)) {
    el.focus({ preventScroll: true });
    if (document.activeElement !== el) continue;
    // 숨긴 파일 칸은 보이는 단추 모양 이름표(.adm-file-btn)가 테두리를 그린다
    const shown = el.matches('.adm-file-input') && el.previousElementSibling?.matches('.adm-file-btn') ? el.previousElementSibling : el;
    const s = getComputedStyle(shown);
    const ring = s.outlineStyle !== 'none' && px(s.outlineWidth) > 0 ? `outline ${px(s.outlineWidth)}px ${s.outlineColor} off ${px(s.outlineOffset)}` : s.boxShadow !== 'none' ? `shadow ${s.boxShadow}` : 'none';
    const kind = shown !== el ? 'file' : el.matches('input, select, textarea') ? 'field' : el.matches('.adm-chip') ? 'chip' : el.matches('.adm-btn') ? 'btn' : el.tagName === 'SUMMARY' ? 'summary' : el.tagName === 'A' ? 'link' : 'other';
    out.push({ kind, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24) || el.getAttribute('aria-label') || el.id, ring });
  }
  document.activeElement?.blur?.();
  return out;
}

/**
 * 오류 장면 값(관리자 입력 화면 오류 통일, 2026-12-15 총괄 결정): 오류 칸(aria-invalid) · 칸 아래 오류 글 · 초점 · 묶음 상자 · 화면 안에 보이는가.
 * "화면 안" = 보이는 영역 안이고 그 자리를 다른 요소(창 머리 · 아래 고정 단추 줄 등)가 덮지 않음(elementFromPoint 로 확인).
 */
export function errorsInPage() {
  const vis = (el) => el && el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
  // 글 전체(묶음 상자에 고친 칸 글이 남았는가 · 칸 글과 같은가 · 영어 원문을 본다 — 길게 남긴다)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const rect = (el) => {
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) };
  };
  // 체크 · 라디오는 감싼 이름표가 보이는 칸
  const shownOf = (el) => (el.matches('input[type=checkbox], input[type=radio]') ? (el.closest('label') ?? el) : el);
  /** 요소의 윗부분(첫 줄)과 가운데가 보이고 덮이지 않았는가 */
  const inView = (el) => {
    if (!vis(el)) return false;
    const r = el.getBoundingClientRect();
    const pts = [
      [r.left + Math.min(12, r.width / 2), r.top + Math.min(10, r.height / 2)],
      [r.left + r.width / 2, r.top + r.height / 2],
    ];
    return pts.every(([x, y]) => {
      if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return false;
      const hit = document.elementFromPoint(x, y);
      return Boolean(hit && (el === hit || el.contains(hit) || hit.contains(el) && hit.tagName === 'LABEL'));
    });
  };
  const labelOf = (el) => {
    const l = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
    return text(l) || el.getAttribute('aria-label') || el.name || el.tagName.toLowerCase();
  };
  const controls = [...document.querySelectorAll('input, select, textarea')].filter((e) => vis(shownOf(e)) && !e.closest('template'));
  const invalid = controls.filter((e) => e.getAttribute('aria-invalid') === 'true');
  const fieldErrs = new Set();
  // 화면에 붙은 줄(창 머리 · 아래 고정 단추 줄 — position fixed · sticky)이 오류 글을 덮는 높이(px). 오류 글을 품은 줄은 뺀다
  const pinned = [...document.querySelectorAll('body *')].filter((x) => vis(x) && /^(fixed|sticky)$/.test(getComputedStyle(x).position));
  const covered = (err) => {
    const r = err.getBoundingClientRect();
    let px = 0;
    for (const b of pinned) {
      if (b.contains(err) || err.contains(b)) continue;
      const q = b.getBoundingClientRect();
      if (q.right <= r.left || q.left >= r.right) continue;
      px = Math.max(px, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top));
    }
    return Math.max(0, Math.round(px));
  };
  const list = invalid.map((el) => {
    const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    const errs = ids.map((id) => document.getElementById(id)).filter((x) => x && vis(x) && x.matches('.adm-field__error') && text(x));
    const err = errs[0] ?? null;
    // 여러 칸이 한 글을 함께 가리키면(표 머리 줄 — 글은 묶음에 한 번) 둘째 칸부터는 shared
    const shared = Boolean(err && fieldErrs.has(err));
    if (err) fieldErrs.add(err);
    // 체크 · 라디오 묶음(여러 줄로 접히는 요일 등)은 묶음의 마지막 줄 아래를 칸 아랫변으로 본다
    const c = rect(shownOf(el));
    if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('fieldset')) {
      const mates = [...el.closest('fieldset').querySelectorAll('input[type=checkbox], input[type=radio]')].filter((m) => vis(shownOf(m)));
      c.bottom = Math.max(c.bottom, ...mates.map((m) => Math.round(shownOf(m).getBoundingClientRect().bottom)));
    }
    const e = err ? rect(err) : null;
    return {
      label: labelOf(el).slice(0, 30),
      err: err ? text(err) : null,
      shared,
      // 칸 바로 아래: 오류 글 윗변이 칸 아랫변 아래(1px 허용)이고 그 사이가 64px 이하(체크 묶음은 마지막 칸 아래)
      gap: e ? e.top - c.bottom : null,
      errFs: err ? Math.round(parseFloat(getComputedStyle(err).fontSize)) : null,
      errBorder: err ? getComputedStyle(err).borderLeftStyle !== 'none' : null,
      inView: inView(shownOf(el)),
      errInView: err ? inView(err) : false,
      errCovered: err ? covered(err) : null,
    };
  });
  const active = document.activeElement;
  const firstIdx = invalid.findIndex((e) => e === active || (e.type === 'checkbox' && active?.type === 'checkbox' && e.name === active.name && e.closest('fieldset') === active.closest('fieldset')));
  // 묶음 상자 · 서버 오류 글: 보이는 .adm-form__error · role=alert 가운데 칸 오류 글이 아닌 것
  const boxes = [...document.querySelectorAll('.adm-form__error, [role="alert"]')]
    .filter((b) => vis(b) && text(b) && !fieldErrs.has(b) && !b.matches('.adm-field__error'))
    .map((b) => ({ text: text(b), cls: String(b.className).split(' ')[0], role: b.getAttribute('role'), inView: inView(b), top: rect(b).top }));
  const toasts = [...document.querySelectorAll('.adm-toast')].filter((t) => vis(t) && text(t)).map((t) => ({ text: text(t), tone: t.dataset.tone ?? null }));
  return {
    invalid: list,
    // 초점: 첫 오류 칸(문서 차례 첫째)인가 · 초점 받은 요소
    focus: { onFirst: invalid.length ? firstIdx === 0 : null, what: active && active !== document.body ? `${active.tagName.toLowerCase()} ${labelOf(active).slice(0, 24)}` : 'body' },
    boxes,
    toasts,
    // 보이는 칸 오류 글 전부(단추 칸 — 반 목록 학년 · 시각 단추 등 aria-invalid 를 못 다는 칸 포함)
    fieldTexts: [...document.querySelectorAll('.adm-field__error')].filter((x) => vis(x) && text(x)).map(text),
    // 상태 줄(role=status — 붙여넣기 건수 줄 등, 알림 띠 빼고): 칸 글과 같은 글이 또 보이는지(E5)
    statuses: [...document.querySelectorAll('[role="status"]:not(.adm-toast)')].filter((x) => vis(x) && text(x)).map(text),
    // 줄 묶음(표 넣기 머리 줄 · 본문 줄)마다 입력 칸 위 끝 y — 같은 줄 칸이 한 높이에 놓이는가(E9)
    rowTops: [...document.querySelectorAll('.adm-table-row')].filter(vis).map((r) => [...r.querySelectorAll('input')].filter(vis).map((x) => rect(x).top)),
    vh: window.innerHeight,
  };
}
