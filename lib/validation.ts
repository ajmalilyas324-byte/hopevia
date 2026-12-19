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
): { value: CampaignInput } | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const title = typeof r.title === "string" ? r.title.trim() : "";
  const categorySlug = typeof r.categorySlug === "string" ? r.categorySlug.trim() : "";
  const goalAmount = typeof r.goalAmount === "number" ? r.goalAmount : NaN; // number-only, no string coercion (Loop 40)
  const endDateRaw = typeof r.endDate === "string" ? r.endDate.trim() : "";
  const story = typeof r.story === "string" ? r.story.trim() : "";
  const imageUrl =
    typeof r.imageUrl === "string" && r.imageUrl.trim() ? r.imageUrl.trim() : null;

  if (title.length < 5 || title.length > 120)
    errors.push("Title must be between 5 and 120 characters.");
  if (!categoryBySlug(categorySlug)) errors.push("Please choose a category.");
  if (!Number.isFinite(goalAmount) || goalAmount < 10)
    errors.push("Goal amount must be at least $10.");
  if (goalAmount > 10_000_000) errors.push("Goal amount is too large (max $10,000,000).");
  if (story.length < 40)
    errors.push("Story must be at least 40 characters — who is this for, and how will the money be used?");
  if (story.length > 10_000) errors.push("Story is too long (max 10,000 characters).");
  if (imageUrl && imageUrl.length > 2048)
    errors.push("Image URL is too long (max 2,048 characters).");
  if (imageUrl && !/^https?:\/\/\S+$/.test(imageUrl))
    errors.push("Image URL must start with http:// or https://.");

  let endDate = "";
  if (!endDateRaw) {
    errors.push("Please choose an end date.");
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
      errors.push("End date is not a valid date.");
    } else {
      // A plain date (YYYY-MM-DD) means end of that day, UTC.
      endDate = dateOnly ? `${endDateRaw}T23:59:59.000Z` : parsed.toISOString();
      if (new Date(endDate).getTime() > Date.now() + 2 * 365 * 86_400_000)
        errors.push("End date is too far away (max 2 years).");
      if (opts.forSubmission && new Date(endDate).getTime() <= Date.now())
        errors.push("End date must be in the future when you submit for review.");
    }
  }

  if (errors.length) return { errors };
  return {
    value: {
      title, categorySlug, goalAmount: Math.round(goalAmount * 100) / 100,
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
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower))
    return "That password is too common. Please choose a stronger password.";
  const mail = email.trim().toLowerCase();
  if (mail && (lower === mail || lower === mail.split("@")[0]))
    return "Password cannot be the same as your email address.";
  return null;
}

export function validateAuthInput(raw: unknown, needName: boolean):
  | { value: { name: string; email: string; password: string } }
  | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const name = typeof r.name === "string" ? r.name.trim() : "";
  const email = typeof r.email === "string" ? r.email.trim().toLowerCase() : "";
  const password = typeof r.password === "string" ? r.password : "";
  if (needName && name.length < 2) errors.push("Please enter your name.");
  if (name.length > 80) errors.push("Name is too long (max 80 characters).");
  if (email.length > 254) errors.push("Email address is too long.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    errors.push("Please enter a valid email address.");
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
  const title = typeof r.title === "string" ? r.title.trim() : "";
  const body = typeof r.body === "string" ? r.body.trim() : "";
  const errors: string[] = [];
  if (title.length < 3 || title.length > 120)
    errors.push("Update title must be between 3 and 120 characters.");
  if (body.length < 10)
    errors.push("Update text must be at least 10 characters — tell supporters what changed.");
  if (body.length > 5000) errors.push("Update text is too long (max 5,000 characters).");
  if (errors.length) return { errors };
  return { value: { title, body } };
}

export const slugify = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) ||
  "campaign";

/** Profile display name (Settings page + admin rename guard). Week 4. */
export function validateProfileName(raw: unknown):
  | { value: { name: string } } | { errors: string[] } {
  const r = (raw ?? {}) as Record<string, unknown>;
  // Collapse whitespace/control characters; React escapes the text on
  // render, so no HTML stripping is needed (or wanted) here.
  const name = typeof r.name === "string"
    ? r.name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()
    : "";
  const errors: string[] = [];
  if (name.length < 2) errors.push("Please enter your name (at least 2 characters).");
  if (name.length > 80) errors.push("Name is too long (max 80 characters).");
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
