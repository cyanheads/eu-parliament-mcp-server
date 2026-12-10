/**
 * @fileoverview Byte-budgeted, short-lived storage for completed breakdown detail reads.
 * @module services/eu-parliament/breakdown-cache
 */
import { Buffer } from 'node:buffer';
import type { z } from 'zod';

/** Fallback details expire five minutes after acquisition. */
export const breakdownCacheTtlMs = 5 * 60_000;

/** Keeps only completed values, budgeting owned payload, key and entry metadata bytes. */
export class BreakdownCache<T> {
  private readonly entries = new Map<
    string,
    { bytes: Buffer; expiresAt: number; sizeBytes: number }
  >();
  private readonly maxBytes: number;
  private readonly schema: z.ZodType<T>;
  private sizeBytes = 0;

  constructor(maxBytes: number, schema: z.ZodType<T>) {
    this.maxBytes = maxBytes;
    this.schema = schema;
  }

  /** Size charged against the cap, including a conservative allowance for per-entry metadata. */
  get retainedBytes(): number {
    return this.sizeBytes;
  }

  /** Reads an unexpired value. */
  get(key: string, now: number): T | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return;
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      this.sizeBytes -= entry.sizeBytes;
      return;
    }
    return this.schema.parse(JSON.parse(entry.bytes.toString('utf8')));
  }

  /** Stores a successful read, evicting oldest entries to stay within budget. */
  set(key: string, value: T, now: number): void {
    const serialized = JSON.stringify(value);
    const payloadBytes = Buffer.byteLength(serialized);
    const sizeBytes = 2 * key.length + payloadBytes + 256;
    const previous = this.entries.get(key);
    if (previous) {
      this.entries.delete(key);
      this.sizeBytes -= previous.sizeBytes;
    }
    if (sizeBytes > this.maxBytes) return;
    for (const [oldKey, oldEntry] of this.entries) {
      if (this.sizeBytes + sizeBytes <= this.maxBytes) break;
      this.entries.delete(oldKey);
      this.sizeBytes -= oldEntry.sizeBytes;
    }
    /** Own both allocations. A view into an upstream string can otherwise retain its response. */
    const bytes = Buffer.allocUnsafeSlow(payloadBytes);
    bytes.write(serialized);
    const ownedKey = Buffer.from(key).toString('utf8');
    this.entries.set(ownedKey, { bytes, expiresAt: now + breakdownCacheTtlMs, sizeBytes });
    this.sizeBytes += sizeBytes;
  }
}
