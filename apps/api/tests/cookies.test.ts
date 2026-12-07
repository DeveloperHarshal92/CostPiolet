import { describe, it, expect } from 'vitest';
import { parseCookies } from '../src/lib/cookies.js';

describe('Zero-Dependency Cookie Parser', () => {
  it('returns an empty object for undefined or empty cookie header', () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
    expect(parseCookies('   ')).toEqual({});
  });

  it('parses multiple cookies and preserves "=" characters in values', () => {
    const header = 'cp_refresh=abc123==; theme=light; token=val=with=equals';
    expect(parseCookies(header)).toEqual({
      cp_refresh: 'abc123==',
      theme: 'light',
      token: 'val=with=equals',
    });
  });

  it('handles URL-encoded and quoted values without throwing on malformed percent encodings', () => {
    const header = 'encoded=%2Fapi%2Fv1; quoted="hello%20world"; malformed=%E0%A4%A; invalidEntry';
    expect(parseCookies(header)).toEqual({
      encoded: '/api/v1',
      quoted: 'hello world',
      malformed: '%E0%A4%A',
    });
  });
});
