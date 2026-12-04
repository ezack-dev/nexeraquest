export interface XBioCheckResult {
  checked: boolean;
  matched: boolean;
  reason?: string;
}

export class XVerificationService {
  /**
   * Checks a public X profile bio using the free public FxTwitter JSON endpoint
   * without requiring a paid X API key.
   */
  static async verifyBioContainsCode(xHandle: string, expectedCode: string): Promise<XBioCheckResult> {
    const cleanHandle = xHandle.trim().replace(/^@+/, '').toLowerCase();
    const cleanCode = expectedCode.trim().toLowerCase();
    if (!cleanHandle || !cleanCode) {
      return { checked: false, matched: false, reason: 'Missing X handle or verification code.' };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(
          `https://api.fxtwitter.com/${encodeURIComponent(cleanHandle)}`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': 'NexeraQuest/1.0 (+https://nexeraquest.onrender.com)',
            },
            signal: controller.signal,
          }
        );

        if (response.status === 404) {
          return {
            checked: true,
            matched: false,
            reason: `Public X profile @${cleanHandle} was not found.`,
          };
        }

        if (!response.ok) {
          return {
            checked: false,
            matched: false,
            reason: `Public X lookup returned HTTP ${response.status}. Admins can still review manually.`,
          };
        }

        const data = (await response.json()) as {
          user?: {
            description?: string;
          };
        };
        const bio = (data?.user?.description || '').toLowerCase();
        return {
          checked: true,
          matched: bio.includes(cleanCode),
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err: any) {
      return {
        checked: false,
        matched: false,
        reason:
          err?.name === 'AbortError'
            ? 'X profile lookup timed out. Please try again in a moment.'
            : 'Could not reach public X profile service right now. Admins can still verify manually.',
      };
    }
  }
}
