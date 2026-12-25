/**
 * 교습비 안내 고치기(/admin/tuition/, 묶음 TU supabase/center-tuition.sql)의 순수 함수 · 글 · 저장. DOM 을 쓰지 않는다.
 * 원장님 표 규칙: 교습시간 칸 없음 · 징수단위는 모두 월(칸을 두지 않고 "월"로 보임) · 알파벳은 대문자 · 이름과 금액이 똑같은 줄은 알림 · 금액은 숫자와 쉼표.
 * 같은 규칙을 DB 트리거(center_tuition_guard)도 본다 — 고치면 둘을 함께 고친다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isTuitionMissing } from '../tuition.ts';
import { accessLostText } from './access.ts';
import { errorText } from './dom.ts';

/** [과정 이름, 금액] */
export type FeeRow = [course: string, fee: string];

export const MAX_ROWS = 100;
export const COURSE_MAX = 60;

export interface TuitionSaved {
  center_id: string;
  as_of: string | null;
  rows: FeeRow[];
  prev_as_of: string | null;
  prev_rows: FeeRow[] | null;
  updated_at: string;
}

/** review-ui.ts SITE_TEXT.later 와 같은 글(그 파일은 화면 코드라 단위 시험이 못 읽는다 — tuition-edit.test.ts 가 같은지 본다) */
export const LATER = '방문자 화면에는 사이트를 새로 올리면 바뀝니다(자동 반영을 켜 두면 몇 분 뒤).';

export const TUITION_TEXT = {
  intro: (center: string) => `${center} 교습비 표입니다. 방문자 화면 맨 아래 [교습비 등 안내]를 누르면 나옵니다. 교육청에 낸 값과 같아야 합니다.`,
  later: `저장해도 바로 바뀌지 않습니다. ${LATER}`,
  notReady: '고치는 기능은 아직 준비 중이라 지금은 보기만 됩니다. 아래는 지금 방문자 화면에 나오는 값입니다.',
  viewOnly: '고치기는 총괄 관리자만 합니다. 틀린 곳이 있으면 총괄 관리자에게 알려 주세요.',
  pickCenter: '위의 "센터 선택"에서 교습비를 볼 센터를 고르세요.',
  empty: '아직 넣은 교습비가 없습니다.',
  noDate: '기준일 없음',
  edit: '교습비 고치기',
  create: '교습비 넣기',
  revert: '바로 앞 값으로 되돌리기',
  asOf: '기준일',
  asOfHelp: '교육청에 낸 자료에 적힌 날짜입니다. 모르면 비워 두세요. 비우면 방문자 화면에 나오지 않습니다.',
  list: '과정과 금액',
  listHelp: '징수단위는 모두 "월"로 나옵니다. 금액은 160,000 또는 200,000~220,000처럼 적습니다. 쉼표는 저절로 넣고, 알파벳은 대문자로 바꿉니다.',
  add: '줄 더하기',
  full: `${MAX_ROWS}줄까지 넣을 수 있습니다.`,
  dropped: (n: number) => `${n}번째 줄을 뺐습니다.`,
  undrop: '되살리기',
  preview: '미리 보고 저장',
  cancel: '취소',
  leave: '저장하지 않은 내용이 있습니다. 닫으면 사라집니다. 닫을까요?',
  noChange: '바뀐 내용이 없습니다.',
  noRows: '과정을 한 줄 이상 넣으세요.',
  previewTitle: '저장하기 전 미리보기',
  revertTitle: '되돌리기 전 미리보기',
  save: '저장',
  revertDo: '되돌리기',
  saved: `교습비를 저장했습니다. ${LATER}`,
  reverted: `교습비를 바로 앞 값으로 되돌렸습니다. ${LATER}`,
  conflict: '그 사이 다른 곳에서 먼저 고쳤습니다. 화면을 새로 고침한 뒤 지금 값을 보고 다시 고치세요.',
  plain: '이 센터는 교습비 화면이 아직 없어 표만 보입니다. 저장하고 사이트를 새로 올리면 화면이 생깁니다.',
} as const;

/** 앞뒤 · 겹친 빈칸을 줄이고 알파벳을 대문자로 */
export function tidyCourse(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/[a-z]+/g, (s) => s.toUpperCase());
}

/** "200000 - 220000원" → "200,000~220,000". 숫자로 읽을 수 없으면 앞뒤 빈칸만 뺀 글자 그대로(오류로 알린다) */
export function tidyFee(text: string): string {
  const raw = text.trim();
  const parts = raw.replace(/[\s원]/g, '').split(/[~∼〜～–—-]/);
  if (parts.length > 2 || !parts.every((p) => /^\d+$/.test(p) || /^\d{1,3}(,\d{3})+$/.test(p))) return raw;
  return parts.map((p) => Number(p.replaceAll(',', '')).toLocaleString('en-US')).join('~');
}

const AMOUNT = /^[1-9]\d{0,2}(,\d{3}){1,2}(~[1-9]\d{0,2}(,\d{3}){1,2})?$/;
const won = (s: string) => Number(s.replaceAll(',', ''));

