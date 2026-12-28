/** @fileoverview Complete roster discovery and both public response contracts. */
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { searchMepsTool } from '../../src/mcp-server/tools/definitions/search-meps.tool.js';
import {
  contractText,
  expectErrorTwin,
  expectSuccessTwin,
  installToolHttp,
} from '../helpers/eu-parliament-contract.js';
import {
  envelopeResponse,
  maltaOn20240313,
  nullGroupOn20200129,
  rosterRecords,
} from '../helpers/eu-parliament-fixtures.js';

const mepFiltersHint = (parameter: string) =>
  `Call euparl_list_reference with topic mep_filters for every accepted code, then retry ${parameter} with one of them.`;
const snapshotHint =
  'Repeat the same tool call with offset 0 and no snapshot, then use the returned snapshot for continuation.';
const stalledHint =
  'Retry the same euparl tool call later; do not treat an incomplete lookup as a complete result.';
const rejectedHint =
  'Call euparl_list_reference for supported filters and identifiers, then retry with a narrower supported request.';
const rateHint = 'Wait for the reported retry interval, then repeat the same euparl tool call.';
const nameHint =
  'Include at least one letter or digit in name_contains, or omit name_contains to browse the roster.';
const snapshotOf = (data: Record<string, unknown>) =>
  z.object({ snapshot: z.string() }).parse(data.page).snapshot;
afterEach(() => vi.useRealTimers());

