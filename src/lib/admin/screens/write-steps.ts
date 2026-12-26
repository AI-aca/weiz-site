/**
 * 글 만들기 화면의 걸음 목록과 틀 이름(센터 이모저모 포함). 자료로 만들기(./make-from.ts)도 같은 걸음을 보인다.
 * 따로 둔 까닭(2026-12-27): 자료로 만들기가 걸음 이름만 쓰려고 글 만들기 화면 전체(./write.ts)를 처음부터 받았다.
 */
import { TEMPLATES, type TemplateDef } from '../../post-template';
import type { TemplateCode } from '../../posts';
import { aiTemplate } from '../ai-write';
import { DIRECT_STORY_CATEGORY } from '../editor/template-pick';
import { ACTION_LABEL } from '../review';

/**
 * 센터 이모저모(원장님 요구 2026-12-16): 틀이 없는 분류 글이지만 이 화면에서는 틀처럼 고르고 AI(사진 + 한 줄 메모)로 만든다.
 * 이 값은 화면에서만 쓴다 — DB 에는 template null · 분류 센터 이모저모로 저장한다(posts_template_check 가 새 틀 값을 받지 않는다).
 * 서버 AI 틀 이름도 같은 값(supabase/functions/ai-write handler.ts center_misc).
 */
export const MISC = 'center_misc' as const;
export type WTemplate = TemplateCode | typeof MISC;
export const isMisc = (t: unknown): t is typeof MISC => t === MISC;
/** 이모저모의 틀 정의 꼴(자료 칸 없음 — 제목 · 요약 · 본문 · 사진) */
export const MISC_DEF: Omit<TemplateDef, 'code'> = { label: DIRECT_STORY_CATEGORY, type: 'story', categoryLabel: DIRECT_STORY_CATEGORY, data: 'none', fields: [] };
/** 틀 정의(이모저모 포함) */
export const tplDef = (t: WTemplate): Omit<TemplateDef, 'code'> => (isMisc(t) ? MISC_DEF : TEMPLATES[t]);
/** DB 에 넣는 틀 값(이모저모는 null) */
export const dbTemplate = (t: WTemplate | null): TemplateCode | null => (isMisc(t) ? null : t);
/** 만들기 걸음이 있는 틀(AI 를 붙인 틀 · 이모저모) */
export const hasMake = (t: WTemplate | null): boolean => isMisc(t) || aiTemplate(t);
export type StepKey = 'pick' | 'info' | 'make' | 'preview' | 'request';

export interface StepDef {
  key: StepKey;
  label: string;
}

/** 걸음 목록. 마지막 걸음 이름은 역할마다(운영실: 확인 요청, 원장님: 공개 — 원장님은 바로 공개할 수 있다). AI 를 붙인 틀은 "만들기" 걸음이 더해진다. */
export function stepsFor(isOwner: boolean, template: WTemplate | null = null): StepDef[] {
  return [
    { key: 'pick', label: '틀 고르기' },
    { key: 'info', label: '주요 정보' },
    ...(hasMake(template) ? [{ key: 'make' as const, label: '만들기' }] : []),
    { key: 'preview', label: '미리보기' },
    { key: 'request', label: isOwner ? ACTION_LABEL.publish : ACTION_LABEL.request },
  ];
}
