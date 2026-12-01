/** Explicit provider policy for video rendering. Credit exhaustion always activates a configured backup. */
export type VideoProvider = 'fal' | 'deapi' | 'auto' | 'veo';

export function parseVideoProvider(value: unknown): VideoProvider {
  const provider = String(value || 'fal').trim().toLowerCase();
  if (provider === 'fal' || provider === 'deapi' || provider === 'auto' || provider === 'veo') return provider;
  throw new Error('VIDEO_PROVIDER must be veo, fal, deapi, or auto.');
}

/** Veo 3.1 Fast on fal.ai: real-looking actors with native, lip-synced dialogue audio. */
export function isVeoProvider(provider: VideoProvider): boolean {
  return provider === 'veo';
}

export function isFalCreditExhaustion(error: unknown): boolean {
  const message = String((error as any)?.message || error || '');
  return /fal(?:\.ai)?[^\n]*(?:credit|balance|locked|insufficient)|(?:exhausted|insufficient)[^\n]*(?:fal(?:\.ai)?|video credits?|balance)|user is locked/i.test(message);
}

export function shouldFallbackToDeapi(provider: VideoProvider, error?: unknown): boolean {
  return provider === 'auto' || ((provider === 'fal' || provider === 'veo') && isFalCreditExhaustion(error));
}

/** Veo directs its own cuts from one prompt, so Kling multi-shot is only used by the fal/auto engines. */
export function shouldAttemptKlingMultiShot(provider: VideoProvider, hasFalKey: boolean, shotCount: number): boolean {
  return provider !== 'deapi' && provider !== 'veo' && hasFalKey && shotCount > 0;
}

export function requiresKlingMultiShot(provider: VideoProvider, shotCount: number): boolean {
  return provider !== 'deapi' && provider !== 'veo' && shotCount > 0;
}
