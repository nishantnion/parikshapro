// Hindi is switched off across the app for now — everything runs in English.
//
// The machinery behind it still works: papers can be generated bilingually,
// and a finished paper can be translated on demand (the backend's
// /exams/attempts/:id/translate endpoint and the translateToHindi helper).
// Only the controls that expose it are hidden. Flip this to true to bring the
// language selectors and the Hindi review toggle back.
export const MULTI_LANGUAGE = false;