export function courseProblem(course: string): string | null {
  if (!course) return '과정 이름을 적으세요.';
  return course.length > COURSE_MAX ? `과정 이름은 ${COURSE_MAX}자까지 적을 수 있습니다.` : null;
}

export function feeProblem(fee: string): string | null {
  if (!fee) return '금액을 적으세요.';
  if (!AMOUNT.test(fee)) return '금액은 160,000 또는 200,000~220,000처럼 원 단위 숫자로 적으세요.';
  const [low, high] = fee.split('~');
  return high !== undefined && won(low) >= won(high) ? '금액 범위는 앞이 뒤보다 작아야 합니다.' : null;
}

export interface RowProblem {
  at: number;
  field: 'course' | 'fee';
  text: string;
}

/** 다듬은 줄의 문제: 빈 칸 · 금액 꼴 · 이름과 금액이 똑같은 줄(뒤에 나온 줄에 앞 줄 번호를 알린다) */
export function rowProblems(rows: readonly FeeRow[]): RowProblem[] {
  const out: RowProblem[] = [];
  const first = new Map<string, number>();
  rows.forEach(([course, fee], at) => {
    const c = courseProblem(course);
    const f = feeProblem(fee);
    if (c) out.push({ at, field: 'course', text: c });
    if (f) out.push({ at, field: 'fee', text: f });
    if (c || f) return;
    const key = JSON.stringify([course, fee]);
    const same = first.get(key);
    if (same === undefined) first.set(key, at);
    else out.push({ at, field: 'course', text: `${same + 1}번째 줄과 과정 이름과 금액이 똑같습니다. 한 줄을 빼거나 고치세요.` });
  });
  return out;
}

export interface TuitionValue {
  asOf: string | null;
  rows: FeeRow[];
}

export const sameValue = (a: TuitionValue, b: TuitionValue): boolean => a.asOf === b.asOf && JSON.stringify(a.rows) === JSON.stringify(b.rows);

/** 미리보기 창의 바뀐 것 한 줄: "더한 줄 1 · 뺀 줄 2 · 차례 바뀜 · 기준일 바뀜"(금액만 고친 줄은 더한 줄 1 · 뺀 줄 1) */
export function changeText(before: TuitionValue, after: TuitionValue): string {
  const keys = (v: TuitionValue) => v.rows.map((r) => JSON.stringify(r));
  const a = keys(before);
  const b = keys(after);
  const plus = b.filter((k) => !a.includes(k)).length;
  const minus = a.filter((k) => !b.includes(k)).length;
  const changed = Math.min(plus, minus);
  const kept = (x: string[], y: string[]) => x.filter((k) => y.includes(k)).join();
  return [
    changed && `고친 줄 ${changed}`,
    plus - changed && `더한 줄 ${plus - changed}`,
    minus - changed && `뺀 줄 ${minus - changed}`,
    kept(a, b) !== kept(b, a) && '차례 바뀜',
    before.asOf !== after.asOf && '기준일 바뀜',
  ]
    .filter(Boolean)
    .join(' · ');
}

export type LoadResult = { kind: 'ok'; row: TuitionSaved | null } | { kind: 'missing' } | { kind: 'error'; error: { message?: string; code?: string } };

/** 바로 앞 판 · 고친 시각까지는 함수 center_tuition_private 로만 읽는다(그 센터를 관리하는 사람만). 함수가 없으면 묶음 TU 적용 전이다 */
export async function loadTuition(supabase: SupabaseClient, centerId: string): Promise<LoadResult> {
  const { data, error } = await supabase.rpc('center_tuition_private', { p_center: centerId }).maybeSingle();
  if (isTuitionMissing(error) || error?.code === 'PGRST202') return { kind: 'missing' };
  if (error) return { kind: 'error', error };
  return { kind: 'ok', row: data as TuitionSaved | null };
}

/**
 * 저장: 읽은 고친 시각을 함께 보내, 그 뒤 다른 곳에서 고쳤으면 DB 가 거절한다(PT409). 못 했으면 까닭 글, 했으면 null.
 * 겹쳤다는 답이면 지금 값을 읽어, 넣으려던 값과 같으면 된 것으로 본다(저장은 됐는데 답만 끊겨 다시 누른 때 — PR 387 채점).
 */
export async function saveTuition(supabase: SupabaseClient, centerId: string, base: TuitionSaved | null, value: TuitionValue): Promise<string | null> {
  const body = { as_of: value.asOf, rows: value.rows };
  const table = supabase.from('center_tuition');
  const { data, error } = base
    ? await table.update({ ...body, updated_at: base.updated_at }).eq('center_id', centerId).select('center_id')
    : await table.insert({ center_id: centerId, ...body }).select('center_id');
  if (error && error.code !== '23505' && error.code !== 'PT409') return errorText(error);
  if (!error && data?.length) return null;
  const now = await loadTuition(supabase, centerId);
  return now.kind === 'ok' && now.row && sameValue({ asOf: now.row.as_of, rows: now.row.rows }, value) ? null : ((await accessLostText(supabase, centerId)) ?? TUITION_TEXT.conflict);
}
