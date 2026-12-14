import { describe, expect, it } from 'vitest';
import { YoutubeApiKeyPool, youtubeApiKeyPool, youtubeApiKeys } from '../src/youtube-keys.js';

describe('YouTube API key pool', () => {
  it('combines the legacy slot and canonical pool without duplicates or blanks', () => {
    expect([...youtubeApiKeys({ YOUTUBE_API_KEY: ' key-a ', YOUTUBE_API_KEYS: 'key-b,key-a,, key-c ' })]).toEqual(['key-a', 'key-b', 'key-c']);
  });

  it('keeps the configured order and exposes an immutable list', () => {
    const pool = youtubeApiKeyPool({ YOUTUBE_API_KEYS: 'a,b' });
    expect(pool).toBeInstanceOf(YoutubeApiKeyPool);
    expect(pool.keys).toEqual(['a', 'b']);
    expect(() => (pool.keys as string[]).push('c')).toThrow();
  });

  it('fails closed when the pool is unreasonably large', () => {
    expect(() => new YoutubeApiKeyPool(Array.from({ length: 21 }, (_, i) => `key-${i}`))).toThrow('Too many');
  });
});
