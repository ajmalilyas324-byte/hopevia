import { categoryBySlug } from "./categories";

/**
 * Campaign + auth validation, shared by the browser form and the server
 * API so the rules can never drift apart. The server re-validates every
 * request — client validation is only for fast feedback.
 *
 * Draft rule: a draft must already satisfy the database checks
 * (title 5–120 chars, story ≥ 40 chars, goal > 0, category, end date set).
 * "End date in the future" is enforced at SUBMISSION time only, so a draft
 * can be saved and fixed later (research report 6.1; schema.sql note).
 */
/**
 * Loop 117: a campaign image URL is rendered on public pages, so only a
 * clean https URL may ever be stored or shown. http (mixed content),
 * credentials in the URL (user:pass@ — the password would be sent to
 * every visitor), and quote/bracket characters are all rejected.
 * Returns the URL when safe, otherwise null. Also used to sanitise
 * values already stored before this rule existed.
 */
export function safeImageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (!url || url.length > 2048 || /[\s"'<>`]/.test(url)) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password)
      return null;
  } catch {
    return null;
  }
  return url;
}

/**
 * Loop 139: invisible / bidi-control characters in user text.
 * Zero-width space, word joiner, BOM, soft hyphen, LRM/RLM and the
 * bidi embedding/override/isolate controls (U+202A–U+202E,
 * U+2066–U+2069) are stripped from every user-text field before it
 * is stored or rendered: they let a title/name look blank while
 * passing a length check, and U+202E renders the following text in
 * reverse order (spoofing). ZWNJ (U+200C) / ZWJ (U+200D) are real
 * letters in Urdu/Arabic script and emoji sequences, so they are
 * kept when they sit between two visible characters — but they
 * never count toward a minimum length, and edge/space-adjacent
 * joiners (joining nothing) are dropped.
 */
const INVISIBLE_CHARS =
  /[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

export function cleanVisibleText(value: string): string {
  // Loop 192: C0/C1 control characters (NUL, ESC, BEL, …) are stripped
  // from every user-text field too. Postgres text cannot store NUL at
  // all, so demo used to accept (201) what live rejected with a vague
  // database error; ESC sequences could also spoof logs/terminals.
  // Newline and tab survive here — story/message/body are multi-line;
  // single-line fields use cleanSingleLineText below.
  const stripped = value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "")
    .replace(INVISIBLE_CHARS, "");
  return stripped
    .replace(/[\u200c\u200d]+/g, (run, offset: number, whole: string) => {
      const before = whole[offset - 1];
      const after = whole[offset + run.length];
      return before && after && !/\s/.test(before) && !/\s/.test(after)
        ? run : "";
    })
    .trim();
}

/**
 * Loop 146: count characters the way a reader sees them — grapheme
 * clusters. JavaScript .length counts UTF-16 units (😀 = 2, a family
 * emoji = 11, e + combining accent = 2), so a 1-emoji title passed
 * the 5-character minimum while a 61-emoji title hit the 120 maximum.
 * Intl.Segmenter is in every modern browser and Node; the fallback
 * counts Unicode code points. Passwords deliberately do NOT use this
 * (their limit is about guessing strength, not visible characters).
 */
type SegmenterLike = {
  segment(s: string): Iterable<{ segment: string }>;
};
let segmenter: SegmenterLike | null | undefined;
export function charCount(value: string): number {
  if (segmenter === undefined) {
    const Seg = (Intl as unknown as {
      Segmenter?: new (locale: undefined, opts: { granularity: string }) =>
        SegmenterLike;
    }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: "grapheme" }) : null;
  }
  if (!segmenter) return [...value].length;
  let n = 0;
  for (const _part of segmenter.segment(value)) n++;
  return n;
}

/** Code points — what PostgreSQL char_length() counts. */
export function codePointLength(value: string): number {
  return [...value].length;
}

/**
 * Max-limit check for user text: graphemes are the promised limit,
 * with a storage ceiling of 8 code points per grapheme so a valid
 * value can never be rejected by the database char_length() caps in
 * schema.sql (which mirror these ceilings) and pathological
 * combining-mark piles stay bounded.
 */
