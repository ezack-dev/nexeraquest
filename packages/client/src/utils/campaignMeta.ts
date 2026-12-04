export const CAMPAIGN_CATEGORY_OPTIONS = [
  { id: 'COMMUNITY', label: 'Community' },
  { id: 'SOCIAL', label: 'Social' },
  { id: 'GROWTH', label: 'Growth' },
  { id: 'CREATIVE', label: 'Creative' },
  { id: 'TESTING', label: 'Testnet' },
] as const;

export const PROOF_TYPE_OPTIONS = [
  { id: 'AUTOMATIC_MEMBERSHIP', label: 'Auto Bot Check', shortLabel: 'Telegram Auto', hint: 'Instant Telegram check' },
  { id: 'LINK_SUBMISSION', label: 'Post / Action URL', shortLabel: 'Link Proof', hint: 'Verify tweet or link' },
  { id: 'SCREENSHOT_UPLOAD', label: 'Screenshot Proof', shortLabel: 'Screenshot', hint: 'Visual submission' },
  { id: 'TEXT_RESPONSE', label: 'Written Report', shortLabel: 'Feedback', hint: 'Detailed text review' },
] as const;

const CATEGORY_LABEL_MAP: Record<string, string> = {
  COMMUNITY: 'Community',
  SOCIAL: 'Social',
  GROWTH: 'Growth',
  CREATIVE: 'Creative',
  TESTING: 'Testnet',
};

const PROOF_SHORT_LABEL_MAP: Record<string, string> = {
  AUTOMATIC_MEMBERSHIP: 'Telegram Verify',
  LINK_SUBMISSION: 'Link Proof',
  SCREENSHOT_UPLOAD: 'Screenshot',
  TEXT_RESPONSE: 'Feedback',
};

export function parseCategories(raw?: string | null): string[] {
  const parts = (raw || '')
    .split(',')
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : ['COMMUNITY'];
}

export function parseProofTypes(raw?: string | null): string[] {
  const parts = (raw || '')
    .split(',')
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  return parts.length > 0 ? Array.from(new Set(parts)) : ['AUTOMATIC_MEMBERSHIP'];
}

export function getCategoryLabel(cat: string): string {
  const key = cat.trim().toUpperCase();
  return CATEGORY_LABEL_MAP[key] || cat.toLowerCase();
}

export function formatCategoryList(raw?: string | null): string {
  return parseCategories(raw).map(getCategoryLabel).join(' · ');
}

export function getProofShortLabel(proofType: string): string {
  const key = proofType.trim().toUpperCase();
  return PROOF_SHORT_LABEL_MAP[key] || proofType;
}

export function formatProofMethodList(raw?: string | null): string {
  return parseProofTypes(raw).map(getProofShortLabel).join(' · ');
}
