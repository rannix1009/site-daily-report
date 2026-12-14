import type { PhotoEditorResult } from '@/components/photo/PhotoEditorModal';

export type { PhotoEditorResult };
export type PhotoEditorState = Omit<PhotoEditorResult, 'uri'>;
export type PhotoEditorStateMap = Record<string, PhotoEditorState>;