export function exceedsCharLimit(value: string, max: number): boolean {
  return charCount(value) > max || codePointLength(value) > max * 8;
}

/** First `max` grapheme clusters (never splits an emoji/accent). */
export function truncateChars(value: string, max: number): string {
  if (charCount(value) <= max) return value;
  // Reuse the segmenter via a bounded walk.
  charCount(""); // ensures segmenter is initialised
  if (!segmenter) return [...value].slice(0, max).join("");
  let out = "", n = 0;
  for (const part of segmenter.segment(value)) {
    if (n >= max) break;
    out += part.segment; n++;
  }
  return out;
}

/**
 * Grapheme-safe truncation to a code-point budget (notification
 * title/body caps in the database count code points, and a long
 * emoji campaign title + rejection reason must never overflow them).
 */
export function truncateCodePoints(value: string, maxCodePoints: number): string {
  if (codePointLength(value) <= maxCodePoints) return value;
  charCount(""); // ensures segmenter is initialised
  const parts = segmenter
    ? [...segmenter.segment(value)].map((p) => p.segment)
    : [...value];
  let out = "", used = 0;
  for (const part of parts) {
    const len = codePointLength(part);
    if (used + len > maxCodePoints - 1) break; // room for the ellipsis
    out += part; used += len;
  }
  return out + "…";
}

/** Loop 192: single-line fields (titles, names, tagline) — control
 * characters AND line breaks become one space, so a title/name can
 * never break cards, notifications or admin lists onto two lines. */
export function cleanSingleLineText(value: string): string {
  return cleanVisibleText(value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " "))
    .replace(/\s+/g, " ").trim();
}

/** Length a reader can actually see: cleaned text, grapheme-counted. */
export function visibleLength(value: string): number {
  return charCount(cleanVisibleText(value));
}

export interface CampaignInput {
  title: string;
  categorySlug: string;
  goalAmount: number;
  endDate: string; // ISO date/datetime
  story: string;
  imageUrl: string | null;
}

