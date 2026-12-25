/**
 * PDF 를 AI 에 보내기 전 사람이 쪽을 보고 고르기(PR 391 재작업 (다)) — 무엇을 보낼지 정하는 규칙 · 화면 글 · 남은 쪽으로 PDF 다시 묶기.
 * 쪽을 그리고 얼굴을 찾는 것은 ./pdf-pages.ts, 고르는 화면은 ./pdf-pick.ts. 여기는 화면 · DOM · pdf.js 에 기대지 않는 순수 함수(node --test: __tests__/pdf-send.test.ts).
 *
 *   그림이 든 쪽이 있다          → 그 쪽을 하나하나 보고 넣기 · 빼기를 고른 답이 있어야만 보낸다. 얼굴 찾기 결과와 상관없다(작은 얼굴 · 옆얼굴 · 마스크는 놓칠 수 있다).
 *   얼굴이 찾아진 쪽 · 볼 수 없는 쪽 → 처음부터 뺌. 다시 넣을 수 없다.
 *   그림이 한 장도 없다          → 묻지 않고 파일 그대로 보낸다.
 *   PDF 를 열지 못했다           → 볼 수 없으니 보내지 않는다.
 */
import { pageList } from './pdf-text.ts';

/**
 * 찾은 상자 → 얼굴 · 애매함 · 없음. 점수가 모두 낮으면 정하지 않고 "잘 봐 주세요"만 붙인다(고르는 것은 늘 사람).
 * 기준은 잰 값(2026-12-25): 가상 인물 교실 그림은 사람이 있으면 대개 0.48 이상. 얼굴이 아닌데 잡힌 것은 붉은 도장 0.47 · 사람 없는 교실 0.37 —
 * 얼굴이 찾아진 쪽은 다시 넣을 수 없으므로, 낮은 점수를 "얼굴"이라고 하면 도장 찍힌 스캔 문서를 읽을 수 없다.
 */
export const PDF_FACE_SURE = 0.5;
export const pageFaces = (boxes: readonly { score?: number }[]): 'none' | 'face' | 'unsure' =>
  !boxes.length ? 'none' : boxes.some((b) => typeof b.score !== 'number' || b.score >= PDF_FACE_SURE) ? 'face' : 'unsure';

/** 고르는 화면 한 번에 보이는 쪽 수 · 그려서 보일 쪽 수(그림이 든 쪽만 센다) */
export const PDF_PICK_LIMITS = { batch: 12, pages: 40 } as const;

/** many 쪽 수 한도 뒤 · late 시간 안에 보지 못함 · image 이 기기에서 그리지 못한 그림이 있음 */
export type HiddenWhy = 'many' | 'late' | 'image';
export interface PdfCheck {
  /** 0 이면 PDF 를 열지 못함 */
  pages: number;
  /** 그림이 든 쪽(PDF 구조에서 본 것 — 얼굴 찾기와 상관없음). 그림이 있는지 알아내지 못한 쪽도 넣는다 */
  pics: number[];
  /** 그 가운데 얼굴이 찾아진 쪽 */
  faces: number[];
  /** 그 가운데 사람에게 보여 줄 수 없는 쪽 */
  hidden: { page: number; why: HiddenWhy }[];
  /** 얼굴인지 프로그램이 정하지 못한 쪽(고르는 데 돕는 말만) */
  unsure: number[];
  /** 얼굴 찾기를 쓸 수 없었다(고르는 데 돕는 말만) */
  noTool: boolean;
}
/** [확인하고 보내기]를 눌렀을 때의 고름(쪽 번호) */
export interface PdfPick {
  keep: number[];
  drop: number[];
}
export type PdfPlan = { kind: 'all' } | { kind: 'keep'; keep: number[] } | { kind: 'ask' } | { kind: 'none'; why: NoneWhy };
export type NoneWhy = 'open' | 'faces' | 'empty' | 'image';

