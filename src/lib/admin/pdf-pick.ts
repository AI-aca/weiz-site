/**
 * AI 에 보내기 전 PDF 쪽 고르기 화면(PR 391 재작업 (다-1)). 그림이 든 쪽마다 작은 그림을 보이고 [넣기] · [빼기]를 고르게 한 뒤 [확인하고 보내기]로만 보낸다.
 * 문서 속 그림 · 직접 올린 사진도 같은 화면에서 고른다(picture-look.ts — words 로 말만 바꾼다). PDF 는 자료로 만들기 [자료 읽기] · [AI 로 PDF 읽고 넘기기](screens/make-from-input.ts) · 글 만들기 [문서 올리기(PDF)](screens/write.ts).
 * 처음에는 아무 쪽도 골라 두지 않는다(얼굴이 찾아진 쪽 · 볼 수 없는 쪽만 뺌으로 잠근다). 고른 것은 look.picks 에 남아 화면을 다시 그려도 그대로다.
 */
import './pdf-pick.css';
import { clear, h, uid } from './dom';
import type { PageShot, PdfLook } from './pdf-pages';
import { PDF_PICK_LIMITS, PDF_SEND_TEXT, choosable, picturePickText, plainPages, type PdfPick } from './pdf-send';

type Words = typeof PDF_SEND_TEXT | ReturnType<typeof picturePickText>;

/** 그림을 보이고 주소는 바로 거둔다 */
function picture(blob: Blob, alt: string, cls = ''): HTMLImageElement {
  const url = URL.createObjectURL(blob);
  const img = h('img', { src: url, alt, class: cls }) as HTMLImageElement;
  img.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
  return img;
}