export function validateCampaignInput(
  raw: unknown,
  opts: { forSubmission: boolean },
): { value: CampaignInput } |
    { errors: string[]; fieldErrors: Record<string, string> } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  // Loop 151: also key the FIRST error per field, so the form can put
  // aria-invalid + the message on the field itself and focus it,
  // instead of one joined sentence a screen reader cannot locate.
  const fieldErrors: Record<string, string> = {};
  const add = (field: string, msg: string) => {
    errors.push(msg);
    if (!fieldErrors[field]) fieldErrors[field] = msg;
  };
  // Loop 139: strip invisible/bidi characters, then measure what a
  // reader can see (min) against the stored text (max).
  const title = typeof r.title === "string" ? cleanSingleLineText(r.title) : "";
  // Loop 147: fold case like Discover does, so "Education" is accepted
  // the same way ?category=EDUCATION already was — one rule both sides.
  const categorySlug = typeof r.categorySlug === "string"
    ? r.categorySlug.trim().toLowerCase() : "";
  const goalAmount = typeof r.goalAmount === "number" ? r.goalAmount : NaN; // number-only, no string coercion (Loop 40)
  const endDateRaw = typeof r.endDate === "string" ? r.endDate.trim() : "";
  const story = typeof r.story === "string" ? cleanVisibleText(r.story) : "";
  const imageUrl =
    typeof r.imageUrl === "string" && r.imageUrl.trim() ? r.imageUrl.trim() : null;

  if (visibleLength(title) < 5 || exceedsCharLimit(title, 120))
    add("title", "Title must be between 5 and 120 characters.");
  if (!categoryBySlug(categorySlug)) add("categorySlug", "Please choose a category.");
  // Loop 197: a non-finite goal (raw JSON 1e999 parses to Infinity)
  // used to collect two contradictory errors at once ("at least $10"
  // AND "too large"). Finite check first, bounds only on real numbers.
  if (!Number.isFinite(goalAmount))
    add("goalAmount", "Goal amount is not a valid number.");
  else if (goalAmount < 10)
    add("goalAmount", "Goal amount must be at least $10.");
  else if (!Number.isInteger(goalAmount))
    add("goalAmount", "Goal amount must be whole dollars.");
  else if (goalAmount > 10_000_000)
    add("goalAmount", "Goal amount is too large (max $10,000,000).");
  if (visibleLength(story) < 40)
    add("story", "Story must be at least 40 characters — who is this for, and how will the money be used?");
  if (exceedsCharLimit(story, 10_000)) add("story", "Story is too long (max 10,000 characters).");
  // Loop 195: imageUrl present but not text (e.g. 123) used to be
  // silently dropped to null; null/absent still means "no image".
  if (r.imageUrl !== undefined && r.imageUrl !== null &&
      typeof r.imageUrl !== "string")
    add("imageUrl", "Image URL must be text.");
  if (imageUrl && imageUrl.length > 2048)
    add("imageUrl", "Image URL is too long (max 2,048 characters).");
  if (imageUrl && !safeImageUrl(imageUrl))
    add("imageUrl",
      "Image URL must be a clean https:// link (no http, no username/password in the link).",
    );

  let endDate = "";
  if (!endDateRaw) {
    add("endDate", "Please choose an end date.");
  } else {
    // Strict format + real calendar date (Loop 19): 2027-02-29 and
    // 2027/06/01 are rejected — JS Date silently rolls invalid dates
    // over (2027-02-29 -> Mar 1), so round-trip the y/m/d parts.
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDateRaw);
    const isoDateTime =
      /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/
        .exec(endDateRaw);
    const parts = dateOnly ?? isoDateTime;
    const parsed = parts ? new Date(endDateRaw) : null;
    const probe = parts
      ? new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])))
      : null;
    const realDate = !!parts && !!parsed && !!probe &&
      !Number.isNaN(parsed.getTime()) &&
      probe.getUTCFullYear() === Number(parts[1]) &&
      probe.getUTCMonth() + 1 === Number(parts[2]) &&
      probe.getUTCDate() === Number(parts[3]);
    if (!realDate || !parsed) {
      add("endDate", "End date is not a valid date.");
    } else {
      // A plain date (YYYY-MM-DD) means end of that day, UTC.
      endDate = dateOnly ? `${endDateRaw}T23:59:59.000Z` : parsed.toISOString();
      if (new Date(endDate).getTime() > Date.now() + 2 * 365 * 86_400_000)
        add("endDate", "End date is too far away (max 2 years).");
      if (opts.forSubmission && new Date(endDate).getTime() <= Date.now())
        add("endDate", "End date must be in the future when you submit for review.");
    }
  }

  if (errors.length) return { errors, fieldErrors };
  return {
    value: {
      title, categorySlug, goalAmount,
      endDate, story, imageUrl,
    },
  };
}

/** Common/weak passwords rejected at signup and password change
 * (second-Muse Loop 01). Login never checks this — existing accounts
 * with an old weak password must still be able to sign in. */
const COMMON_PASSWORDS = new Set([
  "password", "password123", "password1234", "qwerty123", "qwertyuiop",
  "12345678", "123456789", "1234567890", "letmein", "letmein123",
  "hopevia", "hopevia123", "welcome123", "changeme", "secret123",
  "iloveyou", "abc12345", "football", "monkey123", "dragon123",
  "sunshine", "princess",
]);
export function weakPasswordError(password: string, email = ""): string | null {
  if (password.length > 0 && password.trim().length === 0)
    return "Password cannot be only spaces. Please choose a stronger password.";
  // Loop 213: a space typed by accident at either end (mobile
  // keyboard/autofill) used to save silently — the user then could
  // not log in with the password they thought they set, and the
  // space also dodged the common-password check below. Say so
  // instead of trimming quietly.
  if (password !== password.trim())
    return "Password cannot start or end with a space. Please remove the space and try again.";
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower))
    return "That password is too common. Please choose a stronger password.";
  const mail = normalizeEmail(email);
  if (mail && (lower === mail || lower === mail.split("@")[0]))
    return "Password cannot be the same as your email address.";
  return null;
}


