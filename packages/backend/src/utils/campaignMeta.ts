export const ALLOWED_CAMPAIGN_CATEGORIES = [
  'COMMUNITY',
  'SOCIAL',
  'GROWTH',
  'CREATIVE',
  'TESTING',
] as const;

export const ALLOWED_PROOF_TYPES = [
  'AUTOMATIC_MEMBERSHIP',
  'LINK_SUBMISSION',
  'SCREENSHOT_UPLOAD',
  'TEXT_RESPONSE',
] as const;

export type CampaignCategory = (typeof ALLOWED_CAMPAIGN_CATEGORIES)[number];
export type ProofType = (typeof ALLOWED_PROOF_TYPES)[number];

/**
 * Parses either a comma-separated string or string array against an allowlist.
 * Returns { ok: true, values } or { ok: false, invalidToken }.
 */
export function parseAndValidateMultiEnum<T extends string>(
  raw: string | string[] | undefined,
  allowed: readonly T[],
  fallback: readonly T[]
): { ok: true; values: T[] } | { ok: false; invalidToken: string } {
  if (raw === undefined) {
    return { ok: true, values: [...fallback] };
  }

  const tokens = (Array.isArray(raw) ? raw : raw.split(','))
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { ok: true, values: [...fallback] };
  }

  const allowedSet = new Set<string>(allowed);
  const deduped: T[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    if (!allowedSet.has(token)) {
      return { ok: false, invalidToken: token };
    }
    if (!seen.has(token)) {
      seen.add(token);
      deduped.push(token as T);
    }
  }

  return { ok: true, values: deduped };
}

export function parseProofTypes(raw?: string | null): ProofType[] {
  const allowedSet = new Set<string>(ALLOWED_PROOF_TYPES);
  const tokens = (raw || '')
    .split(',')
    .map((t) => t.trim().toUpperCase())
    .filter((t): t is ProofType => allowedSet.has(t));

  return tokens.length > 0 ? Array.from(new Set(tokens)) : ['AUTOMATIC_MEMBERSHIP'];
}
