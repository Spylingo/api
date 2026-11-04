/** Fixed server messages, by the key used in `translateError.ts`. */
export type SentenceKey =
  | "wrong"
  | "invalidCredentials"
  | "currentPasswordRequired"
  | "passwordUser"
  | "usernameUser"
  | "oldPasswordUser"
  | "passwordRoom"
  | "imageUserSize"
  | "imageUserType"
  | "arrayDifferent"
  | "sessionExpired"
  | "noPermission"
  | "internal";

/**
 * Validation templates from errors.ts. `{0}` / `{1}` are the slots of the
 * English template (field name or type / number or allowed characters);
 * `exists` and `notFound` are capitalised after filling.
 */
export type TemplateKey =
  | "required"
  | "maxLength"
  | "minLength"
  | "onlyNumbers"
  | "onlyChars"
  | "missingFields"
  | "mustBe"
  | "exists"
  | "notFound"
  | "incorrect"
  | "inUse"
  | "mustBeEmpty"
  | "blocked"
  | "typeStatusRequired"
  | "typeStatusNumber"
  | "idRequired"
  | "idNumber";

export type ErrorDictionary = {
  /** Field / entity names that fill the `{0}` slots; keys are lowercase English. */
  words: Record<string, string>;
  /** Type names for `mustBe`: number, string, boolean, array, date, numbers. */
  types: Record<string, string>;
  sentences: Record<SentenceKey, string>;
  templates: Record<TemplateKey, string>;
};