/**
 * Loop 138: reserved display names. A normal user must not be able to
 * call themselves "Anonymous" (breaks the anonymity label) or
 * "Hopevia Admin"/"Admin"/"Support" etc. (impersonates the site team
 * on every campaign/contribution). Normalised: case, extra spaces and
 * punctuation do not dodge it ("Hopevia  Admin", "hopevia-admin").
 * A real name that merely contains a word like "Admin" ("Admin Khan")
 * is allowed — only exact reserved labels, any "hopevia" mention, and
 * any "anonymous" word are blocked. Admins are exempted by callers.
 */
/** Fold a display name for comparison: case, accents, extra spaces and
 * punctuation do not make two names different ("Demo  Creator",
 * "demo-creator" and "Demo Creator" are the same label on the wall). */
export function normalizeDisplayName(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function isReservedDisplayName(name: string): boolean {
  const norm = normalizeDisplayName(name);
  if (!norm) return false;
  const exact = new Set(["anonymous", "admin", "administrator", "moderator",
    "support", "team", "staff", "official", "system", "supporter",
    "hopevia", "hopevia member", "verified",
    // Loop 161: the anonymised label of a deleted account — only the
    // delete flow may set it, never a user choosing a display name.
    "deleted user"]);
  if (exact.has(norm)) return true;
  const tokens = norm.split(" ");
  if (tokens.includes("anonymous")) return true;
  if (norm.replace(/ /g, "").includes("hopevia")) return true;
  return false;
}

/** Strict email shape for SIGNUP (Loop 144): clearly-impossible
 * addresses (a@b..com, .a@example.com, a@-example.com,
 * a@exam_ple.com, trailing dot, local-part over 64 chars) used to
 * create demo accounts that could never receive mail, while live
 * Supabase rejects them — demo and live must behave the same.
 * Unicode local-parts/domains stay allowed (international audience).
 * Login keeps the loose check so an existing account is never
 * locked out by a stricter rule added later. */
export function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  const parts = email.split("@");
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".") || local.includes(".."))
    return false;
  if (!/^[\p{L}\p{N}!#$%&'*+/=?^_`{|}~.-]+$/u.test(local)) return false;
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (label.startsWith("-") || label.endsWith("-")) return false;
    if (!/^[\p{L}\p{N}-]+$/u.test(label)) return false;
  }
  return true;
}

/** Loop 152/189: search text folded the same way on BOTH sides, so
 * punctuation stuck to a word ("maya," "(maya)" "maya's"), a hyphen
 * ("clean-water" for "clean water", and the reverse), a number comma
 * ("1000" finds "1,000 trees", "1,000" still does), accents ("cafe"
 * finds "Café") and composed/decomposed spellings of the same letter
 * (Loop 189) all match the plain spelling. Letters/digits of every
 * script (Urdu included) survive; everything else becomes a space. A
 * query of pure punctuation ("%", ".*") folds to no words. */
export function foldSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/(\d),(?=\d)/g, "$1")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Loop 189: one email, one identity. The same address typed with a
 * composed accent (café, U+00E9 — Windows) or a decomposed one
 * (cafe + U+0301 — Mac/iOS) looks identical but compared unequal, so
 * demo signup created two accounts for one address. NFC-fold before
 * lower-casing everywhere an email is parsed or compared. */
export function normalizeEmail(value: string): string {
  return value.trim().normalize("NFC").toLowerCase().normalize("NFC");
}