/** 사람이 고를 수 있는 쪽 */
export const choosable = (c: PdfCheck): number[] => c.pics.filter((p) => !c.faces.includes(p) && !c.hidden.some((x) => x.page === p));
/** 글자만 있는 쪽 */
export const plainPages = (c: PdfCheck): number[] => Array.from({ length: c.pages }, (_, i) => i + 1).filter((p) => !c.pics.includes(p));

export function planPdf(c: PdfCheck, pick?: PdfPick): PdfPlan {
  if (!c.pages) return { kind: 'none', why: 'open' };
  if (!c.pics.length) return { kind: 'all' };
  const can = choosable(c);
  const plain = plainPages(c);
  if (!can.length && !plain.length) return { kind: 'none', why: !c.hidden.length ? 'faces' : c.hidden.every((x) => x.why === 'image') ? 'image' : 'empty' };
  // 고르지 않은 쪽이 하나라도 있으면 보내지 않는다
  if (!pick || can.some((p) => pick.keep.includes(p) === pick.drop.includes(p))) return { kind: 'ask' };
  const keep = [...plain, ...can.filter((p) => pick.keep.includes(p))].sort((x, y) => x - y);
  if (!keep.length) return { kind: 'none', why: 'empty' };
  return keep.length === c.pages ? { kind: 'all' } : { kind: 'keep', keep };
}

/** 보여 주지 못해 뺀 까닭(보낸 뒤의 말) */
const HIDDEN_WHY: Readonly<Record<HiddenWhy, string>> = {
  many: `그림이 든 쪽을 한 번에 ${PDF_PICK_LIMITS.pages}쪽까지만 보므로`,
  late: '시간 안에 열지 못해',
  image: '이 기기에서 열지 못한 그림이 있어',
};

