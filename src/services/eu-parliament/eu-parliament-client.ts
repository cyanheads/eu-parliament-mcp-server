/**
 * @fileoverview Fixed-origin Parliament JSON-LD transport with operation-wide budgets.
 * @module services/eu-parliament/eu-parliament-client
 */
import { setTimeout as delay } from 'node:timers/promises';
import {
  invalidParams,
  JsonRpcErrorCode,
  McpError,
  rateLimited,
  serializationError,
  serviceUnavailable,
  timeout,
} from '@cyanheads/mcp-ts-core/errors';
import { z } from 'zod';
import packageMetadata from '../../../package.json' with { type: 'json' };

const origin = 'https://data.europarl.europa.eu/';
const lists = ['offset', 'limit'];
/**
 * `include-output=xml_fragment` embeds the spoken text in each recording document; `language`
 * narrows those fragments and the activity label to one language.
 */
const speechText = ['include-output', 'language'];
const allowlists = new Map<string, readonly string[]>([
  ['procedures', [...lists, 'process-type']],
  ['corporate-bodies', [...lists, 'body-classification']],
  [
    'adopted-texts',
    [
      ...lists,
      'text',
      'title',
      'search-language',
      'year',
      'work-type',
      'parliamentary-term',
      'sitting-date',
      'sitting-date-end',
      'related-process-id',
      // Rows then carry title (that language only), date and family relations; `view=list` omits them.
      'language',
      'sort-by',
    ],
  ],
  ['committee-documents', [...lists, 'work-type', 'parliamentary-term']],
  ['plenary-documents', [...lists, 'work-type', 'year']],
  [
    'meps-declarations',
    [
      ...lists,
      'person-id',
      'related-process-id',
      'body-id',
      'capacity-role',
      'year',
      'parliamentary-term',
      'filter-output',
      'title',
      'search-language',
      // Rows then carry their title in that language only; expressions filed in another are bare IDs.
      'language',
      'work-type',
    ],
  ],
  [
    'speeches',
    [
      ...lists,
      'text',
      'title',
      'search-language',
      'person-id',
      'original-language',
      'activity-type',
      'sitting-date',
      'sitting-date-end',
      'parliamentary-term',
      'sort-by',
      ...speechText,
    ],
  ],
  [
    'meps',
    [...lists, 'parliamentary-term', 'country-of-representation', 'political-group', 'gender'],
  ],
  [
    'meps/show-current',
    [...lists, 'mandate-date', 'country-of-representation', 'political-group', 'gender'],
  ],
  ['meetings', [...lists, 'year']],
  ['parliamentary-questions', [...lists, 'year', 'work-type']],
]);
/**
 * Single-record, sitting-decision, sitting vote-result and sitting agenda routes accept no query
 * parameters: `vote-results` paging truncates its items at 50 and reorders them, and `language`
 * reorders them; `foreseen-activities` embeds every language whatever `language` says.
 */
const detailRoute =
  /^(?:procedures|documents|meps|parliamentary-questions|corporate-bodies|meps-declarations)\/[^/]+$|^meetings\/[^/]+\/(?:decisions|vote-results|foreseen-activities)$/;
/** Document family records accept only `language`, which selects the expressions they embed. */
const familyDetailRoute = /^(?:adopted-texts|committee-documents|plenary-documents)\/[^/]+$/;
/** A speech record accepts only the text options of the speech list. */
const speechDetailRoute = /^speeches\/[^/]+$/;

/**
 * One deadline covers every request, queue wait and backoff of a domain operation, inside the
 * 60-second default request timeout of MCP SDK clients.
 */
export const operationTimeoutMs = 40_000;
/** One budget shared by every request in a domain operation. */
export interface Operation {
  callerSignal: AbortSignal;
  deadlineAt: number;
  signal: AbortSignal;
}
/**
 * Injectable transport, pacing clock and timers; wait must reject when its signal aborts, and
 * timeout returns a signal that aborts after `ms` (default `AbortSignal.timeout`).
 */
export interface ClientOptions {
  fetch: typeof globalThis.fetch;
  now?: () => number;
  timeout?: (ms: number) => AbortSignal;
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}
/** Parsed response, distinguishing empty and missing before reading a body. */
export interface Envelope<T> {
  data: T[];
  next?: string | number;
  status: 'ok' | 'empty' | 'missing';
  total?: number;
}
const metadata = z
  .object({
    total: z.number().int().nonnegative().optional(),
    next: z.union([z.string(), z.number()]).nullish(),
  })
  .optional();

