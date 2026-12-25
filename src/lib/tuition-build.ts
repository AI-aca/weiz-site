/** 교습비 자료를 빌드 때 읽는다(방문자 화면 · 바닥글 링크). 고르는 규칙은 ./tuition.ts */
import { getCentersSource } from './centers';
import { getSupabase } from './supabase';
import { pickTuition, tuitionRows, type Tuition, type TuitionRow } from './tuition';

let cache: Promise<TuitionRow[] | null> | undefined;

/** 빌드 한 번에 한 번만 조회한다. */
function load(): Promise<TuitionRow[] | null> {
  cache ??= (async () => {
    const supabase = getSupabase();
    if (!supabase) return null;
    const res = await supabase.from('center_tuition').select('center_id,as_of,rows');
    return tuitionRows(res, (await getCentersSource()) === 'supabase');
  })();
  return cache;
}

export async function centerTuition(centerId: string): Promise<Tuition | null> {
  return pickTuition(centerId, await load());
}