export const PDF_SEND_TEXT = {
  looking: (n: number, of: number) => `보내기 전에 그림이 든 쪽을 이 기기에서 찾아 보여 드리려고 준비하는 중입니다(${of}쪽 가운데 ${n}쪽).`,
  packing: '뺀 쪽을 덜어 내고 PDF 를 다시 묶는 중입니다.',
  /** 빼고 보낸 쪽(② · ③ · 넘겨받은 글 만들기 화면) */
  left: (c: PdfCheck, pick?: PdfPick): string => {
    const dropped = choosable(c).filter((p) => pick?.drop.includes(p));
    return [
      c.faces.length ? `PDF 의 ${pageList(c.faces)}은 사람 얼굴이 있어 보내지 않았습니다.` : '',
      dropped.length ? `PDF 의 ${pageList(dropped)}은 빼기로 골라 보내지 않았습니다.` : '',
      ...(['many', 'late', 'image'] as const).map((w) => {
        const at = c.hidden.filter((x) => x.why === w).map((x) => x.page);
        return at.length ? `PDF 의 ${pageList(at)}은 ${HIDDEN_WHY[w]} 보내지 않았습니다.` : '';
      }),
      '그 쪽에만 있던 내용은 직접 적어 주세요.',
    ]
      .filter(Boolean)
      .join(' ');
  },
  none: {
    open: 'PDF 를 이 기기에서 열지 못해 어떤 쪽이 있는지 보여 드리지 못합니다. 보내지 않았습니다. 다시 시도하거나, 필요한 쪽을 그림(JPG)으로 저장해 올리거나, 내용을 직접 적어 주세요.',
    faces: '이 PDF 는 모든 쪽에 사람 얼굴이 있어 보내지 않았습니다. PDF 를 빼고, 필요한 내용은 직접 적어 주세요.',
    empty: '보낼 쪽이 없어 보내지 않았습니다. PDF 를 빼고, 필요한 내용은 직접 적어 주세요.',
    image: '이 PDF 의 그림을 이 기기에서 열지 못해 보내지 않았습니다. 필요한 쪽을 그림(JPG)으로 저장해 올리거나, 내용을 직접 적어 주세요.',
  } as const satisfies Record<NoneWhy, string>,
  packFail: '뺀 쪽을 덜어 낸 PDF 를 만들지 못해 보내지 않았습니다. 필요한 쪽만 따로 저장해 올려 주세요.',
  tooBig: '뺀 쪽을 덜어 낸 PDF 가 10MB 를 넘어 보내지 못했습니다. 필요한 쪽만 따로 저장해 올려 주세요.',
  // ── 고르는 화면(./pdf-pick.ts)
  askTitle: '사람 얼굴이 보이는 쪽은 빼 주세요',
  ask: (name: string, pics: number) => `${name}에서 그림이 든 쪽이 ${pics}쪽입니다. 아직 보내지 않았습니다. 쪽마다 넣기나 빼기를 고른 뒤 [확인하고 보내기]를 눌러 주세요.`,
  askHelp: '그림을 누르면 크게 보입니다. 프로그램은 작은 얼굴 · 옆얼굴 · 마스크를 쓴 얼굴을 놓칠 수 있으니 직접 봐 주세요. 종이를 스캔한 것은 사진이 작게 보이니 꼭 눌러서 크게 봐 주세요.',
  noTool: '이 기기에서 얼굴 찾기를 쓸 수 없어 프로그램이 미리 빼 드리지 못했습니다. 모든 쪽을 직접 봐 주세요.',
  plain: (pages: readonly number[]) => `${pageList(pages)}은 글자만 있어 그대로 보냅니다.`,
  many: (pages: readonly number[]) => `그림이 든 쪽은 한 번에 ${PDF_PICK_LIMITS.pages}쪽까지 봅니다. 뒤의 ${pageList(pages)}은 보내지 않습니다. 필요하면 PDF 를 나눠 올려 주세요.`,
  late: (pages: readonly number[]) => `${pageList(pages)}은 시간 안에 열지 못해 보내지 않습니다. 필요하면 PDF 를 나눠 올려 주세요.`,
  face: '사람 얼굴을 찾아 뺐습니다. 다시 넣을 수 없습니다.',
  image: '이 기기에서 열지 못한 그림이 있어 뺐습니다. 필요하면 그림(JPG)으로 저장해 올려 주세요.',
  unsure: '얼굴인지 프로그램이 정하지 못한 곳이 있습니다. 크게 보고 골라 주세요.',
  crops: '이 쪽에 든 사진',
  cropsMore: (all: number, seen: number) => `사진 ${all}장 가운데 ${seen}장만 보입니다. 쪽 그림을 눌러 나머지도 봐 주세요.`,
  bigMore: (n: number) => `작은 사진 ${n}장이 더 있습니다. 위의 쪽 그림을 [더 크게]로 봐 주세요.`,
  keep: '넣기',
  drop: '빼기',
  allKeep: '모두 넣기',
  allDrop: '모두 빼기',
  /** 쪽이 많아 나눠 보일 때 */
  hereKeep: '이 화면 모두 넣기',
  hereDrop: '이 화면 모두 빼기',
  batch: (from: number, to: number, of: number) => `그림이 든 쪽 ${of}쪽 가운데 ${from}~${to}번째를 보고 있습니다.`,
  prev: '앞 쪽들',
  next: '다음 쪽들',
  count: (keep: number, drop: number, open: number) => `넣기 ${keep}쪽 · 빼기 ${drop}쪽${open ? ` · 아직 고르지 않은 쪽 ${open}쪽` : ''}`,
  open: (pages: readonly number[]) => `아직 고르지 않은 쪽이 있습니다: ${pageList(pages)}. 넣기나 빼기를 골라 주세요.`,
  nothing: '모두 빼면 보낼 쪽이 없습니다. 넣을 쪽을 고르거나, PDF 를 빼고 내용을 직접 적어 주세요.',
  send: '확인하고 보내기',
  /** 고르는 것 하나의 이름 */
  one: (page: number) => `${page}쪽`,
  zoom: (page: number) => `${page}쪽 크게 보기`,
  bigger: '더 크게',
  smaller: '작게',
  close: '닫기',
} as const;