describe('euparl_search_meps contract', () => {
  it.each(['Brylka', 'Bryłka'])(
    'finds both members with equivalent spelling %s',
    async (name_contains) => {
      installToolHttp(() =>
        envelopeResponse([
          { id: 'person/257064', label: 'Anna BRYŁKA', sortLabel: 'A' },
          { id: 'person/900000003', label: 'Anna BRYLKA', sortLabel: 'B' },
        ]),
      );
      const result = await runToolContract(searchMepsTool, {
        name_contains: `Anna ${name_contains}`,
      });
      const data = expectSuccessTwin(result);
      expect(data.items).toMatchObject([
        { mep_id: '257064', name: 'Anna BRYŁKA' },
        { mep_id: '900000003', name: 'Anna BRYLKA' },
      ]);
      expect(contractText(result)).toContain('Anna BRYŁKA');
      expect(contractText(result)).toContain('Anna BRYLKA');
    },
  );

  it('acquires subsequent upstream pages before diacritic and all-token matching', async () => {
    const fetcher = installToolHttp((_url, _init, index) =>
      Response.json(
        index === 0
          ? { data: [rosterRecords[0]], meta: { total: 2, next: 1 } }
          : { data: [rosterRecords[1]], meta: { total: 2 } },
      ),
    );
    const result = await runToolContract(searchMepsTool, {
      name_contains: 'DEMO, elodie',
      term: 9,
      limit: 1,
    });
    const data = expectSuccessTwin(result);
    expect(data).toMatchObject({
      items: [
        { mep_id: '900000002', name: 'Élodie DEMO', given_name: 'Élodie', family_name: 'Demo' },
      ],
      totalCount: 1,
      appliedFilters: {
        scope: 'parliamentary_term',
        term: 9,
        language: 'en',
        name_contains: 'demo elodie',
      },
      page: { offset: 0, returned: 1, has_more: false },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    const urls = fetcher.mock.calls.map(([input]) => new URL(String(input)));
    expect(urls[0]?.pathname).toBe('/api/v2/meps');
    expect(urls[0]?.searchParams.has('offset')).toBe(false);
    expect(urls[0]?.searchParams.has('limit')).toBe(false);
    expect(urls[0]?.searchParams.get('parliamentary-term')).toBe('9');
    expect(urls[1]?.searchParams.get('offset')).toBe('1');
    expect(urls[1]?.searchParams.get('limit')).toBe('50');
    expect(contractText(result)).toContain('"Élodie DEMO"');
  });

  it('does not match a name that contains only one requested token', async () => {
    installToolHttp(() => envelopeResponse(rosterRecords));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, { name_contains: 'Alex DEMO' }),
    );
    expect(data.items).toEqual([]);
    expect(data.totalCount).toBe(0);
    expect(data.notice).toBe(
      'No MEPs matched. Remove name_contains to browse, relax country or political_group, or call euparl_list_reference with topic mep_filters.',
    );
  });

  it('selects current scope and accepts blank form filters', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-25T12:00:00Z'));
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        name_contains: '',
        country: ' ',
        political_group: '',
        gender: '',
        language: '',
        snapshot: '',
      }),
    );
    expect(data).toMatchObject({
      totalCount: 2,
      appliedFilters: { scope: 'current', as_of: '2026-10-25', language: 'en' },
    });
    expect(data.items).toEqual([
      {
        mep_id: '900000001',
        name: 'Alex EXAMPLE',
        given_name: 'Alex',
        family_name: 'Example',
        country: 'FR',
        political_group: 'PPE',
      },
      { mep_id: '900000002', name: 'Élodie DEMO', given_name: 'Élodie', family_name: 'Demo' },
    ]);
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).pathname).toBe('/api/v2/meps/show-current');
  });

  it.each([
    ['S&D', 'S-D'],
    ['Verts/ALE', 'VERTS-ALE'],
    ['The Left', 'THE-LEFT'],
    ['Renew', 'RENEW'],
    ['PfE', 'PFE'],
  ])('normalizes political group alias %s', async (political_group, expected) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        country: 'fr',
        political_group,
        gender: 'female',
        term: 10,
      }),
    );
    expect(data.appliedFilters).toMatchObject({
      country: 'FR',
      political_group: expected,
      gender: 'FEMALE',
    });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('country-of-representation')).toBe('FR');
    expect(url.searchParams.get('political-group')).toBe(expected);
    expect(url.searchParams.get('gender')).toBe('FEMALE');
  });

  it('continues local pages with country and group aliases and handles past-end offsets', async () => {
    const germanGreens = rosterRecords.map((record) => ({
      ...record,
      'api:country-of-representation': 'DE',
      'api:political-group': 'VERTS-ALE',
    }));
    const fetcher = installToolHttp(() => envelopeResponse(germanGreens));
    const filters = { country: 'Germany', political_group: 'Greens', term: 9, limit: 1 };
    const first = expectSuccessTwin(await runToolContract(searchMepsTool, filters));
    expect(first).toMatchObject({
      items: [{ mep_id: '900000001' }],
      totalCount: 2,
      page: { limit: 1, returned: 1, next_offset: 1 },
      truncated: true,
      cap: 1,
      appliedFilters: { country: 'DE', political_group: 'VERTS-ALE' },
    });
    const snapshot = snapshotOf(first);
    const second = expectSuccessTwin(
      await runToolContract(searchMepsTool, { ...filters, offset: 1, snapshot }),
    );
    expect(second).toMatchObject({
      items: [{ mep_id: '900000002' }],
      page: { returned: 1, has_more: false, snapshot },
    });
    const past = expectSuccessTwin(
      await runToolContract(searchMepsTool, { ...filters, offset: 1000, snapshot }),
    );
    expect(past).toMatchObject({
      items: [],
      totalCount: 2,
      page: { offset: 1000, returned: 0, has_more: false },
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [url] of fetcher.mock.calls) {
      const params = new URL(String(url)).searchParams;
      expect(params.get('country-of-representation')).toBe('DE');
      expect(params.get('political-group')).toBe('VERTS-ALE');
    }
  });

  it.each([' gb ', 'UK', 'United Kingdom', 'Great Britain'])(
    'routes United Kingdom input %j as GB while preserving historical published group identities',
    async (country) => {
      const fetcher = installToolHttp(() =>
        envelopeResponse([
          {
            id: 'person/900000003',
            label: 'Historical member',
            'api:country-of-representation': 'GB',
            'api:political-group': 'PPE-DE',
          },
        ]),
      );
      const data = expectSuccessTwin(
        await runToolContract(searchMepsTool, {
          country,
          political_group: ' epp ',
          term: 6,
        }),
      );
      expect(data).toMatchObject({
        appliedFilters: { country: 'GB', political_group: 'PPE', term: 6 },
        items: [{ mep_id: '900000003', country: 'GB', political_group: 'PPE-DE' }],
      });
      const url = new URL(String(fetcher.mock.calls[0]?.[0]));
      expect(url.searchParams.get('country-of-representation')).toBe('GB');
      expect(url.searchParams.get('political-group')).toBe('PPE');
    },
  );

  it('rejects a name_contains without letters or digits on both surfaces before HTTP', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const result = await runToolContract(searchMepsTool, { name_contains: '!!!', limit: 1 });
    expectErrorTwin(result, 'invalid_filter', nameHint, JsonRpcErrorCode.ValidationError);
    expect(contractText(result)).toContain(
      'name_contains "!!!" has no letter or digit after case, diacritic, and punctuation normalization.',
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('lists a dated roster through both surfaces', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    const fetcher = installToolHttp((url) =>
      envelopeResponse(
        url.searchParams.get('mandate-date') === '2024-03-13' ? maltaOn20240313.slice(0, 3) : [],
      ),
    );
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: '2024-03-13',
        country: 'MT',
        limit: 2,
      }),
    );
    expect(data).toMatchObject({
      items: [
        {
          mep_id: '197394',
          name: 'Josianne CUTAJAR',
          given_name: 'Josianne',
          family_name: 'Cutajar',
          country: 'MT',
          political_group: 'S&D',
        },
        { mep_id: '118859', name: 'Roberta METSOLA', political_group: 'PPE' },
      ],
      totalCount: 3,
      appliedFilters: {
        scope: 'mandate_date',
        mandate_date: '2024-03-13',
        language: 'en',
        country: 'MT',
      },
      page: { returned: 2, next_offset: 2 },
    });
    expect(data.appliedFilters).not.toHaveProperty('as_of');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v2/meps/show-current');
    expect(url.searchParams.get('mandate-date')).toBe('2024-03-13');
  });

  it('lists a dated roster whose rows publish a null group or country with that field absent', async () => {
    installToolHttp(() =>
      envelopeResponse([
        nullGroupOn20200129,
        { ...rosterRecords[0], 'api:country-of-representation': null },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, { mandate_date: '2020-01-29' }),
    );
    expect(data.items).toEqual([
      {
        mep_id: '900000001',
        name: 'Alex EXAMPLE',
        given_name: 'Alex',
        family_name: 'Example',
        political_group: 'PPE',
      },
      {
        mep_id: '185974',
        name: 'Jordi SOLÉ',
        given_name: 'Jordi',
        family_name: 'Solé',
        country: 'ES',
      },
    ]);
    expect(data).toMatchObject({ totalCount: 2 });
  });

  it('trims surrounding whitespace on mandate_date before validation, query, echo, snapshot, and GUE/NGL routing', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    const fetcher = installToolHttp(() => envelopeResponse(maltaOn20240313.slice(0, 2)));
    const plain = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: '2024-03-13',
        country: 'MT',
      }),
    );
    const padded = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: ' \t2024-03-13\n ',
        country: 'MT',
      }),
    );
    expect(padded).toEqual(plain);
    expect(new URL(String(fetcher.mock.calls[1]?.[0])).searchParams.get('mandate-date')).toBe(
      '2024-03-13',
    );
    const gue = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: ' 2020-12-18 ',
        political_group: 'GUE/NGL',
      }),
    );
    expect(gue.appliedFilters).toMatchObject({
      scope: 'mandate_date',
      mandate_date: '2020-12-18',
      political_group: 'GUE-NGL',
    });
    expect(new URL(String(fetcher.mock.calls[2]?.[0])).searchParams.get('mandate-date')).toBe(
      '2020-12-18',
    );
    const left = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: ' 2020-12-19 ',
        political_group: 'GUE/NGL',
      }),
    );
    expect(left.appliedFilters).toMatchObject({
      scope: 'mandate_date',
      mandate_date: '2020-12-19',
      political_group: 'THE-LEFT',
    });
    expect(new URL(String(fetcher.mock.calls[3]?.[0])).searchParams.get('mandate-date')).toBe(
      '2020-12-19',
    );
  });

  it.each([
    [
      { term: 10, mandate_date: '2024-03-13' },
      'invalid_mode_fields',
      'Supply term or mandate_date, not both: term selects a term roster, mandate_date the members seated on that date.',
    ],
    [
      { term: 10, mandate_date: ' 2024-03-13 ' },
      'invalid_mode_fields',
      'Supply term or mandate_date, not both: term selects a term roster, mandate_date the members seated on that date.',
    ],
    [
      { mandate_date: '2026-11-02' },
      'invalid_filter',
      'Use a mandate_date on or before 2026-11-01, or omit mandate_date for members in office today.',
    ],
    [
      { mandate_date: ' 2026-11-02 ' },
      'invalid_filter',
      'Use a mandate_date on or before 2026-11-01, or omit mandate_date for members in office today.',
    ],
    [
      { mandate_date: '2024-02-30' },
      'invalid_filter',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
    [
      { mandate_date: ' 2024-02-30 ' },
      'invalid_filter',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
    [
      { mandate_date: '2024- 03-13' },
      'invalid_filter',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
  ] as const)('rejects %j as %s on both surfaces before HTTP', async (input, reason, hint) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(searchMepsTool, input),
      reason,
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('explains date-bound group codes on both surfaces when a dated group search is empty', async () => {
    const fetcher = installToolHttp(() => new Response(null, { status: 204 }));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: '2016-03-09',
        political_group: 'GUE/NGL',
      }),
    );
    expect(data).toMatchObject({
      items: [],
      totalCount: 0,
      appliedFilters: {
        scope: 'mandate_date',
        mandate_date: '2016-03-09',
        political_group: 'GUE-NGL',
      },
    });
    expect(data.notice).toBe(
      "No MEPs matched. Remove name_contains to browse, relax country or political_group, or call euparl_list_reference with topic mep_filters. On a mandate_date roster, political_group matches only the group code in force on that date; omit political_group and read each member's published political_group. GUE/NGL names two group codes: GUE-NGL (label GUE/NGL, 1995-01-06 to 2020-12-17) and THE-LEFT (The Left, from 2020-12-18, whose published name ends in GUE/NGL). This call sent GUE-NGL. A mandate_date or current roster matches only the code in force that day, so THE-LEFT matches no member here; to select it, pass political_group THE-LEFT with a mandate_date from 2020-12-19 (the dated roster runs a day later than the published versions) or with term 9.",
    );
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).searchParams.get('political-group')).toBe(
      'GUE-NGL',
    );
  });

  it('sends GUE/NGL as GUE-NGL on 2020-12-18, the last day the dated roster matches it, on both surfaces', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, {
        mandate_date: '2020-12-18',
        political_group: 'GUE/NGL',
      }),
    );
    expect(data).toMatchObject({
      items: [{ mep_id: '900000001' }, { mep_id: '900000002' }],
      totalCount: 2,
      appliedFilters: {
        scope: 'mandate_date',
        mandate_date: '2020-12-18',
        political_group: 'GUE-NGL',
      },
    });
    expect(data.notice).toBe(
      'GUE/NGL names two group codes: GUE-NGL (label GUE/NGL, 1995-01-06 to 2020-12-17) and THE-LEFT (The Left, from 2020-12-18, whose published name ends in GUE/NGL). This call sent GUE-NGL. A mandate_date or current roster matches only the code in force that day, so THE-LEFT matches no member here; to select it, pass political_group THE-LEFT with a mandate_date from 2020-12-19 (the dated roster runs a day later than the published versions) or with term 9.',
    );
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('mandate-date')).toBe('2020-12-18');
    expect(url.searchParams.get('political-group')).toBe('GUE-NGL');
  });

  it('sends a historical group code on a term roster and states the term matching rule on both surfaces', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const data = expectSuccessTwin(
      await runToolContract(searchMepsTool, { political_group: ' gue/ngl ', term: 8, limit: 1 }),
    );
    expect(data).toMatchObject({
      items: [{ mep_id: '900000001' }],
      totalCount: 2,
      appliedFilters: { scope: 'parliamentary_term', term: 8, political_group: 'GUE-NGL' },
    });
    expect(data.notice).toBe(
      'On a term roster, political_group matches each member of the term holding a membership in that code that had not ended when the term began, including memberships that began later, even after the term ended; it does not show who sat in the group during the term. Pass mandate_date instead of term for the members published under a code on one day. GUE/NGL names two group codes: GUE-NGL (label GUE/NGL, 1995-01-06 to 2020-12-17) and THE-LEFT (The Left, from 2020-12-18, whose published name ends in GUE/NGL). This call sent GUE-NGL; to select the other group, pass political_group THE-LEFT with term 9, whose roster holds both codes, or with a mandate_date from 2020-12-19 (the dated roster runs a day later than the published versions). Continue with offset 1 and the returned snapshot.',
    );
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('political-group')).toBe('GUE-NGL');
    expect(url.searchParams.get('parliamentary-term')).toBe('8');
  });

  it('rejects an unknown group on both surfaces with the value, every code and the listing call before HTTP', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const result = await runToolContract(searchMepsTool, { political_group: 'Gree' });
    expectErrorTwin(
      result,
      'invalid_filter',
      'Call euparl_list_reference with topic mep_filters for each group code with its label and periods, then retry with one of them.',
      JsonRpcErrorCode.ValidationError,
    );
    for (const text of [
      'political_group filter "Gree"',
      'Accepted codes: ALDE,',
      'VERTS-ALE.',
      'Greens',
    ])
      expect(contractText(result)).toContain(text);
    expect(contractText(result)).not.toContain('PATRIOTS');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('renders the canonical code list on both invalid-filter surfaces before HTTP', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const result = await runToolContract(searchMepsTool, { gender: 'invalid' });
    expectErrorTwin(
      result,
      'invalid_filter',
      mepFiltersHint('gender'),
      JsonRpcErrorCode.ValidationError,
    );
    const message =
      'Unsupported gender filter "invalid". Accepted codes: FEMALE, MALE, NAP, NKN, NST.';
    expect(result.structuredContent).toMatchObject({ error: { message } });
    expect(contractText(result)).toContain(message);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('detects changed roster content beyond the current page and changed scope', async () => {
    let changed = false;
    installToolHttp(() =>
      envelopeResponse(
        changed
          ? [rosterRecords[0], { ...rosterRecords[1], label: 'Changed identity' }]
          : rosterRecords,
      ),
    );
    const first = expectSuccessTwin(await runToolContract(searchMepsTool, { term: 9, limit: 1 }));
    const snapshot = snapshotOf(first);
    expectErrorTwin(
      await runToolContract(searchMepsTool, { term: 10, offset: 1, snapshot }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
    changed = true;
    expectErrorTwin(
      await runToolContract(searchMepsTool, { term: 9, offset: 1, snapshot }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('pages whole records and preserves special name data on both surfaces', async () => {
    const rows = Array.from({ length: 301 }, (_, index) => ({
      id: `person/${900000000 + index}`,
      label: index === 0 ? '**name** `code`\n[link](https://example.org) \\ end' : 'Example',
    }));
    installToolHttp(() => envelopeResponse(rows));
    const data = expectSuccessTwin(await runToolContract(searchMepsTool, { term: 9, limit: 300 }));
    expect(data.items).toHaveLength(300);
    expect(data.items).toEqual(
      expect.arrayContaining([
        { mep_id: '900000000', name: '**name** `code`\n[link](https://example.org) \\ end' },
      ]),
    );
    expect(data).toMatchObject({
      totalCount: 301,
      page: { limit: 300, next_offset: 300 },
      cap: 300,
    });
    expect(data.notice).toBe('Continue with offset 300 and the returned snapshot.');
  });

  it.each([
    [{ gender: 'bogus' }, mepFiltersHint('gender')],
    [
      { language: 'xx' },
      'Call euparl_list_reference with topic identifiers for every accepted code, then retry language with one of them.',
    ],
  ] as const)('rejects invalid filters %j before HTTP', async (input, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(searchMepsTool, input),
      'invalid_filter',
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects an unknown country on both surfaces and points to accepted names and codes', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const result = await runToolContract(searchMepsTool, { country: 'XX' });
    expectErrorTwin(
      result,
      'invalid_filter',
      mepFiltersHint('country'),
      JsonRpcErrorCode.ValidationError,
    );
    expect(contractText(result)).toContain('Unsupported country filter "XX". Accepted codes: BE,');
    expect(contractText(result)).toContain('English country names are accepted too');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('requires a snapshot on local continuation', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(searchMepsTool, { offset: 1 }),
      'invalid_mode_fields',
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('renders mep_ids matches and unmatched_mep_ids on both surfaces, past-end page included', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const input = { term: 9, limit: 1, mep_ids: ['person/900000002', '900000009'] };
    const first = expectSuccessTwin(await runToolContract(searchMepsTool, input));
    expect(first).toMatchObject({
      items: [{ mep_id: '900000002', name: 'Élodie DEMO' }],
      unmatched_mep_ids: ['900000009'],
      totalCount: 1,
      appliedFilters: { mep_ids: ['900000002', '900000009'] },
      page: { returned: 1, has_more: false },
    });
    expect(first.notice).toBe(
      "1 requested mep_id matched no row of the selected roster after the other filters; unmatched_mep_ids lists it. A term roster holds only that term's members; euparl_get_mep reads any member by ID.",
    );
    expect(contractText(await runToolContract(searchMepsTool, input))).toContain(
      'result.unmatched_mep_ids[0]: ` "900000009" `',
    );
    const past = expectSuccessTwin(
      await runToolContract(searchMepsTool, { ...input, offset: 5, snapshot: snapshotOf(first) }),
    );
    expect(past).toMatchObject({ items: [], unmatched_mep_ids: ['900000009'], totalCount: 1 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each([
    [
      'a mandate_date roster',
      { mandate_date: '2024-02-27' },
      "A mandate_date roster leaves out a member on the first day of their mandate and members whose record publishes no MEMBER_PARLIAMENT membership for the date, as well as members not seated then; euparl_get_mep with section memberships and active_on 2024-02-27 reads a member's memberships on that date.",
    ],
    [
      'the current roster',
      {},
      "The current roster leaves out a member on the first day of their mandate and members whose record publishes no MEMBER_PARLIAMENT membership for today, as well as members not seated today; euparl_get_mep with section memberships and active_on 2026-12-07 reads a member's memberships on that date.",
    ],
  ])(
    'names both roster omissions and routes to euparl_get_mep with active_on for %s, with no per-member read',
    async (_case, scope, omissions) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
      const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
      const data = expectSuccessTwin(
        await runToolContract(searchMepsTool, { ...scope, mep_ids: ['253008'] }),
      );
      expect(data).toMatchObject({ items: [], unmatched_mep_ids: ['253008'] });
      expect(String(data.notice)).toContain(
        `1 requested mep_id matched no row of the selected roster after the other filters; unmatched_mep_ids lists it. ${omissions}`,
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(new URL(String(fetcher.mock.calls[0]?.[0])).pathname).toBe(
        '/api/v2/meps/show-current',
      );
    },
  );

  it('omits unmatched_mep_ids from both surfaces without mep_ids', async () => {
    installToolHttp(() => envelopeResponse(rosterRecords));
    const result = await runToolContract(searchMepsTool, { term: 9, mep_ids: [] });
    const data = expectSuccessTwin(result);
    expect(data).not.toHaveProperty('unmatched_mep_ids');
    expect(data.appliedFilters).not.toHaveProperty('mep_ids');
    expect(contractText(result)).not.toContain('unmatched_mep_ids');
  });

  it('rejects a mep_ids entry outside the person grammar on both surfaces before HTTP', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(rosterRecords));
    const result = await runToolContract(searchMepsTool, { mep_ids: ['900000001', 'org/AFCO'] });
    expectErrorTwin(
      result,
      'invalid_filter',
      'Retry euparl_search_meps with only person IDs in mep_ids; resolve org/ identifiers with euparl_list_reference topic organizations and organization_ids instead.',
      JsonRpcErrorCode.ValidationError,
    );
    expect(contractText(result)).toContain(
      'mep_ids entry "org/AFCO" is not a person identifier. Accepted forms: a decimal person ID (124867), person/124867, or https://data.europarl.europa.eu/person/124867.',
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([{ term: 11 }, { offset: -1 }, { limit: 0 }, { limit: 2.5 }, { unexpected: true }])(
    'rejects schema-invalid fields %j',
    async (input) => {
      const fetcher = installToolHttp(() => envelopeResponse([]));
      const result = await runToolContract(searchMepsTool, input);
      expect(result).toMatchObject({
        isError: true,
        structuredContent: { error: { code: JsonRpcErrorCode.InvalidParams } },
      });
      expect(contractText(result)).toContain('euparl_search_meps');
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('fails repeated incomplete roster pages rather than returning partial matches', async () => {
    const fetcher = installToolHttp(() =>
      Response.json({ data: [rosterRecords[0]], meta: { total: 2 } }),
    );
    expectErrorTwin(
      await runToolContract(searchMepsTool, {}),
      'upstream_paging_stalled',
      stalledHint,
      JsonRpcErrorCode.ServiceUnavailable,
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('cancels complete roster acquisition before requesting another page', async () => {
    const controller = new AbortController();
    const fetcher = installToolHttp(() => {
      controller.abort(new DOMException('Stop roster lookup', 'AbortError'));
      return Response.json({ data: [rosterRecords[0]], meta: { total: 2 } });
    });
    const result = await runToolContract(
      searchMepsTool,
      {},
      { context: { signal: controller.signal } },
    );
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.RequestCancelled } },
    });
    expect(contractText(result)).toContain('Stop roster lookup');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('shares its total deadline across roster acquisition', async () => {
    vi.useFakeTimers();
    const fetcher = installToolHttp(() => {
      vi.setSystemTime(Date.now() + 40_001);
      return Response.json({ data: [rosterRecords[0]], meta: { total: 2 } });
    });
    const result = await runToolContract(searchMepsTool, {});
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.Timeout } },
    });
    expect(contractText(result)).toContain('40-second deadline');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([400, 422])('renders upstream %i rejection with declared recovery', async (status) => {
    installToolHttp(() => new Response('private upstream body', { status }));
    const result = await runToolContract(searchMepsTool, {});
    expectErrorTwin(result, 'upstream_rejected', rejectedHint, JsonRpcErrorCode.InvalidParams);
    expect(contractText(result)).not.toContain('private upstream body');
  });

  it('reports persistent rate limiting after exactly three attempts', async () => {
    const fetcher = installToolHttp(() => new Response(null, { status: 429 }));
    expectErrorTwin(
      await runToolContract(searchMepsTool, {}),
      'upstream_rate_limited',
      rateHint,
      JsonRpcErrorCode.RateLimited,
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it('supplies local snapshot correction on both error surfaces before HTTP', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(searchMepsTool, { offset: 3 }),
      'invalid_mode_fields',
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
});