/** 크게 보기: 쪽 전체 + 그 쪽에 작게 놓인 사진을 크게. 닫으면 누른 단추로 돌아간다 */
function openBig(T: Words, page: number, shot: PageShot, from: HTMLElement): void {
  const id = uid('pdfbig');
  const body = h('div', { class: 'adm-pdf-big__body' }, picture(shot.big, T.one(page)));
  if (shot.crops.length) body.append(h('p', { class: 'adm-pdf-big__t' }, T.crops), ...shot.crops.map((c, i) => picture(c, `${T.one(page)}에 든 사진 ${i + 1}`)));
  if (shot.more) body.append(h('p', { class: 'adm-mf-warn', 'data-pdf-big-more': '' }, T.bigMore(shot.more)));
  const zoom = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'aria-pressed': 'false', 'data-pdf-big-zoom': '' }, T.bigger);
  zoom.addEventListener('click', () => {
    const on = body.classList.toggle('is-zoom');
    zoom.setAttribute('aria-pressed', String(on));
    zoom.textContent = on ? T.smaller : T.bigger;
  });
  const dialog = h(
    'dialog',
    { class: 'adm-dialog adm-pdf-big', 'aria-labelledby': id, 'data-pdf-big': String(page) },
    h('div', { class: 'adm-dialog__head' }, h('h2', { class: 'adm-dialog__title', id }, T.one(page)), zoom, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-pdf-big-close': '', onclick: () => dialog.close() }, T.close)),
    body,
  );
  dialog.addEventListener('close', () => {
    dialog.remove();
    from.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.showModal();
}

/** names 를 주면 그림 고르기(그림마다 이름). 모두 빼도 된다 — 문서 글 · 메모는 보낼 수 있으므로 보낼 것이 없으면 부른 곳이 말한다 */
export function pdfPickBox(look: PdfLook, name: string, off: boolean, onSend: (pick: PdfPick) => void, names: readonly string[] | null = null): HTMLElement {
  const T: Words = names ? picturePickText(names) : PDF_SEND_TEXT;
  const { check, shots, picks } = look;
  const can = choosable(check);
  // 한도 뒤 · 시간 안에 못 본 쪽은 그림이 없으므로 한 줄로만 말한다
  const cards = check.pics.filter((p) => !check.hidden.some((x) => x.page === p && x.why !== 'image'));
  const gone = (why: 'many' | 'late') => check.hidden.filter((x) => x.why === why).map((x) => x.page);
  const batches = Math.max(1, Math.ceil(cards.length / PDF_PICK_LIMITS.batch));
  const plain = plainPages(check);
  const list = h('ul', { class: 'adm-pdf-pick__list', 'data-pdf-pick-list': '' });
  const nav = h('div', { class: 'adm-pdf-pick__nav' });
  const count = h('p', { class: 'adm-pdf-pick__count', role: 'status', 'data-pdf-pick-count': '' });
  const say = h('p', { class: 'adm-mf-warn', role: 'alert', hidden: true, 'data-pdf-pick-say': '' });
  const open = (): number[] => can.filter((p) => !picks.has(p));
  const here = (): number[] => cards.slice(look.batch * PDF_PICK_LIMITS.batch, (look.batch + 1) * PDF_PICK_LIMITS.batch);

  function counts(): void {
    const n = (v: 'keep' | 'drop') => can.filter((p) => picks.get(p) === v).length;
    count.textContent = T.count(n('keep'), n('drop') + check.pics.length - can.length, open().length);
  }
  function mark(page: number): void {
    const v = picks.get(page);
    const card = list.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
    if (!card) return;
    card.dataset.pick = v ?? '';
    for (const b of card.querySelectorAll<HTMLElement>('[data-pdf-choose]')) b.setAttribute('aria-pressed', String(b.dataset.pdfChoose === v));
  }
  function choose(pages: readonly number[], v: 'keep' | 'drop'): void {
    for (const p of pages) {
      if (!can.includes(p)) continue;
      picks.set(p, v);
      look.onPick?.(p, v);
      mark(p);
    }
    say.hidden = true;
    counts();
  }
  function card(page: number): HTMLElement {
    const shot = shots.get(page);
    const face = check.faces.includes(page);
    const locked = !can.includes(page);
    const why = face ? T.face : locked ? T.image : check.unsure.includes(page) ? T.unsure : '';
    const id = uid('pdfpage');
    const button = (v: 'keep' | 'drop', label: string) =>
      h('button', { type: 'button', class: 'adm-btn', disabled: off, 'aria-pressed': 'false', 'aria-label': `${T.one(page)} ${label}`, 'data-pdf-choose': v, onclick: () => choose([page], v) }, label);
    const big = shot
      ? h('button', { type: 'button', class: 'adm-pdf-pick__see', 'aria-label': T.zoom(page), 'data-pdf-see': String(page), onclick: (e: Event) => openBig(T, page, shot, e.currentTarget as HTMLElement) }, picture(shot.thumb, ''))
      : null;
    return h(
      'li',
      { class: 'adm-pdf-pick__card', 'data-pdf-page': String(page), 'data-locked': locked ? (face ? 'face' : 'image') : '', 'data-pick': '' },
      big,
      h(
        'div',
        { class: 'adm-pdf-pick__side' },
        h('p', { class: 'adm-pdf-pick__n', id }, T.one(page), locked ? h('span', { class: 'adm-pdf-pick__out' }, '뺌') : null),
        why ? h('p', { class: 'adm-pdf-pick__why' }, why) : null,
        shot?.crops.length ? h('div', { class: 'adm-pdf-pick__crops', 'aria-hidden': 'true' }, shot.crops.slice(0, 4).map((c) => picture(c, ''))) : null,
        shot && !locked && shot.crops.length + shot.more > 4 ? h('p', { class: 'adm-pdf-pick__why', 'data-pdf-crops-more': '' }, T.cropsMore(shot.crops.length + shot.more, 4)) : null,
        locked ? null : h('div', { class: 'adm-pdf-pick__btns', role: 'group', 'aria-labelledby': id }, button('keep', T.keep), button('drop', T.drop)),
      ),
    );
  }
  function paint(focus = false): void {
    look.batch = Math.min(look.batch, batches - 1);
    const now = here();
    clear(list);
    list.append(...now.map(card));
    now.forEach(mark);
    clear(nav);
    const all = (v: 'keep' | 'drop', label: string) => h('button', { type: 'button', class: 'adm-btn', disabled: off, 'data-pdf-all': v, onclick: () => choose(here(), v) }, label);
    if (now.some((p) => can.includes(p))) nav.append(all('keep', batches > 1 ? T.hereKeep : T.allKeep), all('drop', batches > 1 ? T.hereDrop : T.allDrop));
    if (batches > 1) {
      const from = look.batch * PDF_PICK_LIMITS.batch;
      const move = (d: -1 | 1, label: string) =>
        h('button', { type: 'button', class: 'adm-btn', disabled: d < 0 ? look.batch === 0 : look.batch === batches - 1, 'data-pdf-batch': String(d), onclick: () => {
          look.batch += d;
          paint(true);
        } }, label);
      nav.append(h('p', { class: 'adm-help', tabindex: -1, 'data-pdf-batch-now': '' }, T.batch(from + 1, from + now.length, cards.length)), move(-1, T.prev), move(1, T.next));
    }
    counts();
    if (focus) {
      list.scrollIntoView({ block: 'start', behavior: 'instant' });
      list.querySelector<HTMLElement>('[data-pdf-see], [data-pdf-choose]')?.focus({ preventScroll: true });
    }
  }
  function send(): void {
    const left = open();
    if (left.length) {
      look.batch = Math.floor(cards.indexOf(left[0]) / PDF_PICK_LIMITS.batch);
      paint();
      say.textContent = T.open(left);
      say.hidden = false;
      list.querySelector<HTMLElement>(`[data-pdf-page="${left[0]}"] [data-pdf-choose]`)?.focus();
      return;
    }
    const pick: PdfPick = { keep: can.filter((p) => picks.get(p) === 'keep'), drop: can.filter((p) => picks.get(p) === 'drop') };
    if (!names && !pick.keep.length && !plain.length) {
      say.textContent = T.nothing;
      say.hidden = false;
      return;
    }
    onSend(pick);
  }

  const box = h(
    'section',
    { class: 'adm-return-box adm-pdf-pick', role: 'group', 'aria-labelledby': 'pdf-face-h', 'data-pdf-pick': '', 'data-pick-kind': names ? 'picture' : 'page' },
    h('h3', { class: 'adm-return-box__t', id: 'pdf-face-h', tabindex: -1 }, T.askTitle),
    h('p', {}, T.ask(name, check.pics.length)),
    h('p', { class: 'adm-help' }, T.askHelp),
    check.noTool ? h('p', { class: 'adm-mf-warn', 'data-pdf-pick-notool': '' }, T.noTool) : null,
    plain.length ? h('p', { class: 'adm-help', 'data-pdf-pick-plain': '' }, T.plain(plain)) : null,
    gone('many').length ? h('p', { class: 'adm-mf-warn', 'data-pdf-pick-many': '' }, T.many(gone('many'))) : null,
    gone('late').length ? h('p', { class: 'adm-mf-warn', 'data-pdf-pick-late': '' }, T.late(gone('late'))) : null,
    list,
    nav,
    count,
    say,
    h('div', { class: 'adm-form__actions' }, h('button', { type: 'button', class: 'adm-btn adm-btn--primary', disabled: off, 'data-mf-busy': '', 'data-pdf-pick-send': '', onclick: send }, T.send)),
  );
  paint();
  return box;
}
