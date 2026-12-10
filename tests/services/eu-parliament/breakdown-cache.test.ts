/** @fileoverview Byte accounting, eviction and owned values for fallback detail reads. */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BreakdownCache,
  breakdownCacheTtlMs,
} from '../../../src/services/eu-parliament/breakdown-cache.js';

describe('BreakdownCache', () => {
  it('charges UTF-8 payload and entry management, and evicts the oldest entry at the byte cap', () => {
    const cache = new BreakdownCache(531, z.string());
    cache.set('1', 'é', 0);
    cache.set('22', 'Δ', 1);
    expect(cache.retainedBytes).toBe(526);
    cache.set('3', 'green', 2);
    expect(cache.retainedBytes).toBe(529);
    expect(cache.get('1', 3)).toBeUndefined();
    expect(cache.get('22', 3)).toBe('Δ');
    expect(cache.get('3', 3)).toBe('green');
    cache.set('4', 'x'.repeat(600), 4);
    expect(cache.retainedBytes).toBe(529);
    expect(cache.get('4', 4)).toBeUndefined();
  });

  it('retains its own payload and removes expired bytes at the original expiration', () => {
    const cache = new BreakdownCache(512, z.array(z.string()));
    const value = ['PPE'];
    cache.set('1', value, 1);
    value.push('Renew');
    expect(cache.get('1', breakdownCacheTtlMs)).toEqual(['PPE']);
    expect(cache.retainedBytes).toBe(265);
    expect(cache.get('1', breakdownCacheTtlMs + 1)).toBeUndefined();
    expect(cache.retainedBytes).toBe(0);
  });
});