/** Only constructs fixed-origin routes and never downloads linked files. */
export class EuParliamentClient {
  readonly now: () => number;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly timeout: (ms: number) => AbortSignal;
  private readonly wait: (ms: number, signal: AbortSignal) => Promise<void>;
  private nextStart = 0;
  private pending = 0;
  constructor(options: ClientOptions) {
    this.fetcher = options.fetch;
    this.now = options.now ?? Date.now;
    this.timeout = options.timeout ?? ((ms) => AbortSignal.timeout(ms));
    this.wait = options.wait ?? ((ms, signal) => delay(ms, undefined, { signal }));
  }
  /** Starts the 40-second deadline before acquisition or queueing. */
  operation(callerSignal: AbortSignal): Operation {
    return {
      callerSignal,
      signal: AbortSignal.any([callerSignal, this.timeout(operationTimeoutMs)]),
      deadlineAt: this.now() + operationTimeoutMs,
    };
  }
  private check(operation: Operation): void {
    operation.callerSignal.throwIfAborted();
    if (operation.signal.aborted || this.now() >= operation.deadlineAt)
      throw timeout(
        'Parliament lookup exceeded its 40-second deadline. Retry the complete lookup.',
      );
  }
  private async pace(operation: Operation): Promise<void> {
    this.check(operation);
    if (this.pending >= 100)
      throw serviceUnavailable('Parliament request queue is full. Retry later.', {
        retryable: false,
      });
    const start = Math.max(this.now(), this.nextStart);
    this.nextStart = start + 700;
    this.pending++;
    try {
      if (start > this.now()) await this.sleep(start - this.now(), operation);
    } finally {
      this.pending--;
    }
    this.check(operation);
  }
  /** A rejected wait surfaces as the classified deadline or caller abort when one applies. */
  private async sleep(ms: number, operation: Operation): Promise<void> {
    try {
      await this.wait(ms, operation.signal);
    } catch (cause) {
      this.check(operation);
      throw cause;
    }
  }
  /**
   * Parses a fully read JSON-LD envelope against the noun schema. Each attempt may spend the
   * remaining operation deadline on headers and body. `attempts` bounds retries after fast
   * transient failures; a best-effort read passes 1.
   */
  async get<T>(
    path: string,
    query: Record<string, string | number | undefined>,
    schema: z.ZodType<T>,
    operation: Operation,
    { attempts = 3 }: { attempts?: number } = {},
  ): Promise<Envelope<T>> {
    if (!/^[A-Za-z0-9_/-]+$/.test(path)) throw new Error('Unsupported Parliament endpoint');
    const allowed =
      allowlists.get(path) ??
      (familyDetailRoute.test(path)
        ? ['language']
        : speechDetailRoute.test(path)
          ? speechText
          : detailRoute.test(path)
            ? []
            : undefined);
    if (!allowed) throw new Error('Unsupported Parliament endpoint');
    const url = new URL(`api/v2/${path}`, origin);
    for (const [key, value] of Object.entries(query)) {
      if (!allowed.includes(key)) throw new Error(`Unsupported query parameter: ${key}`);
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    url.searchParams.set('format', 'application/ld+json');
    for (let attempt = 0; ; attempt++) {
      await this.pace(operation);
      let retryAfterMs: number | undefined;
      try {
        const response = await this.fetcher(url, {
          signal: operation.signal,
          headers: {
            Accept: 'application/ld+json',
            'User-Agent': `eu-parliament-mcp-server/${packageMetadata.version}`,
          },
        });
        if (response.status === 204 || response.status === 404) {
          await response.body?.cancel();
          this.check(operation);
          return { status: response.status === 204 ? 'empty' : 'missing', data: [] };
        }
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 400 || response.status === 403 || response.status === 422)
            throw invalidParams(
              'Parliament rejected the validated request. Use supported identifiers and filters.',
              { reason: 'upstream_rejected', status: response.status, retryable: false },
            );
          const transient = [408, 429, 500, 502, 503, 504].includes(response.status);
          const header = response.headers.get('retry-after');
          // The wait Parliament asked for, in ms: delta-seconds or an HTTP-date, never negative.
          let requestedMs: number | undefined;
          if (header) {
            const ms = /^\d+$/.test(header)
              ? Number(header) * 1000
              : Date.parse(header) - this.now();
            if (Number.isFinite(ms)) requestedMs = Math.max(0, ms);
          }
          // Sleeps between attempts are capped so one wait cannot spend the operation deadline.
          if (requestedMs !== undefined) retryAfterMs = Math.min(10_000, requestedMs);
          if (response.status === 429)
            throw rateLimited('Parliament rate limit reached. Wait before retrying.', {
              reason: 'upstream_rate_limited',
              retryable: true,
              ...(requestedMs !== undefined && {
                retry_after_ms: retryAfterMs,
                // Whole seconds, uncapped: the framework renders it as the caller's wait.
                retryAfter: Math.ceil(requestedMs / 1000),
              }),
            });
          throw serviceUnavailable('Parliament could not serve the request. Retry later.', {
            status: response.status,
            retryable: transient,
          });
        }
        const text = await response.text();
        this.check(operation);
        let value: unknown;
        try {
          value = JSON.parse(text);
        } catch (cause) {
          throw serializationError(
            'Parliament returned malformed JSON-LD.',
            { retryable: false },
            { cause },
          );
        }
        const parsed = z
          .object({
            data: z.array(schema),
            meta: metadata,
            next: z.union([z.string(), z.number()]).nullish(),
          })
          .safeParse(value);
        if (!parsed.success)
          throw serializationError(
            'Parliament returned an unexpected JSON-LD record shape.',
            { retryable: false },
            { cause: parsed.error },
          );
        const next = parsed.data.meta?.next ?? parsed.data.next;
        return {
          status: 'ok',
          data: parsed.data.data,
          ...(parsed.data.meta?.total !== undefined && { total: parsed.data.meta.total }),
          ...(next != null && { next }),
        };
      } catch (cause) {
        this.check(operation);
        const transient =
          cause instanceof McpError
            ? cause.data?.retryable === true ||
              (cause.data?.retryable !== false &&
                cause.code === JsonRpcErrorCode.ServiceUnavailable)
            : cause instanceof TypeError ||
              (cause instanceof Error && cause.name === 'TimeoutError');
        if (!transient || attempt === attempts - 1) {
          if (cause instanceof McpError) throw cause;
          if (cause instanceof Error && cause.name === 'TimeoutError')
            throw timeout('Parliament request timed out after bounded retries.', undefined, {
              cause,
            });
          if (cause instanceof TypeError)
            throw serviceUnavailable(
              'Parliament network request failed after bounded retries.',
              undefined,
              { cause },
            );
          throw cause;
        }
        await this.sleep(retryAfterMs ?? 1000 * 2 ** attempt, operation);
      }
    }
  }
}
