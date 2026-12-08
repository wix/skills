// Wix Forms schema reads — the only file that touches a raw Form on this transport. Returns flat
// FormDto / FormFieldDto from ./types. The flattening rules live in ./forms-core (shared with the
// REST twin in templates/forms/rest/); this file is the transport only. Copy as-is; extend by
// adding functions.
//
// The reads go over `wixFetch` (the SDK's own authenticated fetch), NOT the `forms` module of
// @wix/forms: that generated module is 15 MB. Bundled server-side it pushes a Wix deploy past its
// size limit (HTTP 413 on release); bundled client-side every visitor downloads it. The
// submissions module (./submissions.ts) is 100 KB and stays on the SDK.
//
// The visitor token is enough, and the spec says otherwise. Every schema read is listed under
// the owner scope `SCOPE.FORMS.VIEW-FORM`, and returns 200 on an anonymous visitor: Wix grants
// implicit visitor access so a published site can render its own forms. Do NOT add a backend, a
// connector token, or auth.elevate to make a form load.
//
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/get-form.md
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/list-forms.md
// docs: https://dev.wix.com/docs/api-reference/crm/forms/form-schemas/about-form-fields.md
import { wixFetch } from "../sdk";
import { imgSrc } from "../media";
import { FORMS_NAMESPACE, applyRules, isClosed, otherText, otherValue, toForm, type Raw } from "./forms-core";
import type { FormDto } from "./types";

export { FORMS_NAMESPACE, applyRules, isClosed, otherText, otherValue };

class FormsReadError extends Error {
  constructor(path: string, public status: number) {
    super(`forms: GET ${path} failed (${status}).`);
  }
}

async function getJson(path: string): Promise<Raw> {
  const res = await wixFetch(path);
  if (!res.ok) throw new FormsReadError(path, res.status);
  return (await res.json()) as Raw;
}

/**
 * Read one form by id. Throws when the id is wrong or the form was deleted — a form that
 * cannot load is a setup problem, so fail loudly rather than rendering a hand-built fallback
 * that would drop real enquiries silently. A form the owner switched OFF still loads, with
 * `enabled: false` and the owner's `disabledMessage` — show that instead of the fields.
 */
export async function getForm(formId: string): Promise<FormDto> {
  // GET /form-schema-service/v4/forms/{formId} → { form }; 404 FORM_NOT_FOUND on a wrong id.
  const res = await getJson(`/form-schema-service/v4/forms/${encodeURIComponent(formId)}`);
  if (!res?.form) throw new Error(`forms: form "${formId}" not found.`);
  return toForm(res.form as Raw, imgSrc);
}

/**
 * Every form on the site, in the Wix Forms namespace. Use ONE call for several forms on a page
 * rather than a getForm each.
 *
 * Returns only ENABLED forms: the list call's `enabled` filter defaults to true
 * (ListFormsOptions in the v4 typings), so a form the owner disabled vanishes from the listing
 * rather than erroring. That is usually right for a public site; `getForm` still reads it.
 */
export async function listForms(): Promise<FormDto[]> {
  // GET /form-schema-service/v4/forms?namespace=… → { forms }; the namespace is required (400 without).
  const res = await getJson(`/form-schema-service/v4/forms?namespace=${encodeURIComponent(FORMS_NAMESPACE)}`);
  return ((res?.forms ?? []) as Raw[]).map((raw) => toForm(raw, imgSrc));
}
