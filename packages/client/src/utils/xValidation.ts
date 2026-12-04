const RESERVED_X_PATHS = new Set([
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

export function isXQuestCampaign(campaign: {
  taskType?: string | null;
  externalUrl?: string | null;
}): boolean {
  if (campaign.taskType === 'TWITTER_FOLLOW') return true;
  return isXHostname(campaign.externalUrl);
}

export function extractXAuthorFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^(www\.|mobile\.)/, '');
    if (host !== 'x.com' && host !== 'twitter.com') return null;
    const handle = (parsed.pathname.split('/').filter(Boolean)[0] || '').replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9_]{1,15}$/.test(handle) || RESERVED_X_PATHS.has(handle)) return null;
    return handle;
  } catch {
    return null;
  }
}
