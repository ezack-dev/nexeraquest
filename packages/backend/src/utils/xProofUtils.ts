const RESERVED_X_SEGMENTS = new Set([
  'home',
  'explore',
  'notifications',
  'messages',
  'i',
  'intent',
  'search',
  'settings',
  'compose',
  'tos',
  'privacy',
  'hashtag',
  'share',
]);

const VALID_X_HANDLE_REGEX = /^[a-z0-9_]{1,15}$/;
const VALID_TWEET_ID_REGEX = /^\d{5,25}$/;

export function isXHostname(rawUrl?: string | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^(www\.|mobile\.)/, '');
    return host === 'x.com' || host === 'twitter.com';
  } catch {
    return false;
  }
}

export function isXQuest(campaign: { taskType?: string | null; externalUrl?: string | null }): boolean {
  if (campaign.taskType === 'TWITTER_FOLLOW') return true;
  return isXHostname(campaign.externalUrl);
}

/**
 * Normalizes an @handle or https://x.com/<handle> profile URL to lowercase handle without @.
 * Returns null if invalid or reserved.
 */
export function normalizeXHandle(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  if (candidate.startsWith('http://') || candidate.startsWith('https://')) {
    try {
      const parsed = new URL(candidate);
      const host = parsed.hostname.toLowerCase().replace(/^(www\.|mobile\.)/, '');
      if (host !== 'x.com' && host !== 'twitter.com') return null;
      const firstSegment = parsed.pathname.split('/').filter(Boolean)[0] || '';
      candidate = firstSegment;
    } catch {
      return null;
    }
  }

  candidate = candidate.replace(/^@+/, '').split(/[/?#]/)[0].trim().toLowerCase();
  if (!VALID_X_HANDLE_REGEX.test(candidate) || RESERVED_X_SEGMENTS.has(candidate)) {
    return null;
  }
  return candidate;
}

export type ParsedXProofResult =
  | {
      ok: true;
      canonicalUrl: string;
      authorHandle: string;
      kind: 'status' | 'profile';
      tweetId?: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates and canonicalizes an X/Twitter post or profile proof URL:
 * - Requires HTTPS and x.com or twitter.com host (rejects proxy domains & arbitrary sites)
 * - Strips query/tracking params (?s=20, ?t=...) and normalizes host -> x.com, handle -> lowercase
 * - Supports https://x.com/<handle>/status/<id> and https://x.com/<handle>
 */
export function parseAndCanonicalizeXProofUrl(rawUrl: string): ParsedXProofResult {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Please submit a valid https://x.com/... URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Proof link must start with https:// (for example https://x.com/your_handle/status/...).' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^(www\.|mobile\.)/, '');
  if (host !== 'x.com' && host !== 'twitter.com') {
    return { ok: false, error: 'This X quest requires an official x.com or twitter.com link.' };
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { ok: false, error: 'Submit your X post or profile link (e.g. https://x.com/your_handle/status/123456).' };
  }

  const handle = segments[0].replace(/^@+/, '').toLowerCase();
  if (!VALID_X_HANDLE_REGEX.test(handle) || RESERVED_X_SEGMENTS.has(handle)) {
    return { ok: false, error: 'Link must include your public X username (e.g. https://x.com/your_handle/status/...).' };
  }

  if (segments.length === 1) {
    return {
      ok: true,
      canonicalUrl: `https://x.com/${handle}`,
      authorHandle: handle,
      kind: 'profile',
    };
  }

  if ((segments[1] === 'status' || segments[1] === 'statuses') && segments[2] && VALID_TWEET_ID_REGEX.test(segments[2])) {
    const tweetId = segments[2];
    return {
      ok: true,
      canonicalUrl: `https://x.com/${handle}/status/${tweetId}`,
      authorHandle: handle,
      kind: 'status',
      tweetId,
    };
  }

  return {
    ok: false,
    error: 'Invalid X post link format. Expected https://x.com/your_handle/status/<post_id> or https://x.com/your_handle.',
  };
}