export function validateAuthInput(raw: unknown, needName: boolean):
  | { value: { name: string; email: string; password: string } }
  | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  // Loop 139: a name of only invisible characters is a blank name.
  const name = typeof r.name === "string" ? cleanSingleLineText(r.name) : "";
  const email = typeof r.email === "string" ? normalizeEmail(r.email) : "";
  const password = typeof r.password === "string" ? r.password : "";
  if (needName && visibleLength(name) < 2) errors.push("Please enter your name.");
  if (needName && isReservedDisplayName(name))
    errors.push("This name is reserved. Please use your own name.");
  if (exceedsCharLimit(name, 80)) errors.push("Name is too long (max 80 characters).");
  if (email.length > 254) errors.push("Email address is too long.");
  const emailOk = needName
    ? isValidEmail(email)
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  if (!emailOk) errors.push("Please enter a valid email address.");
  if (password.length < 8) errors.push("Password must be at least 8 characters.");
  if (password.length > 72) errors.push("Password is too long (max 72 characters).");
  if (needName) {
    const weak = weakPasswordError(password, email);
    if (weak) errors.push(weak);
  }
  if (errors.length) return { errors };
  return { value: { name, email, password } };
}

/** Campaign update (owner post): shared client + server rules. */
export function validateUpdateInput(raw: unknown):
  | { value: { title: string; body: string } } | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title = typeof r.title === "string" ? cleanSingleLineText(r.title) : "";
  const body = typeof r.body === "string" ? cleanVisibleText(r.body) : "";
  const errors: string[] = [];
  if (visibleLength(title) < 3 || exceedsCharLimit(title, 120))
    errors.push("Update title must be between 3 and 120 characters.");
  if (visibleLength(body) < 10)
    errors.push("Update text must be at least 10 characters — tell supporters what changed.");
  if (exceedsCharLimit(body, 5000)) errors.push("Update text is too long (max 5,000 characters).");
  if (errors.length) return { errors };
  return { value: { title, body } };
}

export const slugify = (title: string, fallback = "campaign") =>
  // NFKD + strip combining marks: "École" -> "ecole", not "cole"
  // (Loop 122). Non-Latin titles (e.g. Urdu) fall back to the
  // caller-supplied label so the share link still says something.
  title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 60).replace(/-+$/g, "") || fallback;

/** Profile display name (Settings page + admin rename guard). Week 4. */
export function validateProfileName(raw: unknown,
  opts: { allowReserved?: boolean } = {}):
  | { value: { name: string } } | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  // Collapse whitespace/control characters; React escapes the text on
  // render, so no HTML stripping is needed (or wanted) here.
  const name = typeof r.name === "string" ? cleanSingleLineText(r.name) : "";
  const errors: string[] = [];
  if (visibleLength(name) < 2) errors.push("Please enter your name (at least 2 characters).");
  if (exceedsCharLimit(name, 80)) errors.push("Name is too long (max 80 characters).");
  if (!opts.allowReserved && isReservedDisplayName(name))
    errors.push("This name is reserved. Please use your own name.");
  if (errors.length) return { errors };
  return { value: { name } };
}

/** Password change (Settings): current + new, new must differ. Week 4. */
export function validatePasswordChange(raw: unknown, email = ""):
  | { value: { currentPassword: string; newPassword: string } }
  | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const currentPassword = typeof r.currentPassword === "string" ? r.currentPassword : "";
  const newPassword = typeof r.newPassword === "string" ? r.newPassword : "";
  const confirmPassword = typeof r.confirmPassword === "string" ? r.confirmPassword : "";
  const errors: string[] = [];
  if (!currentPassword) errors.push("Please enter your current password.");
  if (newPassword.length < 8)
    errors.push("New password must be at least 8 characters.");
  if (newPassword.length > 72)
    errors.push("New password is too long (max 72 characters).");
  if (newPassword && newPassword === currentPassword)
    errors.push("New password must be different from your current password.");
  if (confirmPassword && confirmPassword !== newPassword)
    errors.push("New password and confirmation do not match.");
  if (newPassword) {
    const weak = weakPasswordError(newPassword, email);
    if (weak) errors.push(weak);
  }
  if (errors.length) return { errors };
  return { value: { currentPassword, newPassword } };
}
