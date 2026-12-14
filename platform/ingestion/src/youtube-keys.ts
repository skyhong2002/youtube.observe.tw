/**
 * The single source of truth for the YouTube Data API key pool.
 *
 * Runtime services receive the same `YOUTUBE_API_KEYS` value from the shared
 * Swarm secret. `YOUTUBE_API_KEY` remains a backwards-compatible first slot
 * for one-key local deployments and old operator commands.
 */
export class YoutubeApiKeyPool {
  readonly keys: readonly string[];

  constructor(values: Iterable<string | undefined>) {
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const value of values) {
      const key = value?.trim() ?? '';
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    if (keys.length > 20) throw new Error('Too many YouTube API keys');
    this.keys = Object.freeze(keys);
  }
}

/** Read the canonical pool without ever logging or returning configuration text. */
export function youtubeApiKeyPool(env: NodeJS.ProcessEnv): YoutubeApiKeyPool {
  return new YoutubeApiKeyPool([
    env.YOUTUBE_API_KEY,
    ...(env.YOUTUBE_API_KEYS ?? '').split(','),
  ]);
}

/** Convenience for clients that only need the immutable key list. */
export function youtubeApiKeys(env: NodeJS.ProcessEnv): readonly string[] {
  return youtubeApiKeyPool(env).keys;
}