/** 그림 고르기(picture-look.ts — 문서 속 그림 · 직접 올린 사진 · 글로 옮길 그림)에서 PDF 쪽 고르기와 다른 말 */
export const picturePickText = (names: readonly string[]) => ({
  ...PDF_SEND_TEXT,
  askTitle: '사람 얼굴이 보이는 그림은 빼 주세요',
  ask: (_: string, n: number) => `AI 가 글자를 읽을 그림이 ${n}장입니다. 아직 보내지 않았습니다. 그림마다 넣기나 빼기를 고른 뒤 [확인하고 보내기]를 눌러 주세요. 뺀 그림은 보내지 않고 사진 후보로만 둡니다.`,
  noTool: '이 기기에서 얼굴 찾기를 쓸 수 없어 프로그램이 미리 빼 드리지 못했습니다. 모든 그림을 직접 봐 주세요.',
  image: '이 기기에서 열지 못한 그림이라 뺐습니다. 필요하면 JPG 로 저장해 올려 주세요.',
  count: (keep: number, drop: number, open: number) => `넣기 ${keep}장 · 빼기 ${drop}장${open ? ` · 아직 고르지 않은 그림 ${open}장` : ''}`,
  open: (at: readonly number[]) => `아직 고르지 않은 그림이 있습니다: ${at.map((n) => `${n}번`).join(' · ')}. 넣기나 빼기를 골라 주세요.`,
  one: (n: number) => `${n}. ${names[n - 1] ?? '그림'}`,
  zoom: (n: number) => `${n}번 그림 크게 보기: ${names[n - 1] ?? ''}`,
});

/** 그림 고르기를 준비하는 동안 · 보낸 뒤의 말 */
export const PICTURE_SEND_TEXT = {
  looking: (n: number, of: number) => `보내기 전에 그림을 보여 드리려고 준비하는 중입니다(${of}장 가운데 ${n}장).`,
  /** 문에서 빠진 그림(뺀 것 · 얼굴이 있는 것 · 열지 못한 것) */
  left: (n: number, over = 0) => `그림 ${n}장은 보내지 않았습니다${over ? `(한 번에 보낼 수 있는 수를 넘어 보여 드리지 못한 ${over}장 포함)` : ''}. 그 그림에만 있던 날짜 · 시간 · 장소는 직접 넣어 주세요.`,
  /** 보낼 그림도 글도 없음 */
  none: '그림을 모두 빼서 보낼 것이 없습니다. 넣을 그림을 고르거나, 필요한 내용을 직접 적어 주세요.',
  faces: '올린 그림에서 사람 얼굴을 찾아 보내지 않았습니다. 필요한 내용을 직접 적어 주세요. 사람이 없는데 잘못 찾은 것이면 글자가 있는 곳만 잘라 다시 올려 주세요.',
} as const;

export interface PagePicture {
  jpeg: Uint8Array;
  /** 그림 크기(px) */
  width: number;
  height: number;
  /** 쪽 크기(pt) */
  w: number;
  h: number;
}

/** 쪽 그림(JPEG)들로 PDF 한 벌을 새로 쓴다. 원본의 바이트는 하나도 옮기지 않는다 — 뺀 쪽의 사진이 파일 속에 남지 않는다 */
export function pdfOfPictures(pages: readonly PagePicture[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const at: number[] = [];
  let len = 0;
  const push = (b: string | Uint8Array): void => {
    const v = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(v);
    len += v.length;
  };
  const obj = (n: number, ...body: (string | Uint8Array)[]): void => {
    at[n] = len;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push('\nendobj\n');
  };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const draw = `q ${p.w.toFixed(2)} 0 0 ${p.h.toFixed(2)} 0 0 cm /P Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w.toFixed(2)} ${p.h.toFixed(2)}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream');
  });
  const size = 3 + pages.length * 3;
  const xref = len;
  push(`xref\n0 ${size}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
