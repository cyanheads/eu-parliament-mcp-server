/** @fileoverview Sitting, compact decision, rich decision and independent voter contracts. */
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getPlenaryVotesTool } from '../../src/mcp-server/tools/definitions/get-plenary-votes.tool.js';
import { breakdownCacheTtlMs } from '../../src/services/eu-parliament/breakdown-cache.js';
import { initEuParliamentService } from '../../src/services/eu-parliament/eu-parliament-service.js';
import {
  contractText,
  expectErrorTwin,
  expectSuccessTwin,
  installToolHttp,
} from '../helpers/eu-parliament-contract.js';
import {
  decisionRecord,
  envelopeResponse,
  nullGroupOn20200129,
  rosterRecords,
} from '../helpers/eu-parliament-fixtures.js';

const snapshotHint =
  'Repeat the same tool call with offset 0 and no snapshot, then use the returned snapshot for continuation.';
const stalledHint =
  'Retry the same euparl tool call later; do not treat an incomplete lookup as a complete result.';
const missingHint =
  'Call euparl_get_plenary_votes with mode decisions and the same sitting_id, then use an exact returned decision_id.';
const rejectedHint =
  'Call euparl_list_reference for supported filters and identifiers, then retry with a narrower supported request.';
const rateHint = 'Wait for the reported retry interval, then repeat the same euparl tool call.';
const selected = { sitting_id: '2025-01-15', decision_id: 'MTG-PL-2025-01-15-DEC-900001' };
const snapshotOf = (data: Record<string, unknown>) =>
  z.object({ snapshot: z.string() }).parse(data.page).snapshot;
/** Upstream paths a network fake received, in request order. */
const requestPaths = (fetcher: ReturnType<typeof installToolHttp>) =>
  fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname);
afterEach(() => vi.useRealTimers());

describe('euparl_get_plenary_votes contract', () => {
  it.each([
    [
      { sitting_id: '2025-01-15', document_id: '../unsafe' },
      'document_id "../unsafe" is not a document identifier or citation.',
      'Call euparl_search_documents in search mode for canonical document_id values, then retry; pass a question citation such as E-000003/2025 to euparl_list_questions as question_id.',
    ],
    [
      { ...selected, mode: 'decision', mep_id: 'https://evil.example/person/1' },
      'mep_id "https://evil.example/person/1" is not a person identifier. Accepted forms: a decimal person ID (124867), person/124867, or https://data.europarl.europa.eu/person/124867.',
      "Call euparl_search_meps with name_contains for the member's mep_id, then retry with it as mep_id.",
    ],
  ] as const)(
    'rejects invalid added identifier filters %j before HTTP',
    async (input, message, hint) => {
      const fetcher = installToolHttp(() => envelopeResponse([]));
      const failure = await runToolContract(getPlenaryVotesTool, input);
      expectErrorTwin(failure, 'invalid_filter', hint);
      expect(contractText(failure)).toContain(message);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  /** Live shape of MTG-PL-2019-01-14-DEC-100087: each voter array holds only "person/". */
  const unnamedDecision = {
    id: 'eli/dl/event/MTG-PL-2019-01-14-DEC-100087',
    type: 'Vote',
    activity_date: '2019-01-14',
    activity_id: 'MTG-PL-2019-01-14-DEC-100087',
    activity_label: { fr: 'Ordre du jour du lundi - demande du groupe Verts/ALE' },
    decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
    had_voter_abstention: ['person/'],
    had_voter_against: ['person/'],
    had_voter_favor: ['person/'],
    number_of_votes_abstention: 18,
    number_of_votes_against: 153,
    number_of_votes_favor: 143,
    recorded_in_a_realization_of: ['eli/dl/doc/PV-8-2019-01-14-RCV-ITM-001'],
  };
  /** An ordinary roll call on the same sitting, as 2019-03-27 mixes both shapes. */
  const namedDecision = {
    ...decisionRecord,
    id: 'eli/dl/event/MTG-PL-2019-01-14-DEC-100088',
    activity_id: 'MTG-PL-2019-01-14-DEC-100088',
    activity_date: '2019-01-14',
  };
  const unnamedNotice =
    'Parliament publishes voter entries that name no person (person/ with no identifier) on some decisions; they are left out of voters, voter_counts and mep_position, and favor, against and abstention keep the published tallies.';
  it('pages a sitting mixing decisions whose voter entries name no person with ordinary roll calls', async () => {
    installToolHttp(() => envelopeResponse([unnamedDecision, namedDecision]));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2019-01-14' }),
    );
    expect(data.decisions).toMatchObject([
      {
        decision_id: 'MTG-PL-2019-01-14-DEC-100087',
        favor: 143,
        against: 153,
        abstention: 18,
        voter_counts: [
          { position: 'favor', count: 0 },
          { position: 'against', count: 0 },
          { position: 'abstention', count: 0 },
        ],
      },
      {
        decision_id: 'MTG-PL-2019-01-14-DEC-100088',
        voter_counts: [
          { position: 'favor', count: 2 },
          { position: 'against', count: 1 },
          { position: 'abstention', count: 0 },
          { position: 'intended_favor', count: 1 },
          { position: 'intended_against', count: 1 },
          { position: 'intended_abstention', count: 1 },
        ],
      },
    ]);
    expect(data.notice).toContain(unnamedNotice);
  });
  it('reads a decision whose voter entries name no person and pages no voter for it', async () => {
    installToolHttp(() => envelopeResponse([unnamedDecision, namedDecision]));
    const decision = { sitting_id: '2019-01-14', decision_id: unnamedDecision.activity_id };
    const record = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...decision, mode: 'decision' }),
    );
    expect(record).toMatchObject({
      decision: { decision_id: 'MTG-PL-2019-01-14-DEC-100087', favor: 143 },
    });
    expect(record.notice).toContain(unnamedNotice);
    const voters = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...decision,
        mode: 'voters',
        position: 'favor',
      }),
    );
    expect(voters).toMatchObject({ voters: [], available: true, totalCount: 0 });
    expect(voters.notice).toContain(unnamedNotice);
    const named = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2019-01-14',
        decision_id: namedDecision.activity_id,
        mode: 'voters',
        position: 'favor',
      }),
    );
    expect(named.voters).toEqual([{ mep_id: '900000001' }, { mep_id: '900000002' }]);
    expect(String(named.notice ?? '')).not.toContain(unnamedNotice);
  });
  it('preserves decision rows and valid documents alongside a malformed relation', async () => {
    installToolHttp(() =>
      envelopeResponse([
        decisionRecord,
        {
          ...namedDecision,
          decided_on_a_realization_of: ['eli/dl/doc/A 10', 'eli/dl/doc/A-10-2024-0001'],
        },
      ]),
    );
    const result = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-01-15' }),
    );
    expect(result).toMatchObject({
      decisions: [
        { decision_id: decisionRecord.activity_id },
        { decision_id: namedDecision.activity_id, document_ids: ['A-10-2024-0001'] },
      ],
    });
    expect(result.notice).toContain(`"eli/dl/doc/A 10" on ${namedDecision.activity_id}`);
  });
  it.each(['900000001', 'person/900000001', 'https://data.europarl.europa.eu/person/900000001'])(
    'returns independent recorded and intended membership for %s without a roster request',
    async (mep_id) => {
      const fetcher = installToolHttp(() =>
        envelopeResponse([
          {
            ...decisionRecord,
            had_voter_against: ['person/900000001'],
            had_voter_intended_favor: undefined,
            had_voter_intended_against: [],
            had_voter_intended_abstention: ['person/900000001'],
          },
        ]),
      );
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'decision', mep_id }),
      );
      expect(data).toMatchObject({
        appliedFilters: { mep_id: '900000001' },
        decision: {
          mep_position: {
            recorded: {
              positions: ['favor', 'against'],
              unavailable_positions: [],
              availability: 'published',
            },
            intended: {
              positions: ['abstention'],
              unavailable_positions: ['favor'],
              availability: 'partial',
            },
          },
        },
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it('preserves unpublished member positions and published empty arrays', async () => {
    installToolHttp(() =>
      envelopeResponse([
        {
          id: decisionRecord.id,
          had_voter_favor: [],
          had_voter_against: [],
          had_voter_abstention: [],
        },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'decision',
        mep_id: '999999999',
      }),
    );
    expect(data).toMatchObject({
      decision: {
        mep_position: {
          recorded: { positions: [], unavailable_positions: [], availability: 'published' },
          intended: {
            positions: [],
            unavailable_positions: ['favor', 'against', 'abstention'],
            availability: 'unavailable',
          },
        },
      },
    });
    installToolHttp(() => envelopeResponse([{ id: decisionRecord.id }]));
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...selected,
          mode: 'decision',
          mep_id: '999999999',
        }),
      ),
    ).toMatchObject({
      decision: {
        mep_position: {
          recorded: {
            positions: [],
            unavailable_positions: ['favor', 'against', 'abstention'],
            availability: 'unavailable',
          },
        },
      },
    });
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'decision', mep_id: ' ' }),
      ).decision,
    ).not.toHaveProperty('mep_position');
    installToolHttp(() => envelopeResponse([decisionRecord]));
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...selected,
          mode: 'decision',
          mep_id: '999999999',
        }),
      ),
    ).toMatchObject({
      decision: {
        mep_position: {
          recorded: { positions: [], availability: 'published' },
          intended: { positions: [], availability: 'published' },
        },
      },
    });
  });
  it('filters the complete sitting by exact or hyphen-boundary document relations before paging', async () => {
    const fetcher = installToolHttp(() =>
      envelopeResponse([
        { ...decisionRecord, decided_on_a_realization_of: 'eli/dl/doc/OTHER' },
        {
          ...decisionRecord,
          id: 'eli/dl/event/DEC-2',
          activity_id: 'DEC-2',
          decided_on_a_realization_of: { id: 'eli/dl/doc/A-9-2023-0188-AM-808' },
        },
        {
          ...decisionRecord,
          id: 'eli/dl/event/DEC-3',
          activity_id: 'DEC-3',
          decided_on_a_realization_of: [],
          recorded_in_a_realization_of: ['eli/dl/doc/A-9-2023-0188'],
        },
      ]),
    );
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: selected.sitting_id,
        document_id: 'https://data.europarl.europa.eu/eli/dl/doc/A-9-2023-0188',
        limit: 1,
        language: 'pl',
      }),
    );
    expect(first).toMatchObject({
      totalCount: 2,
      appliedFilters: { document_id: 'A-9-2023-0188' },
      decisions: [
        {
          decision_id: 'DEC-2',
          label: { language: 'en', value: 'Example amendment' },
          document_ids: ['A-9-2023-0188-AM-808'],
          recording_document_ids: ['PV-10-2025-01-15-RCV-ITM-001'],
        },
      ],
      page: { returned: 1, next_offset: 1 },
    });
    expect(first.notice).toContain('Requested language pl unavailable');
    const snapshot = snapshotOf(first);
    const second = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: selected.sitting_id,
        document_id: 'A-9-2023-0188',
        language: 'pl',
        offset: 1,
        limit: 1,
        snapshot,
      }),
    );
    expect(second).toMatchObject({
      decisions: [
        { decision_id: 'DEC-3', document_ids: [], recording_document_ids: ['A-9-2023-0188'] },
      ],
      page: { has_more: false },
    });
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: selected.sitting_id,
          document_id: 'A-9-2023-0188',
          language: 'pl',
          offset: 20,
          snapshot,
        }),
      ),
    ).toMatchObject({ decisions: [], totalCount: 2, page: { has_more: false } });
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: selected.sitting_id,
        document_id: 'A-9-2023-018',
        language: 'pl',
        snapshot,
      }),
      'snapshot_changed',
      snapshotHint,
    );
    const empty = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: selected.sitting_id,
        document_id: 'A-9-2023-018',
      }),
    );
    expect(empty).toMatchObject({ decisions: [], totalCount: 0 });
    expect(empty.notice).toBe(
      'No decisions matched document_id in the complete sitting. Remove document_id to inspect all published decisions.',
    );
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it('discovers sittings and forwards only year and page parameters', async () => {
    const fetcher = installToolHttp(() =>
      Response.json({
        data: [
          {
            id: 'eli/dl/event/MTG-PL-2025-01-15',
            activity_id: 'MTG-PL-2025-01-15',
            activity_date: '2025-01-15',
            activity_label: { fr: 'Séance exemple' },
          },
        ],
        meta: { total: 2 },
      }),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'sittings',
        year: 2025,
        limit: 1,
        language: 'fr',
      }),
    );
    expect(data).toMatchObject({
      mode: 'sittings',
      sittings: [
        {
          sitting_id: 'MTG-PL-2025-01-15',
          date: '2025-01-15',
          label: { value: 'Séance exemple', language: 'fr' },
          source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15',
        },
      ],
      totalCount: 2,
      page: { offset: 0, limit: 1, returned: 1, next_offset: 1 },
    });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v2/meetings');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      year: '2025',
      offset: '0',
      limit: '1',
      format: 'application/ld+json',
    });
  });
  it('dates sittings published only under the typed-literal key with their written calendar day', async () => {
    // 2014–2019 meeting rows: xsd:dateTime at local midnight, +01:00 in winter and +02:00 in summer.
    installToolHttp(() =>
      envelopeResponse([
        {
          id: 'eli/dl/event/MTG-PL-2019-01-14',
          'eli-dl:activity_date': { '@value': '2019-01-14T00:00:00+01:00', type: 'xsd:dateTime' },
        },
        {
          id: 'eli/dl/event/MTG-PL-2019-07-02',
          'eli-dl:activity_date': { '@value': '2019-07-02T00:00:00+02:00', type: 'xsd:dateTime' },
        },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { mode: 'sittings', year: 2019 }),
    );
    expect(data.sittings).toEqual([
      {
        sitting_id: 'MTG-PL-2019-01-14',
        date: '2019-01-14',
        source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2019-01-14',
      },
      {
        sitting_id: 'MTG-PL-2019-07-02',
        date: '2019-07-02',
        source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2019-07-02',
      },
    ]);
  });

  it.each([
    '2025-01-15',
    'MTG-PL-2025-01-15',
    'eli/dl/event/MTG-PL-2025-01-15',
    'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15',
  ])('normalizes sitting %s and keeps compact decisions compact', async (sitting_id) => {
    const fetcher = installToolHttp(() => envelopeResponse([decisionRecord]));
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, { sitting_id }));
    expect(data.decisions).toEqual([
      {
        decision_id: 'MTG-PL-2025-01-15-DEC-900001',
        label: { value: 'Example amendment', language: 'en' },
        document_ids: ['A-10-2025-900001'],
        recording_document_ids: ['PV-10-2025-01-15-RCV-ITM-001'],
        partial_document_ids: [],
        vote_item_ids: [],
        date: '2025-01-15',
        order: '1.0',
        method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
        outcome: 'def/ep-statuses/ADOPTED',
        favor: 2,
        against: 1,
        abstention: 0,
        voter_counts: [
          { position: 'favor', count: 2 },
          { position: 'against', count: 1 },
          { position: 'abstention', count: 0 },
          { position: 'intended_favor', count: 1 },
          { position: 'intended_against', count: 1 },
          { position: 'intended_abstention', count: 1 },
        ],
        source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15-DEC-900001',
      },
    ]);
    expect(data).not.toHaveProperty('decision');
    expect(data).not.toHaveProperty('voters');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v2/meetings/MTG-PL-2025-01-15/decisions');
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: 'application/ld+json' });
  });

  it('returns whole rich text, actual fallback language and explicit document relationships', async () => {
    installToolHttp(() =>
      envelopeResponse([
        {
          ...decisionRecord,
          activity_label: { en: '**literal** `tick`\n[link](https://example.org) \\ end' },
          referenceText: { en: 'Full reference\nsecond line' },
          comment: { en: '``fenced`` comment' },
        },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'decision', language: 'pl' }),
    );
    expect(data.decision).toMatchObject({
      label: { value: '**literal** `tick`\n[link](https://example.org) \\ end', language: 'en' },
      reference_text: { value: 'Full reference\nsecond line', language: 'en' },
      comment: { value: '``fenced`` comment', language: 'en' },
      document_ids: ['A-10-2025-900001'],
      recording_document_ids: ['PV-10-2025-01-15-RCV-ITM-001'],
    });
    expect(data.notice).toBe('Requested language pl unavailable; returned published en text.');
    expect(data).not.toHaveProperty('page');
    expect(data).not.toHaveProperty('voters');
  });

  it.each([
    ['favor', [{ mep_id: '900000001' }, { mep_id: '900000002' }]],
    ['against', [{ mep_id: '900000003' }]],
    ['abstention', []],
    ['intended_favor', [{ mep_id: '900000004' }]],
    ['intended_against', [{ mep_id: '900000005' }]],
    ['intended_abstention', [{ mep_id: '900000006' }]],
  ])('pages independent %s position preserving its published IDs', async (position, voters) => {
    installToolHttp(() => envelopeResponse([decisionRecord]));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'voters', position }),
    );
    expect(data).toMatchObject({
      mode: 'voters',
      sitting_id: 'MTG-PL-2025-01-15',
      decision_id: 'MTG-PL-2025-01-15-DEC-900001',
      position,
      voters,
      available: true,
      page: { returned: Array.isArray(voters) ? voters.length : 0, has_more: false },
    });
    expect(data).not.toHaveProperty('decision');
    expect(data).not.toHaveProperty('voter_resolution');
  });

  it('keeps absent arrays unavailable and absent tallies absent rather than zero', async () => {
    installToolHttp(() =>
      envelopeResponse([
        { id: decisionRecord.id, had_voter_abstention: [], number_of_votes_abstention: 0 },
      ]),
    );
    const missing = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'favor',
      }),
    );
    expect(missing).toMatchObject({
      voters: [],
      available: false,
      notice: 'This voter position array was not published in the response.',
    });
    expect(missing).not.toHaveProperty('totalCount');
    const empty = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'abstention',
      }),
    );
    expect(empty).toMatchObject({ voters: [], available: true, totalCount: 0 });
    const rich = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'decision' }),
    );
    expect(rich.decision).toEqual({
      decision_id: 'MTG-PL-2025-01-15-DEC-900001',
      abstention: 0,
      voter_counts: [{ position: 'abstention', count: 0 }],
      document_ids: [],
      recording_document_ids: [],
      partial_document_ids: [],
      vote_item_ids: [],
      source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15-DEC-900001',
    });
  });

  it('resolves names from the complete explicit term roster and retains unresolved IDs', async () => {
    const fetcher = installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([
            { ...decisionRecord, had_voter_favor: ['person/900000002', 'person/999999999'] },
          ])
        : url.searchParams.has('offset')
          ? Response.json({ data: [rosterRecords[1]], meta: { total: 2 } })
          : Response.json({ data: [rosterRecords[0]], meta: { total: 2, next: 1 } }),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'favor',
        resolve_names: true,
        roster_term: 9,
      }),
    );
    expect(data.voters).toEqual([
      { mep_id: '900000002', name: 'Élodie DEMO' },
      { mep_id: '999999999' },
    ]);
    expect(data.voter_resolution).toEqual({
      scope: 'parliamentary_term',
      term: 9,
      sitting_date: '2025-01-15',
      resolved: 1,
      unresolved: 1,
    });
    expect(data.notice).toBe(
      'Names are published identities in the selected term roster, not proof of spelling or affiliation on the vote date. Some voter identities are unresolved. roster_term must be the term containing the sitting date 2025-01-15; if it is not, retry with that term. For voters still without a name, call euparl_search_meps once with mep_ids set to their mep_ids, mandate_date 2025-01-15 and limit at least their count: it returns each name with the country and political group published that day. That roster leaves out a member on the first day of their mandate and members whose record publishes no MEMBER_PARLIAMENT membership for the date, as well as members not seated then; read an ID it lists in unmatched_mep_ids with euparl_get_mep, section memberships and active_on 2025-01-15.',
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
    const rosterUrl = new URL(String(fetcher.mock.calls[1]?.[0]));
    expect(rosterUrl.pathname).toBe('/api/v2/meps');
    expect(Object.fromEntries(rosterUrl.searchParams)).toEqual({
      'parliamentary-term': '9',
      format: 'application/ld+json',
    });
    expect(data.voters).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ political_group: expect.anything() })]),
    );
  });

  it('names the sitting date in the unresolved-voter routing when the decision publishes no date', async () => {
    installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([
            {
              ...decisionRecord,
              activity_date: undefined,
              had_voter_favor: ['person/999999999'],
            },
          ])
        : envelopeResponse(rosterRecords),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'favor',
        resolve_names: true,
        roster_term: 9,
      }),
    );
    expect(data.voters).toEqual([{ mep_id: '999999999' }]);
    expect(data.voter_resolution).toEqual({
      scope: 'parliamentary_term',
      term: 9,
      resolved: 0,
      unresolved: 1,
    });
    expect(data.notice).toContain(
      'roster_term must be the term containing the sitting date 2025-01-15; if it is not, retry with that term. For voters still without a name, call euparl_search_meps once with mep_ids set to their mep_ids, mandate_date 2025-01-15 and limit at least their count',
    );
  });

  it.each(['decisions', 'voters'] as const)(
    'continues %s whole-item pages and past-end offsets',
    async (mode) => {
      installToolHttp(() =>
        envelopeResponse([decisionRecord, { id: 'eli/dl/event/EXAMPLE-SECOND' }]),
      );
      const input =
        mode === 'decisions'
          ? { sitting_id: selected.sitting_id, mode }
          : { ...selected, mode, position: 'favor' };
      const first = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...input, limit: 1 }),
      );
      expect(first).toMatchObject({
        totalCount: 2,
        page: { next_offset: 1, returned: 1 },
        truncated: true,
        shown: 1,
        cap: 1,
      });
      const snapshot = snapshotOf(first);
      const second = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...input, limit: 1, offset: 1, snapshot }),
      );
      expect(second[mode]).toEqual(
        mode === 'decisions'
          ? [
              {
                decision_id: 'EXAMPLE-SECOND',
                document_ids: [],
                recording_document_ids: [],
                partial_document_ids: [],
                vote_item_ids: [],
                voter_counts: [],
                source_url: 'https://data.europarl.europa.eu/eli/dl/event/EXAMPLE-SECOND',
              },
            ]
          : [{ mep_id: '900000002' }],
      );
      expect(second.page).toMatchObject({ returned: 1, has_more: false, snapshot });
      const past = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...input, offset: 1000, snapshot }),
      );
      expect(past[mode]).toEqual([]);
      expect(past.page).toMatchObject({ returned: 0, has_more: false });
    },
  );

  it('detects voter changes beyond the selected page and changes in scope', async () => {
    let changed = false;
    installToolHttp(() =>
      envelopeResponse([
        {
          ...decisionRecord,
          had_voter_favor: changed
            ? ['person/900000001', 'person/900000003']
            : ['person/900000001', 'person/900000002'],
        },
      ]),
    );
    const input = { ...selected, mode: 'voters', position: 'favor', limit: 1 } as const;
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    const snapshot = snapshotOf(first);
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, language: 'fr', offset: 1, snapshot }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
    changed = true;
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, offset: 1, snapshot }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('detects a changed compact decision beyond the first selected decision', async () => {
    let changed = false;
    installToolHttp(() =>
      envelopeResponse([
        decisionRecord,
        { id: 'eli/dl/event/EXAMPLE-SECOND', number_of_votes_favor: changed ? 1 : 0 },
      ]),
    );
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: selected.sitting_id, limit: 1 }),
    );
    changed = true;
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: selected.sitting_id,
        offset: 1,
        snapshot: snapshotOf(first),
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('detects resolved-name drift beyond the page and counts the entire voter position', async () => {
    let changed = false;
    installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([decisionRecord])
        : envelopeResponse([
            rosterRecords[0],
            { ...rosterRecords[1], label: changed ? 'Changed published name' : 'Élodie DEMO' },
          ]),
    );
    const input = {
      ...selected,
      mode: 'voters',
      position: 'favor',
      resolve_names: true,
      roster_term: 9,
      limit: 1,
    } as const;
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(first.voters).toEqual([{ mep_id: '900000001', name: 'Alex EXAMPLE' }]);
    expect(first.voter_resolution).toEqual({
      scope: 'parliamentary_term',
      term: 9,
      sitting_date: '2025-01-15',
      resolved: 2,
      unresolved: 0,
    });
    expect(first.notice).toBe(
      'Names are published identities in the selected term roster, not proof of spelling or affiliation on the vote date. Continue with offset 1 and the returned snapshot.',
    );
    changed = true;
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...input,
        offset: 1,
        snapshot: snapshotOf(first),
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('does not infer outcomes or unavailable voters from method and tallies', async () => {
    installToolHttp(() =>
      envelopeResponse([
        {
          id: decisionRecord.id,
          decision_method: 'def/ep-decision-methods/VOTE_BY_SHOW_OF_HANDS',
          number_of_votes_favor: 0,
          number_of_votes_against: 10,
          had_voter_favor: ['person/900000001'],
        },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...selected, mode: 'decision' }),
    );
    expect(data.decision).toEqual({
      decision_id: 'MTG-PL-2025-01-15-DEC-900001',
      method: 'def/ep-decision-methods/VOTE_BY_SHOW_OF_HANDS',
      favor: 0,
      against: 10,
      voter_counts: [{ position: 'favor', count: 1 }],
      document_ids: [],
      recording_document_ids: [],
      partial_document_ids: [],
      vote_item_ids: [],
      source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15-DEC-900001',
    });
    const voters = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'favor',
      }),
    );
    expect(voters).toMatchObject({ voters: [{ mep_id: '900000001' }], available: true });
  });

  it('caps sitting discovery and preserves upstream past-end emptiness', async () => {
    const fetcher = installToolHttp((url) =>
      url.searchParams.get('offset') === '1000'
        ? envelopeResponse([])
        : Response.json({ data: [{ id: 'eli/dl/event/MTG-PL-2025-01-15' }], meta: { total: 1 } }),
    );
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { mode: 'sittings', year: 2025, limit: 1001 }),
    );
    expect(first).toMatchObject({
      page: { limit: 1000, returned: 1, has_more: false },
      notice: 'Requested limit normalized to the effective maximum of 1000 sittings.',
    });
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).searchParams.get('limit')).toBe('1000');
    const past = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { mode: 'sittings', year: 2025, offset: 1000 }),
    );
    expect(past).toMatchObject({
      sittings: [],
      page: { offset: 1000, returned: 0, has_more: false },
      notice:
        'The page at offset 1000 returned no sittings. Restart at offset 0 or return to the previous page.',
    });
  });
  it.each([
    [2013, 'Parliament publishes sittings from 2014.'],
    [2014, 'No sittings matched this year. Try another year.'],
  ])('explains an empty sitting year %s at offset zero', async (year, notice) => {
    installToolHttp(() => new Response(null, { status: 204 }));
    expect(
      expectSuccessTwin(await runToolContract(getPlenaryVotesTool, { mode: 'sittings', year })),
    ).toMatchObject({
      sittings: [],
      page: { offset: 0, returned: 0, has_more: false },
      notice,
    });
  });

  it.each([
    ['2013-12-31', undefined, 'Parliament publishes sittings and vote items from 2014.'],
    ['2016-03-09', undefined, 'mode vote_items and the same sitting_id'],
    ['2016-03-09', 'A8-0001/2016', 'mode vote_items and the same sitting_id'],
    ['2019-01-14', undefined, 'mode sittings and year to discover available sittings'],
  ] as const)(
    'routes empty decisions for %s and filter %s by coverage',
    async (sitting_id, document_id, hint) => {
      installToolHttp(() => new Response(null, { status: 404 }));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id, document_id }),
      );
      expect(data.decisions).toEqual([]);
      expect(data.notice).toContain(hint);
      if (sitting_id < '2019-01-14') expect(data.notice).toContain('2019-01-14');
    },
  );

  it.each([
    ['decisions', 100],
    ['voters', 1000],
  ] as const)('pages %s at %i without losing the final item', async (mode, cap) => {
    installToolHttp(() =>
      envelopeResponse(
        mode === 'decisions'
          ? Array.from({ length: cap + 1 }, (_, index) => ({
              id: `eli/dl/event/EXAMPLE-${index}`,
            }))
          : [
              {
                ...decisionRecord,
                had_voter_favor: Array.from(
                  { length: cap + 1 },
                  (_, index) => `person/${900000000 + index}`,
                ),
              },
            ],
      ),
    );
    const input =
      mode === 'decisions'
        ? { sitting_id: selected.sitting_id, mode }
        : { ...selected, mode, position: 'favor' };
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, limit: cap }),
    );
    expect(first[mode]).toHaveLength(cap);
    expect(first).toMatchObject({
      totalCount: cap + 1,
      cap,
      page: { limit: cap, next_offset: cap },
    });
    expect(first.notice).toBe(`Continue with offset ${cap} and the returned snapshot.`);
    const last = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...input,
        offset: cap,
        snapshot: snapshotOf(first),
      }),
    );
    expect(last[mode]).toEqual(
      mode === 'decisions'
        ? [
            {
              decision_id: 'EXAMPLE-100',
              document_ids: [],
              recording_document_ids: [],
              partial_document_ids: [],
              vote_item_ids: [],
              voter_counts: [],
              source_url: 'https://data.europarl.europa.eu/eli/dl/event/EXAMPLE-100',
            },
          ]
        : [{ mep_id: '900001000' }],
    );
  });

  it('returns a 618-voter position in one call without continuation', async () => {
    const decision_id = 'MTG-PL-2024-03-13-DEC-166086';
    const favor = Array.from({ length: 618 }, (_, index) => `person/${910000000 + index}`);
    const fetcher = installToolHttp(() =>
      envelopeResponse([
        {
          ...decisionRecord,
          id: `eli/dl/event/${decision_id}`,
          activity_id: decision_id,
          activity_date: '2024-03-13',
          had_voter_favor: favor,
        },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2024-03-13',
        decision_id,
        mode: 'voters',
        position: 'favor',
        limit: 1000,
      }),
    );
    expect(data.voters).toHaveLength(618);
    expect(data).toMatchObject({
      totalCount: 618,
      page: { offset: 0, limit: 1000, returned: 618, has_more: false },
      voters: expect.arrayContaining([{ mep_id: '910000617' }]),
    });
    expect(data.page).not.toHaveProperty('next_offset');
    expect(data).not.toHaveProperty('notice');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([204, 404])(
    'returns empty decisions for HTTP %i rather than parsing an empty body',
    async (status) => {
      installToolHttp(() => new Response(null, { status }));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: selected.sitting_id,
          decision_id: '',
          position: '',
          snapshot: '',
          language: '',
        }),
      );
      expect(data).toMatchObject({
        decisions: [],
        totalCount: 0,
        page: { returned: 0, has_more: false },
        notice:
          'No decision data was published for this sitting. Call euparl_get_plenary_votes with mode sittings and year to discover available sittings.',
      });
    },
  );

  it.each(['decision', 'voters'] as const)(
    'reports missing decision in %s with exact recovery',
    async (mode) => {
      installToolHttp(() => envelopeResponse([]));
      expectErrorTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...selected,
          mode,
          ...(mode === 'voters' && { position: 'favor' }),
        }),
        'decision_not_found',
        missingHint,
        JsonRpcErrorCode.NotFound,
      );
    },
  );

  it.each([
    [{}, 'Supply sitting_id for the selected mode.'],
    [{ mode: 'sittings' }, 'Supply a four-digit year for mode sittings.'],
    [
      { mode: 'sittings', year: 2025, document_id: 'A-1' },
      'Remove document_id, or select a mode that accepts document_id.',
    ],
    [
      { mode: 'sittings', year: 2025, mep_id: '1' },
      'Remove mep_id, or use mode decisions or decision for member positions.',
    ],
    [
      { ...selected, mode: 'voters', position: 'favor', mep_id: '1' },
      'Remove mep_id, or use mode decisions or decision for member positions.',
    ],
    [
      { ...selected, mode: 'decision', document_id: 'A-1' },
      'Remove document_id, or select a mode that accepts document_id.',
    ],
    [
      { ...selected, mode: 'voters', position: 'favor', document_id: 'A-1' },
      'Remove document_id, or select a mode that accepts document_id.',
    ],
    [
      { mode: 'sittings', year: 2025, sitting_id: '2025-01-15' },
      'Remove sitting_id, or select a mode that accepts sitting_id.',
    ],
    [{ sitting_id: '2025-01-15', year: 2025 }, 'Remove year, or select a mode that accepts year.'],
    [{ ...selected }, 'Remove decision_id, or select a mode that accepts decision_id.'],
    [
      { ...selected, mode: 'decision', limit: 1 },
      'Remove snapshot and use offset 0 with the default limit 20 for detail mode.',
    ],
    [
      { ...selected, mode: 'decision', snapshot: 'invalid' },
      'Remove snapshot and use offset 0 with the default limit 20 for detail mode.',
    ],
    [
      { ...selected, mode: 'voters' },
      'Supply position: favor, against, abstention, intended_favor, intended_against, or intended_abstention.',
    ],
    [
      { ...selected, mode: 'voters', position: 'favor', resolve_names: true },
      'Supply roster_term for the sitting date when resolve_names is true.',
    ],
    [
      { ...selected, mode: 'voters', position: 'favor', roster_term: 9 },
      'Remove roster_term, or set resolve_names true in voters mode.',
    ],
    [
      { sitting_id: '2025-01-15', offset: 1 },
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
    ],
    [
      { sitting_id: '2025-01-15', resolve_names: true, roster_term: 9 },
      'Remove resolve_names and roster_term, or use mode voters with decision_id and position.',
    ],
  ] as const)('rejects incompatible mode fields %j before HTTP', async (input, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, input),
      'invalid_mode_fields',
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [
      { sitting_id: '2025-02-30' },
      'sitting_id "2025-02-30" is not a real calendar date in YYYY-MM-DD form.',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
    [
      { sitting_id: 'MTG-PL-2024-04-31' },
      'sitting_id "MTG-PL-2024-04-31" is not a real calendar date in YYYY-MM-DD form.',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
    [
      { mode: 'vote_items' as const, sitting_id: 'eli/dl/event/MTG-PL-2023-02-29' },
      'sitting_id "eli/dl/event/MTG-PL-2023-02-29" is not a real calendar date in YYYY-MM-DD form.',
      'Pass an existing calendar day as YYYY-MM-DD.',
    ],
    [
      { sitting_id: '2025-01-15', language: 'xx' },
      'Unsupported language filter "xx".',
      'Call euparl_list_reference with topic identifiers for every accepted code, then retry language with one of them.',
    ],
  ])('rejects unsupported semantic filters %j', async (input, message, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const failure = await runToolContract(getPlenaryVotesTool, input);
    expectErrorTwin(failure, 'invalid_filter', hint, JsonRpcErrorCode.ValidationError);
    expect(contractText(failure)).toContain(message);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { sitting_id: 'https://evil.example/2025-01-15' },
    { limit: 2.5 },
    { position: 'nonvoter' },
    { roster_term: 11 },
    { unknown: true },
  ])('rejects schema-invalid fields %j', async (input) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const result = await runToolContract(getPlenaryVotesTool, {
      sitting_id: selected.sitting_id,
      ...input,
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.InvalidParams } },
    });
    expect(contractText(result)).toContain('euparl_get_plenary_votes');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fails incomplete repeated name-resolution roster pages', async () => {
    const fetcher = installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([decisionRecord])
        : Response.json({ data: [rosterRecords[0]], meta: { total: 2 } }),
    );
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...selected,
        mode: 'voters',
        position: 'favor',
        resolve_names: true,
        roster_term: 9,
      }),
      'upstream_paging_stalled',
      stalledHint,
      JsonRpcErrorCode.ServiceUnavailable,
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('shares the operation deadline between decision and roster requests', async () => {
    vi.useFakeTimers();
    const fetcher = installToolHttp((url) => {
      if (url.pathname.endsWith('/decisions')) return envelopeResponse([decisionRecord]);
      vi.setSystemTime(Date.now() + 40_001);
      return envelopeResponse(rosterRecords);
    });
    const result = await runToolContract(getPlenaryVotesTool, {
      ...selected,
      mode: 'voters',
      position: 'favor',
      resolve_names: true,
      roster_term: 9,
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.Timeout } },
    });
    expect(contractText(result)).toContain('40-second deadline');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('stops name resolution when the caller cancels', async () => {
    const controller = new AbortController();
    const fetcher = installToolHttp((url) => {
      if (url.pathname.endsWith('/decisions')) return envelopeResponse([decisionRecord]);
      controller.abort(new DOMException('Stop voter lookup', 'AbortError'));
      return envelopeResponse(rosterRecords);
    });
    const result = await runToolContract(
      getPlenaryVotesTool,
      { ...selected, mode: 'voters', position: 'favor', resolve_names: true, roster_term: 9 },
      { context: { signal: controller.signal } },
    );
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.RequestCancelled } },
    });
    expect(contractText(result)).toContain('Stop voter lookup');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('renders upstream rejection and rate limiting with declared recovery', async () => {
    installToolHttp(() => new Response(null, { status: 400 }));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: selected.sitting_id }),
      'upstream_rejected',
      rejectedHint,
      JsonRpcErrorCode.InvalidParams,
    );
    const fetcher = installToolHttp(() => new Response(null, { status: 429 }));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: selected.sitting_id }),
      'upstream_rate_limited',
      rateHint,
      JsonRpcErrorCode.RateLimited,
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});

describe('euparl_get_plenary_votes decision breakdown', () => {
  const sitting = { sitting_id: '2024-03-13', decision_id: 'MTG-PL-2024-03-13-DEC-900002' };
  const decisionUrl = 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-900002';
  /**
   * Recorded voters across groups and countries: 185974 publishes a null group, 910000010 omits
   * its group, 910000008 its country, and 910000011 has no roster row; intended voters stay out.
   */
  const rollCall = {
    ...decisionRecord,
    id: 'eli/dl/event/MTG-PL-2024-03-13-DEC-900002',
    activity_id: sitting.decision_id,
    activity_date: '2024-03-13',
    number_of_votes_favor: 5,
    number_of_votes_against: 3,
    number_of_votes_abstention: 3,
    had_voter_favor: [
      'person/910000001',
      'person/910000002',
      'person/910000003',
      'person/910000004',
      'person/185974',
    ],
    had_voter_against: ['person/910000006', 'person/910000007', 'person/910000008'],
    had_voter_abstention: ['person/910000009', 'person/910000010', 'person/910000011'],
  };

  it('characterizes decision mode without breakdown: one decisions request and no roster join', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([rollCall]));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...sitting, mode: 'decision' }),
    );
    expect(Object.keys(data).sort()).toEqual([
      'appliedFilters',
      'decision',
      'decision_id',
      'mode',
      'sitting_id',
    ]);
    expect(data.appliedFilters).toEqual({
      mode: 'decision',
      sitting_id: 'MTG-PL-2024-03-13',
      language: 'en',
      decision_id: sitting.decision_id,
    });
    expect(data.decision).toMatchObject({
      favor: 5,
      against: 3,
      abstention: 3,
      voter_counts: [
        { position: 'favor', count: 5 },
        { position: 'against', count: 3 },
        { position: 'abstention', count: 3 },
        { position: 'intended_favor', count: 1 },
        { position: 'intended_against', count: 1 },
        { position: 'intended_abstention', count: 1 },
      ],
      source_url: decisionUrl,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  const member = (id: string, country?: string, group?: string) => ({
    id: `person/${id}`,
    type: 'Person',
    identifier: id,
    label: `Member ${id}`,
    ...(country !== undefined && { 'api:country-of-representation': country }),
    ...(group !== undefined && { 'api:political-group': group }),
  });
  /** The 2024-03-13 roster of the roll call: 910000012 sat without voting, 910000011 is absent. */
  const roster = [
    member('910000001', 'DE', 'The Left'),
    member('910000002', 'DE', 'The Left'),
    member('910000003', 'FR', 'PPE'),
    member('910000004', 'FR', 'S&D'),
    nullGroupOn20200129,
    member('910000006', 'DE', 'The Left'),
    member('910000007', 'DE', 'PPE'),
    member('910000008', undefined, 'ECR'),
    member('910000009', 'FR', 'S&D'),
    member('910000010', 'PL'),
    member('910000012', 'IT', 'Renew'),
  ];
  const decisionFilters = {
    mode: 'decision',
    sitting_id: 'MTG-PL-2024-03-13',
    language: 'en',
    decision_id: sitting.decision_id,
  };
  const breakdownInput = { ...sitting, mode: 'decision', breakdown: true } as const;
  const rollCallHttp = (rosterResponse: (url: URL) => Response) =>
    installToolHttp((url) =>
      url.pathname.endsWith('/decisions') ? envelopeResponse([rollCall]) : rosterResponse(url),
    );
  const positionSums = (rows: Record<string, unknown>[]) =>
    Object.fromEntries(
      (['favor', 'against', 'abstention'] as const).map((position) => [
        position,
        rows.reduce((sum, row) => sum + Number(row[position]), 0),
      ]),
    );
  const unpublishedNotice =
    'breakdown is omitted: this decision does not publish all three recorded voter arrays (favor, against and abstention), as on hand votes, so no roster was read.';
  const unnamedNotice =
    'breakdown is omitted: the recorded voter arrays of this decision name no person, so no roster was read.';
  const rosterFailedNotice =
    'breakdown is omitted: the 2024-03-13 roster could not be read, so the decision is returned without it. Repeat the same call to retry the breakdown.';
  const modeHint = 'Remove breakdown, or use mode decision with sitting_id and decision_id.';

  it('tallies recorded voters by the group and country the dated roster publishes, on both surfaces', async () => {
    // 910000011's member record is unpublished, so it stays unmatched.
    const fetcher = rollCallHttp((url) =>
      url.pathname.endsWith('/meps/910000011')
        ? new Response(null, { status: 404 })
        : envelopeResponse(roster),
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
    const breakdown = z
      .object({
        mandate_date: z.string(),
        political_groups: z.array(z.record(z.string(), z.unknown())),
        countries: z.array(z.record(z.string(), z.unknown())),
        member_record_mep_ids: z.array(z.string()),
        unmatched_mep_ids: z.array(z.string()),
      })
      .strict()
      .parse(data.breakdown);
    expect(breakdown).toEqual({
      mandate_date: '2024-03-13',
      political_groups: [
        { political_group: 'The Left', favor: 2, against: 1, abstention: 0 },
        { political_group: 'PPE', favor: 1, against: 1, abstention: 0 },
        { political_group: 'S&D', favor: 1, against: 0, abstention: 1 },
        { political_group: 'ECR', favor: 0, against: 1, abstention: 0 },
        { favor: 1, against: 0, abstention: 1 },
      ],
      countries: [
        { country: 'DE', favor: 2, against: 2, abstention: 0 },
        { country: 'FR', favor: 2, against: 0, abstention: 1 },
        { country: 'ES', favor: 1, against: 0, abstention: 0 },
        { country: 'PL', favor: 0, against: 0, abstention: 1 },
        { favor: 0, against: 1, abstention: 0 },
      ],
      member_record_mep_ids: [],
      unmatched_mep_ids: ['910000011'],
    });
    // With 910000011's abstention, each table reproduces voter_counts 5/3/3.
    for (const rows of [breakdown.political_groups, breakdown.countries])
      expect(positionSums(rows)).toEqual({ favor: 5, against: 3, abstention: 2 });
    expect(data.appliedFilters).toEqual({ ...decisionFilters, breakdown: true });
    expect(data.notice).toBe(
      '1 recorded voter not on the 2024-03-13 roster is counted in no political_groups or countries row: their member or group record could not be read; unmatched_mep_ids lists it. Repeat the same call to retry; euparl_get_mep reads any member by ID.',
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
    const rosterUrl = new URL(String(fetcher.mock.calls[1]?.[0]));
    expect(rosterUrl.pathname).toBe('/api/v2/meps/show-current');
    expect(Object.fromEntries(rosterUrl.searchParams)).toEqual({
      'mandate-date': '2024-03-13',
      format: 'application/ld+json',
    });
    expect(new URL(String(fetcher.mock.calls[2]?.[0])).pathname).toBe('/api/v2/meps/910000011');
    const plain = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...breakdownInput, breakdown: false }),
    );
    expect(plain.decision).toEqual(data.decision);
    expect(plain).not.toHaveProperty('breakdown');
    expect(plain.appliedFilters).toEqual(decisionFilters);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('keys rows by the published label verbatim and keeps an empty unmatched list without a notice', async () => {
    rollCallHttp(() =>
      envelopeResponse([
        ...roster.map((row) =>
          row.identifier === '910000001' || row.identifier === '910000006'
            ? { ...row, 'api:political-group': 'GUE/NGL' }
            : row,
        ),
        member('910000011', 'GB', 'Verts/ALE'),
      ]),
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
    expect(data.breakdown).toMatchObject({
      political_groups: [
        { political_group: 'GUE/NGL', favor: 1, against: 1, abstention: 0 },
        { political_group: 'PPE', favor: 1, against: 1, abstention: 0 },
        { political_group: 'S&D', favor: 1, against: 0, abstention: 1 },
        { political_group: 'ECR', favor: 0, against: 1, abstention: 0 },
        { political_group: 'The Left', favor: 1, against: 0, abstention: 0 },
        { political_group: 'Verts/ALE', favor: 0, against: 0, abstention: 1 },
        { favor: 1, against: 0, abstention: 1 },
      ],
      unmatched_mep_ids: [],
    });
    expect(data).not.toHaveProperty('notice');
  });

  it.each([
    [
      'a hand vote without voter arrays',
      {
        decision_method: 'def/ep-decision-methods/VOTE_HAND',
        had_voter_favor: undefined,
        had_voter_against: undefined,
        had_voter_abstention: undefined,
      },
      unpublishedNotice,
    ],
    [
      'a decision missing one recorded array',
      { had_voter_abstention: undefined },
      unpublishedNotice,
    ],
    ['a decision missing its favor array', { had_voter_favor: undefined }, unpublishedNotice],
    ['a decision missing its against array', { had_voter_against: undefined }, unpublishedNotice],
    [
      'recorded arrays holding only entries that name no person',
      { had_voter_favor: ['person/'], had_voter_against: ['person/'], had_voter_abstention: [] },
      unnamedNotice,
    ],
    [
      'recorded arrays published empty',
      { had_voter_favor: [], had_voter_against: [], had_voter_abstention: [] },
      unnamedNotice,
    ],
  ])(
    'reads no roster for %s and returns the decision with a notice',
    async (_case, shape, notice) => {
      const fetcher = installToolHttp(() => envelopeResponse([{ ...rollCall, ...shape }]));
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
      expect(data).not.toHaveProperty('breakdown');
      expect(data.decision).toMatchObject({ decision_id: sitting.decision_id, favor: 5 });
      expect(data.appliedFilters).toEqual({ ...decisionFilters, breakdown: true });
      expect(String(data.notice).endsWith(notice)).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it('tallies a decision whose only named recorded voter abstained', async () => {
    const abstentionOnly = {
      ...rollCall,
      had_voter_favor: [],
      had_voter_against: [],
      had_voter_abstention: ['person/910000009'],
    };
    const fetcher = installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([abstentionOnly])
        : envelopeResponse(roster),
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
    expect(data.breakdown).toEqual({
      mandate_date: '2024-03-13',
      political_groups: [{ political_group: 'S&D', favor: 0, against: 0, abstention: 1 }],
      countries: [{ country: 'FR', favor: 0, against: 0, abstention: 1 }],
      member_record_mep_ids: [],
      unmatched_mep_ids: [],
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a 500 after its retries', 4, () => new Response('internal trace', { status: 500 })],
    // A sitting with recorded voters always has a roster: an empty read is no tally of nobody.
    ['an empty (204) answer', 2, () => new Response(null, { status: 204 })],
    ['a missing (404) answer', 2, () => new Response(null, { status: 404 })],
    [
      'a row failing the schema',
      2,
      () => envelopeResponse([...roster, { id: 'person/910000013', 'api:political-group': 5 }]),
    ],
    [
      'the operation deadline expiring',
      2,
      () => {
        vi.setSystemTime(Date.now() + 40_001);
        return envelopeResponse(roster);
      },
    ],
  ] as const)(
    'returns the whole decision without breakdown after %s on the roster read',
    async (_case, requests, rosterResponse) => {
      vi.useFakeTimers();
      const fetcher = rollCallHttp(rosterResponse);
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
      expect(data).not.toHaveProperty('breakdown');
      expect(data.decision).toMatchObject({
        decision_id: sitting.decision_id,
        favor: 5,
        against: 3,
        abstention: 3,
        source_url: decisionUrl,
      });
      expect(data.appliedFilters).toEqual({ ...decisionFilters, breakdown: true });
      expect(data.notice).toBe(rosterFailedNotice);
      expect(fetcher).toHaveBeenCalledTimes(requests);
    },
  );

  it('cuts the roster read at the deadline the decision read started', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const fetcher = installToolHttp((url) => {
      // The roster read starts with 1 ms of the call's 40-second budget left.
      if (url.pathname.endsWith('/decisions')) {
        vi.setSystemTime(start + 39_999);
        return envelopeResponse([rollCall]);
      }
      vi.setSystemTime(start + 40_000);
      return envelopeResponse(roster);
    });
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, breakdownInput));
    expect(data).not.toHaveProperty('breakdown');
    expect(data.notice).toBe(rosterFailedNotice);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an AbortError', () => new DOMException('Stop breakdown', 'AbortError')],
    [
      'a classified cancellation',
      () => new McpError(JsonRpcErrorCode.RequestCancelled, 'Stop breakdown'),
    ],
  ])(
    'fails the call when the caller cancels with %s during the roster read',
    async (_case, reason) => {
      const controller = new AbortController();
      const fetcher = rollCallHttp(() => {
        controller.abort(reason());
        return envelopeResponse(roster);
      });
      const result = await runToolContract(getPlenaryVotesTool, breakdownInput, {
        context: { signal: controller.signal },
      });
      expect(result).toMatchObject({
        isError: true,
        structuredContent: { error: { code: JsonRpcErrorCode.RequestCancelled } },
      });
      expect(contractText(result)).toContain('Stop breakdown');
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );

  it('rethrows a caller cancellation whose reason is an McpError instead of omitting the breakdown', async () => {
    const controller = new AbortController();
    // A classified reason reaches the roster read's catch as an McpError, the class it degrades.
    const reason = new McpError(JsonRpcErrorCode.RequestCancelled, 'Stop breakdown');
    const fetcher = installToolHttp((url, init) => {
      if (url.pathname.endsWith('/decisions')) return envelopeResponse([rollCall]);
      controller.abort(reason);
      init?.signal?.throwIfAborted();
      throw new Error('Cancellation did not reach fetch');
    });
    // runToolContract settles a handler that returns after the abort as RequestCancelled too, so
    // only a direct handler call shows whether the cancellation was rethrown or degraded.
    await expect(
      getPlenaryVotesTool.handler(
        getPlenaryVotesTool.input.parse(breakdownInput),
        createMockContext({ errors: getPlenaryVotesTool.errors, signal: controller.signal }),
      ),
    ).rejects.toBe(reason);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('fails the call on an unclassified roster throw rather than degrading', async () => {
    const fetcher = rollCallHttp(() => {
      throw new RangeError('Roster responder broke an invariant');
    });
    const result = await runToolContract(getPlenaryVotesTool, breakdownInput);
    const { error } = z
      .object({ error: z.object({ message: z.string() }) })
      .strict()
      .parse(result.structuredContent);
    expect(result.isError).toBe(true);
    expect(error.message).toContain('Roster responder broke an invariant');
    expect(contractText(result)).not.toContain(rosterFailedNotice);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    { sitting_id: '2024-03-13' },
    { sitting_id: '2024-03-13', mode: 'vote_items' },
    { sitting_id: '2024-03-13', mode: 'agenda_items' },
    { ...sitting, mode: 'voters', position: 'favor' },
    { mode: 'sittings', year: 2024 },
  ] as const)('rejects breakdown outside decision mode %j before HTTP', async (input) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const failure = await runToolContract(getPlenaryVotesTool, { ...input, breakdown: true });
    expectErrorTwin(failure, 'invalid_mode_fields', modeHint, JsonRpcErrorCode.ValidationError);
    expect(contractText(failure)).toContain('breakdown is supported only in decision mode.');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('treats an explicit false breakdown outside decision mode as unset', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([rollCall]));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2024-03-13', breakdown: false }),
    );
    expect(data.decisions).toMatchObject([{ decision_id: sitting.decision_id }]);
    expect(data.appliedFilters).not.toHaveProperty('breakdown');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('euparl_get_plenary_votes breakdown from member records', () => {
  const sitting = { sitting_id: '2025-01-21', decision_id: 'MTG-PL-2025-01-21-DEC-900003' };
  const input = { ...sitting, mode: 'decision', breakdown: true } as const;
  const decisionsPath = 'meetings/MTG-PL-2025-01-21/decisions';
  const rosterPath = 'meps/show-current';
  const country = (code: string) =>
    `http://publications.europa.eu/resource/authority/country/${code}`;
  /** One published membership row; MEMBER_PARLIAMENT rows carry a role and no classification. */
  const row = (
    id: string,
    organization: string,
    kind: 'mandate' | 'group' | 'institution',
    startDate: string,
    endDate?: string,
    represents?: string,
  ) => ({
    id: `membership/${id}`,
    type: 'Membership',
    organization,
    memberDuring: { startDate, ...(endDate !== undefined && { endDate }) },
    ...(kind === 'mandate'
      ? {
          role: 'def/ep-roles/MEMBER_PARLIAMENT',
          ...(represents !== undefined && { represents: [country(represents)] }),
        }
      : {
          role: 'def/ep-roles/MEMBER',
          membershipClassification: `def/ep-entities/${kind === 'group' ? 'EU_POLITICAL_GROUP' : 'EU_INSTITUTION'}`,
        }),
  });
  const record = (id: string, hasMembership: unknown[]) => ({
    id: `person/${id}`,
    type: 'Person',
    identifier: id,
    label: `Member ${id}`,
    hasMembership,
  });
  /** A mandate starting on the sitting date, the shape meps/253008 publishes from 2024-02-27. */
  const startDay = record('930000001', [
    row('930000001-f-1', 'org/7018', 'group', '2025-01-21'),
    row('930000001-f-2', 'org/ep-10', 'institution', '2025-01-21'),
    row('930000001-m-1', 'org/ep-10', 'mandate', '2025-01-21', undefined, 'SWE'),
  ]);
  /** No term-10 MEMBER_PARLIAMENT row, the shape meps/197445 publishes: a group, no country. */
  const noMandate = record('930000002', [
    row('930000002-m-1', 'org/ep-9', 'mandate', '2019-07-02', '2024-07-15', 'DEU'),
    row('930000002-f-1', 'org/5704', 'group', '2019-07-02', '2024-07-15'),
    row('930000002-f-2', 'org/ep-10', 'institution', '2024-07-16'),
    row('930000002-f-3', 'org/7035', 'group', '2024-07-16'),
  ]);
  /** Another voter of org/7035, whose memberships end on the sitting date (end inclusive). */
  const endDay = record('930000003', [
    row('930000003-f-1', 'org/7035', 'group', '2024-07-16', '2025-01-21'),
    row('930000003-m-1', 'org/ep-10', 'mandate', '2024-07-16', '2025-01-21', 'FRA'),
  ]);
  const members: Record<string, unknown> = {
    '930000001': startDay,
    '930000002': noMandate,
    '930000003': endDay,
  };
  const body = (id: string, label: unknown) => ({
    id: `org/${id}`,
    type: 'Organization',
    identifier: id,
    label,
    classification: 'def/ep-entities/EU_POLITICAL_GROUP',
  });
  const bodies: Record<string, unknown> = {
    '7018': body('7018', 'PPE'),
    '7035': body('7035', 'Renew'),
  };
  const seated = (id: string, code: string, group: string) => ({
    id: `person/${id}`,
    type: 'Person',
    identifier: id,
    label: `Member ${id}`,
    'api:country-of-representation': code,
    'api:political-group': group,
  });
  /** The sitting-date roster, which lists none of the three record voters. */
  const roster = [
    seated('920000001', 'SE', 'PPE'),
    seated('920000002', 'FR', 'Renew'),
    seated('920000003', 'DE', 'S&D'),
  ];
  const rollCall = {
    ...decisionRecord,
    id: `eli/dl/event/${sitting.decision_id}`,
    activity_id: sitting.decision_id,
    activity_date: '2025-01-21',
    number_of_votes_favor: 3,
    number_of_votes_against: 2,
    number_of_votes_abstention: 1,
    had_voter_favor: ['person/920000001', 'person/930000001', 'person/930000002'],
    had_voter_against: ['person/920000002', 'person/930000003'],
    had_voter_abstention: ['person/920000003'],
  };
  /** Two seated voters and 930000002 alone off the roster. */
  const oneOff = {
    ...rollCall,
    had_voter_favor: ['person/920000001', 'person/930000002'],
    had_voter_against: ['person/920000002'],
    had_voter_abstention: [],
  };
  const tail = (path: string) => path.replace('/api/v2/', '');
  /** Each route answers from the shapes above; `overrides` replaces a route by its path. */
  const http = (
    overrides: Record<string, (init: RequestInit | undefined) => Response | Promise<Response>> = {},
    decision: Record<string, unknown> = rollCall,
  ) =>
    installToolHttp((url, init) => {
      const path = tail(url.pathname);
      const override = overrides[path];
      if (override) return override(init);
      if (path === decisionsPath) return envelopeResponse([decision]);
      if (path === rosterPath) return envelopeResponse(roster);
      const member = /^meps\/(\d+)$/.exec(path)?.[1];
      if (member !== undefined && members[member] !== undefined)
        return envelopeResponse([members[member]]);
      const group = /^corporate-bodies\/(\d+)$/.exec(path)?.[1];
      if (group !== undefined && bodies[group] !== undefined)
        return envelopeResponse([bodies[group]]);
      return new Response(null, { status: 404 });
    });
  const pathsOf = (fetcher: ReturnType<typeof installToolHttp>) => requestPaths(fetcher).map(tail);
  const tally = {
    favor: z.number().int(),
    against: z.number().int(),
    abstention: z.number().int(),
  };
  const breakdownOf = (data: Record<string, unknown>) =>
    z
      .object({
        mandate_date: z.string(),
        political_groups: z.array(
          z.object({ political_group: z.string().optional(), ...tally }).strict(),
        ),
        countries: z.array(z.object({ country: z.string().optional(), ...tally }).strict()),
        group_countries: z
          .array(
            z
              .object({
                political_group: z.string().optional(),
                country: z.string().optional(),
                ...tally,
              })
              .strict(),
          )
          .optional(),
        member_record_mep_ids: z.array(z.string()),
        unmatched_mep_ids: z.array(z.string()),
      })
      .strict()
      .parse(data.breakdown);
  /** Per position, each table plus that position's unmatched voters equals voter_counts. */
  const expectPositionsBalance = (
    data: Record<string, unknown>,
    decision: Record<string, unknown> = rollCall,
  ) => {
    const breakdown = breakdownOf(data);
    const counts = new Map(
      z
        .object({
          voter_counts: z.array(z.object({ position: z.string(), count: z.number() })),
        })
        .parse(data.decision)
        .voter_counts.map(({ position, count }) => [position, count]),
    );
    const unmatched = new Set(breakdown.unmatched_mep_ids);
    for (const position of ['favor', 'against', 'abstention'] as const) {
      const ids = z
        .array(z.string())
        .parse(decision[`had_voter_${position}`])
        .map((id) => id.replace('person/', ''));
      const left = ids.filter((id) => unmatched.has(id)).length;
      const tables = [breakdown.political_groups, breakdown.countries, breakdown.group_countries];
      for (const rows of tables) {
        if (!rows) continue;
        expect(rows.reduce((sum, item) => sum + item[position], 0) + left).toBe(
          counts.get(position),
        );
      }
    }
  };
  const allPlaced = {
    mandate_date: '2025-01-21',
    political_groups: [
      { political_group: 'Renew', favor: 1, against: 2, abstention: 0 },
      { political_group: 'PPE', favor: 2, against: 0, abstention: 0 },
      { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
    ],
    countries: [
      { country: 'FR', favor: 0, against: 2, abstention: 0 },
      { country: 'SE', favor: 2, against: 0, abstention: 0 },
      { country: 'DE', favor: 0, against: 0, abstention: 1 },
      { favor: 1, against: 0, abstention: 0 },
    ],
    member_record_mep_ids: ['930000001', '930000002', '930000003'],
    unmatched_mep_ids: [],
  };
  const recordNotice = (count: number) =>
    `${count} recorded ${count === 1 ? 'voter' : 'voters'} not on the 2025-01-21 roster (euparl_search_meps mandate_date 2025-01-21) ${count === 1 ? 'is' : 'are'} counted from their member ${count === 1 ? 'record' : 'records'} and listed in member_record_mep_ids: under the group of the EU_POLITICAL_GROUP membership and the country of the MEMBER_PARLIAMENT membership including 2025-01-21, or in a table's row without a value where the record publishes no single one.`;
  const unreadNotice = (count: number, reason: string) =>
    `${count} recorded ${count === 1 ? 'voter' : 'voters'} not on the 2025-01-21 roster ${count === 1 ? 'is' : 'are'} counted in no political_groups or countries row: ${reason}; unmatched_mep_ids lists ${count === 1 ? 'it' : 'them'}. Repeat the same call to retry; euparl_get_mep reads any member by ID.`;
  const everyoneSeated = {
    ...rollCall,
    had_voter_favor: ['person/920000001'],
    had_voter_against: ['person/920000002'],
    had_voter_abstention: ['person/920000003'],
  };

  it('keeps repeated roster-only breakdowns at two requests each', async () => {
    const fetcher = http({}, everyoneSeated);
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    const second = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(second.breakdown).toEqual(first.breakdown);
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath, decisionsPath, rosterPath]);
  });

  it('reuses completed member and group records on a warm breakdown', async () => {
    const fetcher = http();
    const cold = await runToolContract(getPlenaryVotesTool, input);
    const requestCount = pathsOf(fetcher).length;
    expect(requestCount).toBe(7);
    const warm = await runToolContract(getPlenaryVotesTool, input);
    expect(expectSuccessTwin(warm)).toEqual(expectSuccessTwin(cold));
    expect(contractText(warm)).toEqual(contractText(cold));
    expect(pathsOf(fetcher).slice(requestCount)).toEqual([decisionsPath, rosterPath]);
  });

  it('expires a complete breakdown cache without extending freshness on a hit', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    const fetcher = http({}, oneOff);
    const expectedCold = [decisionsPath, rosterPath, 'meps/930000002', 'corporate-bodies/7035'];
    expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(pathsOf(fetcher)).toEqual(expectedCold);
    vi.setSystemTime(now + breakdownCacheTtlMs - 1);
    expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(pathsOf(fetcher).slice(4)).toEqual([decisionsPath, rosterPath]);
    vi.setSystemTime(now + breakdownCacheTtlMs);
    expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(pathsOf(fetcher).slice(6)).toEqual(expectedCold);
  });

  it('reuses membership intervals on a later date without carrying the ended placement forward', async () => {
    const date = '2025-01-22';
    const decision_id = `MTG-PL-${date}-DEC-900004`;
    const nextPath = `meetings/MTG-PL-${date}/decisions`;
    const nextDecision = {
      ...rollCall,
      id: `eli/dl/event/${decision_id}`,
      activity_id: decision_id,
      activity_date: date,
    };
    const fetcher = http({ [nextPath]: () => envelopeResponse([nextDecision]) });
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(first)).toEqual(allPlaced);
    const second = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, sitting_id: date, decision_id }),
    );
    expect(breakdownOf(second)).toEqual({
      mandate_date: date,
      political_groups: [
        { political_group: 'PPE', favor: 2, against: 0, abstention: 0 },
        { political_group: 'Renew', favor: 1, against: 1, abstention: 0 },
        { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
        { favor: 0, against: 1, abstention: 0 },
      ],
      countries: [
        { country: 'SE', favor: 2, against: 0, abstention: 0 },
        { country: 'DE', favor: 0, against: 0, abstention: 1 },
        { country: 'FR', favor: 0, against: 1, abstention: 0 },
        { favor: 1, against: 1, abstention: 0 },
      ],
      member_record_mep_ids: ['930000001', '930000002', '930000003'],
      unmatched_mep_ids: [],
    });
    expect(pathsOf(fetcher).slice(7)).toEqual([nextPath, rosterPath]);
  });

  it('keeps warm placement available after the deadline reserve blocks a cold member read', async () => {
    vi.useFakeTimers();
    const now = Date.now();
    const fetcher = http({
      'meps/930000001': () => new Response(null, { status: 404 }),
    });
    expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    const coldCount = pathsOf(fetcher).length;
    const mocked = fetcher.getMockImplementation()!;
    fetcher.mockImplementation(async (url, init) => {
      if (new URL(String(url)).pathname.endsWith('/show-current')) vi.setSystemTime(now + 38_500);
      return mocked(url, init);
    });
    const second = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(second)).toMatchObject({
      member_record_mep_ids: ['930000002', '930000003'],
      unmatched_mep_ids: ['930000001'],
    });
    expect(second.notice).toContain('deadline left no time to read their records');
    expectPositionsBalance(second);
    expect(pathsOf(fetcher).slice(coldCount)).toEqual([decisionsPath, rosterPath]);
  });

  it('does not share a cold detail read or cancellation across concurrent callers', async () => {
    const controller = new AbortController();
    const firstRead = Promise.withResolvers<void>();
    let blocked = false;
    const fetcher = http(
      {
        'meps/930000002': (init) => {
          const signal = init?.signal;
          if (!signal) throw new Error('Record read did not receive a signal');
          signal.throwIfAborted();
          if (!blocked) {
            blocked = true;
            firstRead.resolve();
            return new Promise((_, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
          }
          return envelopeResponse([noMandate]);
        },
      },
      oneOff,
    );
    const cancelled = runToolContract(getPlenaryVotesTool, input, {
      context: { signal: controller.signal },
    });
    await firstRead.promise;
    const concurrent = runToolContract(getPlenaryVotesTool, input);
    controller.abort(new DOMException('Cancel one breakdown', 'AbortError'));
    const [failure, success] = await Promise.all([cancelled, concurrent]);
    expect(failure).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.RequestCancelled } },
    });
    expect(contractText(failure)).toContain('Cancel one breakdown');
    expect(breakdownOf(expectSuccessTwin(success))).toMatchObject({
      member_record_mep_ids: ['930000002'],
      unmatched_mep_ids: [],
    });
    expect(pathsOf(fetcher).filter((path) => path === 'meps/930000002')).toHaveLength(2);
  });

  it('adds a joint breakdown without new reads and shows every placement on both surfaces', async () => {
    const fetcher = http();
    const response = await runToolContract(getPlenaryVotesTool, {
      ...input,
      group_countries: true,
    });
    const data = expectSuccessTwin(response);
    expect(data.breakdown).toMatchObject({
      ...allPlaced,
      group_countries: [
        { political_group: 'PPE', country: 'SE', favor: 2, against: 0, abstention: 0 },
        { political_group: 'Renew', country: 'FR', favor: 0, against: 2, abstention: 0 },
        { political_group: 'Renew', favor: 1, against: 0, abstention: 0 },
        { political_group: 'S&D', country: 'DE', favor: 0, against: 0, abstention: 1 },
      ],
    });
    expect(contractText(response)).toContain('result.breakdown.group_countries[0].country');
    expect(data.appliedFilters).toMatchObject({ breakdown: true, group_countries: true });
    expectPositionsBalance(data);
    expect(pathsOf(fetcher)).toHaveLength(7);
  });

  it('joint rows cover missing dimensions, exclude intended and unmatched voters, and roll up both ways', async () => {
    const partial = {
      ...rollCall,
      had_voter_favor: [...rollCall.had_voter_favor, 'person/930000004'],
      had_voter_abstention: [
        ...rollCall.had_voter_abstention,
        'person/930000005',
        'person/930000006',
      ],
      had_voter_intended_against: ['person/930000004', 'person/930000009'],
    };
    http(
      {
        'meps/930000004': () => envelopeResponse([record('930000004', [])]),
        'meps/930000005': () =>
          envelopeResponse([
            record('930000005', [
              row('930000005-m-1', 'org/ep-10', 'mandate', '2025-01-21', undefined, 'POL'),
            ]),
          ]),
      },
      partial,
    );
    const response = await runToolContract(getPlenaryVotesTool, {
      ...input,
      group_countries: true,
    });
    const data = expectSuccessTwin(response);
    const breakdown = breakdownOf(data);
    expect(breakdown.unmatched_mep_ids).toEqual(['930000006']);
    const joint = breakdown.group_countries!;
    expect(joint).toEqual([
      { political_group: 'PPE', country: 'SE', favor: 2, against: 0, abstention: 0 },
      { political_group: 'Renew', country: 'FR', favor: 0, against: 2, abstention: 0 },
      { political_group: 'Renew', favor: 1, against: 0, abstention: 0 },
      { political_group: 'S&D', country: 'DE', favor: 0, against: 0, abstention: 1 },
      { country: 'PL', favor: 0, against: 0, abstention: 1 },
      { favor: 1, against: 0, abstention: 0 },
    ]);
    for (const { political_group, ...counts } of breakdown.political_groups)
      for (const position of ['favor', 'against', 'abstention'] as const)
        expect(
          joint
            .filter((row) => row.political_group === political_group)
            .reduce((sum, row) => sum + row[position], 0),
        ).toBe(counts[position]);
    for (const { country: code, ...counts } of breakdown.countries)
      for (const position of ['favor', 'against', 'abstention'] as const)
        expect(
          joint.filter((row) => row.country === code).reduce((sum, row) => sum + row[position], 0),
        ).toBe(counts[position]);
    expectPositionsBalance(data, partial);
  });

  it('preserves omitted and explicit false joint flags and omits the joint table with an unreadable roster', async () => {
    http({}, everyoneSeated);
    const plain = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    const disabled = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, group_countries: false }),
    );
    expect(disabled).toEqual(plain);
    expect(disabled.breakdown).not.toHaveProperty('group_countries');
    expect(disabled.appliedFilters).not.toHaveProperty('group_countries');

    const fetcher = http({ [rosterPath]: () => new Response(null, { status: 404 }) });
    const unreadable = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...input, group_countries: true }),
    );
    expect(unreadable).not.toHaveProperty('breakdown');
    expect(unreadable.notice).toContain('roster could not be read');
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath]);
  });

  it('rejects the joint table without breakdown before HTTP', async () => {
    const fetcher = http();
    const response = await runToolContract(getPlenaryVotesTool, {
      ...input,
      breakdown: false,
      group_countries: true,
    });
    expectErrorTwin(
      response,
      'invalid_mode_fields',
      'Remove group_countries, or use mode decision with breakdown true.',
      JsonRpcErrorCode.ValidationError,
    );
    expect(pathsOf(fetcher)).toEqual([]);
  });

  it.each(['sittings', 'decisions', 'vote_items', 'agenda_items', 'voters'] as const)(
    'rejects the joint table in %s mode even with breakdown enabled',
    async (mode) => {
      const fetcher = http();
      const response = await runToolContract(getPlenaryVotesTool, {
        ...input,
        mode,
        group_countries: true,
      });
      expectErrorTwin(
        response,
        'invalid_mode_fields',
        'Remove group_countries, or use mode decision with breakdown true.',
        JsonRpcErrorCode.ValidationError,
      );
      expect(pathsOf(fetcher)).toEqual([]);
    },
  );

  it('characterizes a roster holding every recorded voter: two requests and nothing unmatched', async () => {
    const fetcher = http({}, everyoneSeated);
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(data.breakdown).toMatchObject({
      mandate_date: '2025-01-21',
      political_groups: [
        { political_group: 'PPE', favor: 1, against: 0, abstention: 0 },
        { political_group: 'Renew', favor: 0, against: 1, abstention: 0 },
        { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
      ],
      unmatched_mep_ids: [],
    });
    expect(data).not.toHaveProperty('notice');
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath]);
  });

  it('lists no record voter and makes no extra request when the roster holds every voter', async () => {
    const fetcher = http({}, everyoneSeated);
    const result = await runToolContract(getPlenaryVotesTool, input);
    const data = expectSuccessTwin(result);
    expect(breakdownOf(data)).toMatchObject({ member_record_mep_ids: [], unmatched_mep_ids: [] });
    expect(contractText(result)).toContain('result.breakdown.member_record_mep_ids: []');
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath]);
  });

  it('counts voters the roster omits from their member records, one read each and one per group, on both surfaces', async () => {
    const fetcher = http();
    const result = await runToolContract(getPlenaryVotesTool, input);
    const data = expectSuccessTwin(result);
    expect(breakdownOf(data)).toEqual(allPlaced);
    expectPositionsBalance(data);
    expect(data.notice).toBe(recordNotice(3));
    expect(pathsOf(fetcher)).toEqual([
      decisionsPath,
      rosterPath,
      'meps/930000001',
      'corporate-bodies/7018',
      'meps/930000002',
      'corporate-bodies/7035',
      'meps/930000003',
    ]);
    for (const [url] of fetcher.mock.calls.slice(2))
      expect(Object.fromEntries(new URL(String(url)).searchParams)).toEqual({
        format: 'application/ld+json',
      });
    expect(contractText(result)).toContain(
      'result.breakdown.member_record_mep_ids[2]: ` "930000003" `',
    );
  });

  it('words the notice for one record voter in the singular', async () => {
    http({}, oneOff);
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(data)).toMatchObject({
      member_record_mep_ids: ['930000002'],
      unmatched_mep_ids: [],
    });
    expect(data.notice).toBe(recordNotice(1));
  });

  it.each([
    ['a 404', () => new Response(null, { status: 404 })],
    ['an empty (204) answer', () => new Response(null, { status: 204 })],
    ['a rejected request (400)', () => new Response('bad', { status: 400 })],
    ['a forbidden request (403)', () => new Response('forbidden', { status: 403 })],
    ['an unprocessable request (422)', () => new Response('unprocessable', { status: 422 })],
    [
      'a 429 asking for a 30-second wait, read once',
      () => new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }),
    ],
    ['a 500, read once', () => new Response('internal trace', { status: 500 })],
    [
      'an HTML bot-check page answered 200',
      () =>
        new Response('<!doctype html><title>Just a moment...</title>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    ],
    [
      'a network failure, read once',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'a record failing the schema',
      () => envelopeResponse([{ ...noMandate, hasMembership: 'membership/930000002-m-1' }]),
    ],
    [
      'a record of another person',
      () => envelopeResponse([{ ...noMandate, id: 'person/930000009' }]),
    ],
    ['two records', () => envelopeResponse([noMandate, noMandate])],
  ])(
    'leaves a voter whose member-record read meets %s unmatched and counts the rest',
    async (_case, answer) => {
      let attempts = 0;
      const fetcher = http({
        'meps/930000002': () => (attempts++ === 0 ? answer() : envelopeResponse([noMandate])),
      });
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(breakdownOf(data)).toEqual({
        mandate_date: '2025-01-21',
        political_groups: [
          { political_group: 'PPE', favor: 2, against: 0, abstention: 0 },
          { political_group: 'Renew', favor: 0, against: 2, abstention: 0 },
          { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
        ],
        countries: [
          { country: 'FR', favor: 0, against: 2, abstention: 0 },
          { country: 'SE', favor: 2, against: 0, abstention: 0 },
          { country: 'DE', favor: 0, against: 0, abstention: 1 },
        ],
        member_record_mep_ids: ['930000001', '930000003'],
        unmatched_mep_ids: ['930000002'],
      });
      expectPositionsBalance(data);
      expect(data.notice).toBe(
        `${recordNotice(2)} ${unreadNotice(1, 'their member or group record could not be read')}`,
      );
      expect(pathsOf(fetcher)).toEqual([
        decisionsPath,
        rosterPath,
        'meps/930000001',
        'corporate-bodies/7018',
        'meps/930000002',
        'meps/930000003',
        'corporate-bodies/7035',
      ]);
      const recovered = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(breakdownOf(recovered)).toEqual(allPlaced);
      expect(pathsOf(fetcher).slice(7)).toEqual([decisionsPath, rosterPath, 'meps/930000002']);
    },
  );

  it.each([
    ['a 500, read once', () => new Response('internal trace', { status: 500 })],
    ['a 404', () => new Response(null, { status: 404 })],
    [
      'a 429 asking for a 30-second wait, read once',
      () => new Response('slow down', { status: 429, headers: { 'retry-after': '30' } }),
    ],
    [
      'an HTML bot-check page answered 200',
      () =>
        new Response('<!doctype html><title>Just a moment...</title>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    ],
    [
      'a network failure, read once',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'a label published per language',
      () => envelopeResponse([body('7035', { en: 'Renew Europe' })]),
    ],
    ['no label', () => envelopeResponse([{ id: 'org/7035' }])],
    ['a record of another body', () => envelopeResponse([body('7036', 'Renew')])],
  ])(
    'leaves every voter of a group whose record meets %s unmatched, reading it once',
    async (_case, answer) => {
      let attempts = 0;
      const fetcher = http({
        'corporate-bodies/7035': () =>
          attempts++ === 0 ? answer() : envelopeResponse([bodies['7035']]),
      });
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(breakdownOf(data)).toEqual({
        mandate_date: '2025-01-21',
        political_groups: [
          { political_group: 'PPE', favor: 2, against: 0, abstention: 0 },
          { political_group: 'Renew', favor: 0, against: 1, abstention: 0 },
          { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
        ],
        countries: [
          { country: 'SE', favor: 2, against: 0, abstention: 0 },
          { country: 'DE', favor: 0, against: 0, abstention: 1 },
          { country: 'FR', favor: 0, against: 1, abstention: 0 },
        ],
        member_record_mep_ids: ['930000001'],
        unmatched_mep_ids: ['930000002', '930000003'],
      });
      expectPositionsBalance(data);
      expect(data.notice).toBe(
        `${recordNotice(1)} ${unreadNotice(2, 'their member or group records could not be read')}`,
      );
      expect(pathsOf(fetcher)).toEqual([
        decisionsPath,
        rosterPath,
        'meps/930000001',
        'corporate-bodies/7018',
        'meps/930000002',
        'corporate-bodies/7035',
        'meps/930000003',
      ]);
      const recovered = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(breakdownOf(recovered)).toEqual(allPlaced);
      expect(pathsOf(fetcher).slice(7)).toEqual([
        decisionsPath,
        rosterPath,
        'corporate-bodies/7035',
      ]);
    },
  );

  const tableOf = (group: string | undefined, code: string | undefined) => ({
    political_groups:
      group === 'Renew'
        ? [
            { political_group: 'Renew', favor: 1, against: 1, abstention: 0 },
            { political_group: 'PPE', favor: 1, against: 0, abstention: 0 },
          ]
        : [
            { political_group: 'PPE', favor: 1, against: 0, abstention: 0 },
            { political_group: 'Renew', favor: 0, against: 1, abstention: 0 },
            { favor: 1, against: 0, abstention: 0 },
          ],
    countries:
      code === 'DE'
        ? [
            { country: 'DE', favor: 1, against: 0, abstention: 0 },
            { country: 'FR', favor: 0, against: 1, abstention: 0 },
            { country: 'SE', favor: 1, against: 0, abstention: 0 },
          ]
        : [
            { country: 'FR', favor: 0, against: 1, abstention: 0 },
            { country: 'SE', favor: 1, against: 0, abstention: 0 },
            { favor: 1, against: 0, abstention: 0 },
          ],
  });
  it.each([
    [
      'group memberships of two groups including the date',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16'),
        row('930000002-f-4', 'org/7018', 'group', '2025-01-21'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'DEU'),
      ],
      undefined,
      'DE',
    ],
    [
      'a group membership that ended the day before',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16', '2025-01-20'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'DEU'),
      ],
      undefined,
      'DE',
    ],
    [
      'a group membership starting the day after',
      [
        row('930000002-f-3', 'org/7035', 'group', '2025-01-22'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'DEU'),
      ],
      undefined,
      'DE',
    ],
    [
      'a represents code outside the country table',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'CHE'),
      ],
      'Renew',
      undefined,
    ],
    [
      'mandates representing two countries',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'DEU'),
        row('930000002-m-3', 'org/ep-10', 'mandate', '2025-01-01', undefined, 'AUT'),
      ],
      'Renew',
      undefined,
    ],
    [
      'a mandate publishing no represents',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16'),
      ],
      'Renew',
      undefined,
    ],
    [
      'two rows of one group including the date, a role change',
      [
        row('930000002-f-3', 'org/7035', 'group', '2024-07-16', '2025-01-21'),
        row('930000002-f-4', 'org/7035', 'group', '2025-01-21'),
        row('930000002-m-2', 'org/ep-10', 'mandate', '2024-07-16', undefined, 'DEU'),
      ],
      'Renew',
      'DE',
    ],
  ])('counts a record voter with %s in the right rows', async (_case, memberships, group, code) => {
    const fetcher = http(
      { 'meps/930000002': () => envelopeResponse([record('930000002', memberships)]) },
      oneOff,
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(data)).toEqual({
      mandate_date: '2025-01-21',
      ...tableOf(group, code),
      member_record_mep_ids: ['930000002'],
      unmatched_mep_ids: [],
    });
    expectPositionsBalance(data, oneOff);
    // A group record is read only for the one group a member record names for the date.
    expect(pathsOf(fetcher)).toEqual([
      decisionsPath,
      rosterPath,
      'meps/930000002',
      ...(group === undefined ? [] : ['corporate-bodies/7035']),
    ]);
  });

  it('never takes the country from citizenship or another term', async () => {
    http(
      { 'meps/930000002': () => envelopeResponse([{ ...noMandate, citizenship: country('DEU') }]) },
      oneOff,
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(data)).toEqual({
      mandate_date: '2025-01-21',
      ...tableOf('Renew', undefined),
      member_record_mep_ids: ['930000002'],
      unmatched_mep_ids: [],
    });
  });

  it('stops starting record reads once the remaining deadline cannot cover one', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const fetcher = http({
      'meps/930000001': () => {
        // 1.5 s of the call's 40-second budget remain after this read: too little for another.
        vi.setSystemTime(start + 38_500);
        return envelopeResponse([startDay]);
      },
    });
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(data)).toMatchObject({
      political_groups: [
        { political_group: 'PPE', favor: 1, against: 0, abstention: 0 },
        { political_group: 'Renew', favor: 0, against: 1, abstention: 0 },
        { political_group: 'S&D', favor: 0, against: 0, abstention: 1 },
      ],
      member_record_mep_ids: [],
      unmatched_mep_ids: ['930000001', '930000002', '930000003'],
    });
    expectPositionsBalance(data);
    expect(data.notice).toBe(
      unreadNotice(3, "the call's 40-second deadline left no time to read their records"),
    );
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath, 'meps/930000001']);
  });

  it('degrades a record read the deadline cuts off and starts no further read', async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const fetcher = http({
      'meps/930000001': () => {
        vi.setSystemTime(start + 40_001);
        return envelopeResponse([startDay]);
      },
    });
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(breakdownOf(data)).toMatchObject({
      member_record_mep_ids: [],
      unmatched_mep_ids: ['930000001', '930000002', '930000003'],
    });
    expectPositionsBalance(data);
    expect(data.notice).toBe(
      unreadNotice(
        3,
        "the records of 1 could not be read and the call's 40-second deadline left no time to read the other 2",
      ),
    );
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath, 'meps/930000001']);
  });

  it('returns the decision when a member-record body stalls until the operation deadline aborts it', async () => {
    let now = 1_000_000;
    const deadline = new AbortController();
    // Headers arrive, then the body sends one chunk and never another until the deadline fires.
    const stalled = () => {
      setTimeout(() => {
        now += 40_001;
        deadline.abort(new DOMException('The operation timed out.', 'TimeoutError'));
      }, 0);
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"data":[{"id":"person/9300'));
            deadline.signal.addEventListener(
              'abort',
              () => controller.error(deadline.signal.reason),
              {
                once: true,
              },
            );
          },
        }),
        { status: 200, headers: { 'content-type': 'application/ld+json' } },
      );
    };
    const fetcher = http({ 'meps/930000001': stalled });
    initEuParliamentService({
      fetch: fetcher,
      wait: async () => {},
      timeout: () => deadline.signal,
      now: () => now,
    });
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(data.decision).toMatchObject({ decision_id: sitting.decision_id });
    expect(breakdownOf(data)).toMatchObject({
      member_record_mep_ids: [],
      unmatched_mep_ids: ['930000001', '930000002', '930000003'],
    });
    expectPositionsBalance(data);
    expect(data.notice).toBe(
      unreadNotice(
        3,
        "the records of 1 could not be read and the call's 40-second deadline left no time to read the other 2",
      ),
    );
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath, 'meps/930000001']);
  });

  it.each([
    ['an AbortError on a member-record read', 'meps/930000002', 'AbortError'],
    ['a classified cancellation on a member-record read', 'meps/930000002', 'classified'],
    ['an AbortError on a group-record read', 'corporate-bodies/7035', 'AbortError'],
  ] as const)('fails the call when the caller cancels with %s', async (_case, path, kind) => {
    const controller = new AbortController();
    const fetcher = http({
      [path]: () => {
        controller.abort(
          kind === 'AbortError'
            ? new DOMException('Stop records', 'AbortError')
            : new McpError(JsonRpcErrorCode.RequestCancelled, 'Stop records'),
        );
        return envelopeResponse([path.startsWith('meps/') ? noMandate : bodies['7035']]);
      },
    });
    const result = await runToolContract(getPlenaryVotesTool, input, {
      context: { signal: controller.signal },
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.RequestCancelled } },
    });
    expect(contractText(result)).toContain('Stop records');
    expect(pathsOf(fetcher).at(-1)).toBe(path);
  });

  it('rethrows a caller cancellation whose reason is an McpError instead of leaving the voter unmatched', async () => {
    const controller = new AbortController();
    const reason = new McpError(JsonRpcErrorCode.RequestCancelled, 'Stop records');
    const fetcher = http({
      'meps/930000001': () => {
        controller.abort(reason);
        return envelopeResponse([startDay]);
      },
    });
    await expect(
      getPlenaryVotesTool.handler(
        getPlenaryVotesTool.input.parse(input),
        createMockContext({ errors: getPlenaryVotesTool.errors, signal: controller.signal }),
      ),
    ).rejects.toBe(reason);
    expect(pathsOf(fetcher)).toEqual([decisionsPath, rosterPath, 'meps/930000001']);
  });

  it('fails the call on an unclassified throw during a record read', async () => {
    http({
      'meps/930000002': () => {
        throw new RangeError('Record responder broke an invariant');
      },
    });
    const result = await runToolContract(getPlenaryVotesTool, input);
    expect(result.isError).toBe(true);
    expect(contractText(result)).toContain('Record responder broke an invariant');
  });

  it('advertises unmatched_mep_ids as voters whose records went unread, the deadline included', () => {
    const described = z.object({ description: z.string() });
    const advertised = z
      .object({
        properties: z.object({
          breakdown: z.object({
            properties: z.object({
              unmatched_mep_ids: described,
              member_record_mep_ids: described,
            }),
          }),
        }),
      })
      .parse(z.toJSONSchema(getPlenaryVotesTool.output, { io: 'output' })).properties
      .breakdown.properties;
    // The unread notice names the deadline as a reason; the advertised field must not narrow it.
    expect(advertised.unmatched_mep_ids.description).toContain(
      'whose member or group record could not be read or the deadline cut off',
    );
  });
});

const decisionPage = z.object({
  decisions: z.array(z.object({ decision_id: z.string() })),
  page: z.object({
    offset: z.number(),
    limit: z.number(),
    returned: z.number(),
    has_more: z.boolean(),
    next_offset: z.number().optional(),
    snapshot: z.string(),
  }),
  notice: z.string().optional(),
});
type DecisionPage = z.infer<typeof decisionPage>;

/** Follow page.next_offset and the snapshot from the first page until has_more is false. */
async function walkDecisions(input: Record<string, unknown>) {
  const pages: { data: DecisionPage; structured: Record<string, unknown>; text: string }[] = [];
  let next = input;
  while (pages.length < 20) {
    const result = await runToolContract(getPlenaryVotesTool, next);
    const structured = expectSuccessTwin(result);
    const data = decisionPage.parse(structured);
    pages.push({ data, structured, text: contractText(result) });
    if (!data.page.has_more) return pages;
    expect(data.page.next_offset).toBeDefined();
    next = { ...input, offset: data.page.next_offset, snapshot: data.page.snapshot };
  }
  throw new Error('Decision walk did not end within 20 pages.');
}
/** Decisions with large relation arrays must remain whole on both surfaces. */
const sizedDecision = (index: number, documents: number) => ({
  id: `eli/dl/event/MTG-PL-2024-03-13-DEC-${index}`,
  activity_id: `MTG-PL-2024-03-13-DEC-${index}`,
  decided_on_a_realization_of: Array.from(
    { length: documents },
    (_, item) => `eli/dl/doc/A-9-2024-0001-AM-${String(item).padStart(4, '0')}`,
  ),
  decided_on_a_part_of_a_realization_of: Array.from(
    { length: 250 },
    (_, item) => `eli/dl/doc/A-9-2024-0002-AM-${item}`,
  ),
  inverse_consists_of: Array.from({ length: 250 }, (_, item) => `eli/dl/event/VOTE-${item}`),
});

describe('euparl_get_plenary_votes caller-sized decisions', () => {
  it('walks changing page sizes past the former character budget without gaps or lost relations', async () => {
    const sitting = Array.from({ length: 107 }, (_, i) =>
      i < 2 ? sizedDecision(i, 420) : { id: `eli/dl/event/MTG-PL-2024-03-13-DEC-${i}` },
    );
    installToolHttp(() => envelopeResponse(sitting));
    const firstResult = await runToolContract(getPlenaryVotesTool, {
      sitting_id: '2024-03-13',
      limit: 103,
    });
    const first = expectSuccessTwin(firstResult);
    expect(first.decisions).toHaveLength(103);
    expect(first.page).toMatchObject({ limit: 103, returned: 103, next_offset: 103 });
    expect(contractText(firstResult).length).toBeGreaterThan(100_000);
    expect(contractText(firstResult)).toContain('result.decisions[1].document_ids[419]');
    expect(contractText(firstResult)).toContain('result.decisions[1].partial_document_ids[249]');
    expect(contractText(firstResult)).toContain('result.decisions[1].vote_item_ids[249]');
    const last = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2024-03-13',
        limit: 7,
        offset: 103,
        snapshot: snapshotOf(first),
      }),
    );
    expect(last.decisions).toHaveLength(4);
    expect(last.page).toMatchObject({ limit: 7, returned: 4, has_more: false });
    expect(last).not.toHaveProperty('notice');
    const walked = await walkDecisions({ sitting_id: '2024-03-13', limit: 1000 });
    expect(walked).toHaveLength(1);
    expect(walked[0]?.data.decisions.map(({ decision_id }) => decision_id)).toEqual(
      Array.from({ length: 107 }, (_, i) => `MTG-PL-2024-03-13-DEC-${i}`),
    );
  });
});

const voteItem = (number: number) => `eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-${number}`;
const decision1217 = (number: number, relations: Record<string, unknown>) => ({
  id: `eli/dl/event/MTG-PL-2025-12-17-DEC-${number}`,
  activity_id: `MTG-PL-2025-12-17-DEC-${number}`,
  activity_date: '2025-12-17',
  ...relations,
});
/** Shapes published on 2025-12-17: decided-on, part-of and recording relations under vote items. */
const sitting1217 = [
  decision1217(182634, {
    activity_label: { en: 'A10-0244/2025 – Andrzej Buła – Am 1' },
    decided_on_a_realization_of: 'eli/dl/doc/A-10-2025-0244-AM-001',
    inverse_consists_of: [voteItem(978508)],
  }),
  decision1217(182635, {
    activity_label: { en: 'A10-0244/2025 – Andrzej Buła – Am 2' },
    decided_on_a_realization_of: 'eli/dl/doc/A-10-2025-0244-AM-002',
    inverse_consists_of: [voteItem(978508)],
  }),
  decision1217(182797, {
    activity_label: {
      en: 'A10-0244/2025 – Andrzej Buła – Motion for a resolution (as a whole)',
    },
    recorded_in_a_realization_of: 'eli/dl/doc/PV-10-2025-12-17-RCV-ITM-021',
    inverse_consists_of: [voteItem(978508)],
  }),
  decision1217(182800, {
    decided_on_a_realization_of: 'eli/dl/doc/A-10-2025-0195-AM-001',
    inverse_consists_of: [voteItem(978310)],
  }),
  decision1217(182811, {
    activity_label: { en: 'Text as a whole' },
    decided_on_a_part_of_a_realization_of: 'eli/dl/doc/A-10-2025-0195-AM-27',
    inverse_consists_of: [voteItem(978310)],
  }),
  decision1217(182840, {
    activity_label: { en: 'Recital 17' },
    decided_on_a_part_of_a_realization_of: 'eli/dl/doc/A-10-2025-0195-AM-27',
    inverse_consists_of: [voteItem(978310)],
  }),
  decision1217(182855, { inverse_consists_of: [voteItem(978310)] }),
];
const ids = (data: Record<string, unknown>) =>
  decisionPage.parse(data).decisions.map(({ decision_id }) => decision_id.slice(-6));
const steering = (items: string) =>
  `document_id left out other decisions of the vote items it matched: ${items}. Pass a vote item as vote_item_id without document_id to read all of its decisions.`;

describe('euparl_get_plenary_votes part-of and vote-item relations', () => {
  it('matches document_id through part-of relations and names the vote items it left decisions out of', async () => {
    installToolHttp(() => envelopeResponse(sitting1217));
    const report = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2025-12-17',
        document_id: 'A-10-2025-0195',
        limit: 100,
      }),
    );
    expect(ids(report)).toEqual(['182800', '182811', '182840']);
    expect(report.totalCount).toBe(3);
    expect(report.notice).toBe(steering('MTG-PL-2025-12-17-VOT-ITM-978310 (1 of 4 left out)'));
    expect(z.array(z.unknown()).parse(report.decisions)[1]).toEqual({
      decision_id: 'MTG-PL-2025-12-17-DEC-182811',
      label: { value: 'Text as a whole', language: 'en' },
      document_ids: [],
      recording_document_ids: [],
      partial_document_ids: ['A-10-2025-0195-AM-27'],
      vote_item_ids: ['MTG-PL-2025-12-17-VOT-ITM-978310'],
      date: '2025-12-17',
      voter_counts: [],
      source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-12-17-DEC-182811',
    });
    const amendments = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2025-12-17',
        document_id: 'A-10-2025-0244',
      }),
    );
    expect(ids(amendments)).toEqual(['182634', '182635']);
    expect(amendments.notice).toBe(steering('MTG-PL-2025-12-17-VOT-ITM-978508 (1 of 3 left out)'));
    const rich = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2025-12-17',
        mode: 'decision',
        decision_id: 'MTG-PL-2025-12-17-DEC-182840',
      }),
    );
    expect(rich.decision).toMatchObject({
      document_ids: [],
      partial_document_ids: ['A-10-2025-0195-AM-27'],
      vote_item_ids: ['MTG-PL-2025-12-17-VOT-ITM-978310'],
    });
  });

  it.each([
    'MTG-PL-2025-12-17-VOT-ITM-978508',
    'eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-978508',
    'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-978508',
  ])('selects every decision of vote item %s', async (vote_item_id) => {
    const fetcher = installToolHttp(() => envelopeResponse(sitting1217));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-12-17', vote_item_id }),
    );
    expect(ids(data)).toEqual(['182634', '182635', '182797']);
    expect(data).toMatchObject({
      totalCount: 3,
      appliedFilters: { vote_item_id: 'MTG-PL-2025-12-17-VOT-ITM-978508' },
    });
    expect(data).not.toHaveProperty('notice');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('intersects vote_item_id with document_id and keeps it in the snapshot scope', async () => {
    installToolHttp(() => envelopeResponse(sitting1217));
    const input = {
      sitting_id: '2025-12-17',
      vote_item_id: 'MTG-PL-2025-12-17-VOT-ITM-978310',
      document_id: 'A-10-2025-0195-AM-27',
      limit: 1,
    };
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    expect(ids(first)).toEqual(['182811']);
    expect(first).toMatchObject({
      totalCount: 2,
      appliedFilters: {
        document_id: 'A-10-2025-0195-AM-27',
        vote_item_id: 'MTG-PL-2025-12-17-VOT-ITM-978310',
      },
      notice: 'Continue with offset 1 and the returned snapshot.',
    });
    const snapshot = snapshotOf(first);
    expect(
      ids(
        expectSuccessTwin(
          await runToolContract(getPlenaryVotesTool, { ...input, offset: 1, snapshot }),
        ),
      ),
    ).toEqual(['182840']);
    const { vote_item_id: _dropped, ...withoutVoteItem } = input;
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { ...withoutVoteItem, offset: 1, snapshot }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('caps the steering notice at five named vote items and counts the rest', async () => {
    installToolHttp(() =>
      envelopeResponse(
        Array.from({ length: 14 }, (_, index) =>
          decision1217(190000 + index, {
            ...(index % 2 === 0 && {
              decided_on_a_realization_of: `eli/dl/doc/A-10-2025-0300-AM-${index}`,
            }),
            inverse_consists_of: [voteItem(979000 + Math.floor(index / 2))],
          }),
        ),
      ),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2025-12-17',
        document_id: 'A-10-2025-0300',
      }),
    );
    expect(data.notice).toBe(
      steering(
        `${[0, 1, 2, 3, 4].map((item) => `MTG-PL-2025-12-17-VOT-ITM-97900${item} (1 of 2 left out)`).join(', ')}, and 2 more vote items (2 decisions left out; each decision row lists its vote_item_ids)`,
      ),
    );
  });

  it.each([
    { mode: 'sittings', year: 2025 },
    { ...selected, mode: 'decision' },
    { ...selected, mode: 'voters', position: 'favor' },
  ] as const)('rejects vote_item_id outside decisions mode %j before HTTP', async (input) => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...input,
        vote_item_id: 'MTG-PL-2025-01-15-VOT-ITM-1',
      }),
      'invalid_mode_fields',
      'Remove vote_item_id, or select a mode that accepts vote_item_id.',
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [
      'MTG-PL-2025-12-17-VOT-ITM-978508',
      '2025-12-16',
      'vote_item_id "MTG-PL-2025-12-17-VOT-ITM-978508" belongs to the 2025-12-17 sitting, not to sitting_id "2025-12-16"; both must name the same sitting.',
    ],
    [
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-978508',
      'MTG-PL-2025-12-16',
      'vote_item_id "https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-978508" belongs to the 2025-12-17 sitting, not to sitting_id "MTG-PL-2025-12-16"; both must name the same sitting.',
    ],
  ])(
    'rejects vote item %s dated off sitting %s before HTTP, quoting both values',
    async (vote_item_id, sitting_id, message) => {
      const fetcher = installToolHttp(() => envelopeResponse(sitting1217));
      const result = await runToolContract(getPlenaryVotesTool, { sitting_id, vote_item_id });
      expectErrorTwin(
        result,
        'invalid_filter',
        'Retry with sitting_id 2025-12-17, the date in vote_item_id.',
        JsonRpcErrorCode.ValidationError,
      );
      expect(result.structuredContent).toMatchObject({ error: { message } });
      expect(contractText(result)).toContain(message);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('rejects a vote item outside the public event namespace at the schema', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([]));
    const result = await runToolContract(getPlenaryVotesTool, {
      sitting_id: '2025-12-17',
      vote_item_id: 'https://evil.example/eli/dl/event/MTG-PL-2025-12-17-VOT-ITM-1',
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: JsonRpcErrorCode.InvalidParams } },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [{ document_id: 'A-9-2023-0188' }, 'document_id'],
    [{ vote_item_id: 'MTG-PL-2023-06-14-VOT-ITM-939243' }, 'vote_item_id'],
    [
      { document_id: 'A-9-2023-0188', vote_item_id: 'MTG-PL-2023-06-14-VOT-ITM-939243' },
      'document_id and vote_item_id',
    ],
  ] as const)(
    'points %j to decision labels on a sitting without report or vote-item relations',
    async (filters, names) => {
      installToolHttp(() =>
        envelopeResponse([
          {
            id: 'eli/dl/event/MTG-PL-2023-06-14-DEC-1',
            activity_id: 'MTG-PL-2023-06-14-DEC-1',
            activity_label: { en: 'A9-0188/2023 – Example Rapporteur – Am 808' },
            recorded_in_a_realization_of: 'eli/dl/doc/PV-9-2023-06-14-RCV-ITM-001',
          },
        ]),
      );
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id: '2023-06-14', ...filters }),
      );
      expect(data).toMatchObject({ decisions: [], totalCount: 0 });
      expect(data.notice).toBe(
        `No decision in this sitting publishes a decided-on, part-of or vote-item relation, so a report or vote item cannot select its decisions. Remove ${names} and use label_contains with the report's citation as decision labels write it (a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022), or, when no decision label carries it, with words of the vote item's title from mode vote_items and language set to the title's language. Matching label text does not establish a final vote.`,
      );
    },
  );

  it.each([
    [
      { document_id: 'A-10-2025-0999' },
      "No decisions matched document_id in the complete sitting. A vote can decide on no document: pass the procedure's PLENARY_VOTE_RESULTS event id as vote_item_id, or remove document_id to inspect all published decisions.",
    ],
    [
      { vote_item_id: 'MTG-PL-2025-12-17-VOT-ITM-970000' },
      'No decision in this sitting belongs to vote_item_id. Remove vote_item_id to inspect all published decisions.',
    ],
    [
      { vote_item_id: 'MTG-PL-2025-12-17-VOT-ITM-978508', document_id: 'A-10-2025-0195' },
      "No decision of vote_item_id matched document_id. Remove document_id to read the vote item's 3 decisions.",
    ],
  ] as const)('names the filter that matched nothing in %j', async (filters, notice) => {
    installToolHttp(() => envelopeResponse(sitting1217));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-12-17', ...filters }),
    );
    expect(data).toMatchObject({ decisions: [], totalCount: 0, notice });
  });

  it.each([
    [404, { document_id: 'A-8-2018-0400' }],
    [404, { vote_item_id: 'MTG-PL-2018-12-12-VOT-ITM-000001' }],
    [204, { vote_item_id: 'MTG-PL-2018-12-12-VOT-ITM-000001', document_id: 'A-8-2018-0400' }],
  ] as const)(
    'routes a filtered HTTP %i sitting %j before decision coverage to the minutes',
    async (status, filters) => {
      installToolHttp(() => new Response(null, { status }));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id: '2018-12-12', ...filters }),
      );
      expect(data).toMatchObject({
        decisions: [],
        totalCount: 0,
        notice:
          'Parliament publishes no decision records for sittings before 2019-01-14. Call euparl_get_plenary_votes with mode vote_items and the same sitting_id. Open its recording_document_ids with euparl_search_documents mode get for the minutes.',
      });
    },
  );
  it('characterizes omitted member projection and intact relations', async () => {
    installToolHttp(() => envelopeResponse([decisionRecord]));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-01-15' }),
    );
    expect(data.decisions).toEqual([
      expect.objectContaining({ decision_id: 'MTG-PL-2025-01-15-DEC-900001' }),
    ]);
    expect(data.decisions).toEqual([
      expect.not.objectContaining({ mep_position: expect.anything() }),
    ]);
  });
  it('projects members and selects literal normalized labels before paging', async () => {
    const fetcher = installToolHttp(() =>
      envelopeResponse([
        { ...decisionRecord, activity_label: { en: 'Report A9–0179/2022 (text   AS A WHOLE)' } },
        { ...decisionRecord, activity_id: 'OTHER', activity_label: { en: 'Other' } },
      ]),
    );
    const wire = await runToolContract(getPlenaryVotesTool, {
      sitting_id: '2025-01-15',
      mep_id: 'person/900000001',
      label_contains: ' A9-0179/2022   (TEXT as a whole) ',
      limit: 1,
    });
    const data = expectSuccessTwin(wire);
    expect(data).toMatchObject({
      totalCount: 1,
      appliedFilters: { mep_id: '900000001', label_contains: 'a9-0179/2022 (text as a whole)' },
      decisions: [
        {
          label: { value: 'Report A9–0179/2022 (text   AS A WHOLE)' },
          mep_position: { recorded: { positions: ['favor'], availability: 'published' } },
        },
      ],
      page: { has_more: false },
    });
    expect(contractText(wire)).toContain('mep_position.recorded');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([
    [{}, 'in this sitting'],
    [{ document_id: 'A-1' }, 'within the selected document filter'],
    [{ vote_item_id: 'MTG-PL-2025-01-15-VOT-ITM-1' }, 'within the selected vote-item filter'],
    [
      { document_id: 'A-1', vote_item_id: 'MTG-PL-2025-01-15-VOT-ITM-1' },
      'within the selected document and vote-item filters',
    ],
  ])(
    'names only the supplied scope when relations matched but the label excluded them %j',
    async (filters, scope) => {
      installToolHttp(() =>
        envelopeResponse([
          {
            ...decisionRecord,
            activity_label: { en: 'Report' },
            decided_on_a_realization_of: 'eli/dl/doc/A-1',
            inverse_consists_of: 'eli/dl/event/MTG-PL-2025-01-15-VOT-ITM-1',
          },
        ]),
      );
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: '2025-01-15',
          ...filters,
          label_contains: 'different',
        }),
      );
      expect(data).toMatchObject({
        decisions: [],
        totalCount: 0,
        notice: `No published decision label matched label_contains ${scope}. Remove or change label_contains (in decision labels a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022; a label without the report citation can carry words of the vote item's title from mode vote_items instead, matched with language set to the title's language); matching text does not establish a final vote.`,
      });
    },
  );
  it('folds diacritics, non-decomposing Latin letters, and typographic quotes in decision labels while keeping punctuation literal', async () => {
    const records = [
      {
        ...decisionRecord,
        activity_id: 'MTG-PL-2023-07-12-DEC-1',
        activity_label: { en: 'A9-0220/2023 - César Luena - Commission proposal' },
      },
      {
        ...decisionRecord,
        activity_id: 'MTG-PL-2024-03-13-DEC-2',
        activity_label: {
          en: 'A9-0188/2023 - Brando Benifei, Dragoş Tudorache - Provisional agreement',
        },
      },
      {
        ...decisionRecord,
        activity_id: 'MTG-PL-2024-04-24-DEC-3',
        activity_label: { en: 'A9-0164/2024 - Kosma Złotowski - Am 12' },
      },
      {
        ...decisionRecord,
        activity_id: 'MTG-PL-2024-04-24-DEC-4',
        activity_label: {
          en: 'A9-0116/2022 - “Europe’s” § 25/2 — « Union » & lʼaccord',
        },
      },
    ];
    installToolHttp(() => envelopeResponse(records));
    for (const [asciiQuery, publishedQuery, expectedId, expectedLabel] of [
      ['Cesar Luena', 'César Luena', 'MTG-PL-2023-07-12-DEC-1', records[0]!.activity_label.en],
      [
        'Dragos Tudorache',
        'Dragoş Tudorache',
        'MTG-PL-2024-03-13-DEC-2',
        records[1]!.activity_label.en,
      ],
      ['Zlotowski', 'Złotowski', 'MTG-PL-2024-04-24-DEC-3', records[2]!.activity_label.en],
      [
        '"Europe\'s" § 25/2 - « Union » & l\'accord',
        '“Europe’s” § 25/2 — « Union » & lʼaccord',
        'MTG-PL-2024-04-24-DEC-4',
        records[3]!.activity_label.en,
      ],
    ] as const) {
      const ascii = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: '2024-04-24',
          label_contains: asciiQuery,
        }),
      );
      const published = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: '2024-04-24',
          label_contains: publishedQuery,
        }),
      );
      expect(ascii.decisions).toEqual([
        expect.objectContaining({
          decision_id: expectedId,
          label: { value: expectedLabel, language: 'en' },
        }),
      ]);
      expect(published.decisions).toEqual(ascii.decisions);
      expect(ascii.appliedFilters).toEqual(published.appliedFilters);
      expect((ascii.page as { snapshot?: string }).snapshot).toBe(
        (published.page as { snapshot?: string }).snapshot,
      );
    }
    // Punctuation, digits, slashes, and guillemets remain literal.
    for (const nonMatch of ['A9 0116 2022', '" Union "']) {
      const miss = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          sitting_id: '2024-04-24',
          label_contains: nonMatch,
        }),
      );
      expect(miss).toMatchObject({ decisions: [], totalCount: 0 });
    }
  });
  it.each([
    ['decisions', '\u0301'],
    ['decisions', '\u0301 \u0308'],
    ['decisions', '´'],
    ['vote_items', '\u0301'],
    ['vote_items', '´'],
  ] as const)(
    'rejects %s label_contains %j that folds to empty with invalid_filter before HTTP',
    async (mode, label_contains) => {
      const fetcher = installToolHttp(() => envelopeResponse([]));
      const result = await runToolContract(getPlenaryVotesTool, {
        mode,
        sitting_id: '2025-01-15',
        label_contains,
      });
      expectErrorTwin(
        result,
        'invalid_filter',
        'Include at least one non-combining character in label_contains, or omit label_contains to list every item.',
        JsonRpcErrorCode.ValidationError,
      );
      expect(contractText(result)).toContain(`label_contains ${JSON.stringify(label_contains)}`);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
  it('routes a citation no decision label carries to the vote item title words in their language', async () => {
    const fetcher = installToolHttp(() =>
      envelopeResponse([
        {
          id: 'eli/dl/event/MTG-PL-2020-01-29-DEC-112101',
          activity_id: 'MTG-PL-2020-01-29-DEC-112101',
          activity_label: {
            en: 'Agreement on the withdrawal of the United Kingdom 29/01/2020 18:35:28.000',
            fr: 'Accord sur le retrait du Royaume-Uni',
          },
          recorded_in_a_realization_of: 'eli/dl/doc/PV-9-2020-01-29-RCV-ITM-004',
        },
      ]),
    );
    const cited = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2020-01-29',
        label_contains: 'A9-0004/2020',
      }),
    );
    expect(cited).toMatchObject({ decisions: [], totalCount: 0 });
    expect(cited.notice).toBe(
      "No published decision label matched label_contains in this sitting. Remove or change label_contains (in decision labels a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022; a label without the report citation can carry words of the vote item's title from mode vote_items instead, matched with language set to the title's language); matching text does not establish a final vote.",
    );
    const titled = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2020-01-29',
        label_contains: 'retrait du Royaume-Uni',
        language: 'fr',
      }),
    );
    expect(titled).toMatchObject({
      totalCount: 1,
      decisions: [
        {
          decision_id: 'MTG-PL-2020-01-29-DEC-112101',
          label: { value: 'Accord sur le retrait du Royaume-Uni', language: 'fr' },
        },
      ],
    });
    expect(titled).not.toHaveProperty('notice');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([
    [
      {},
      {
        positions: [],
        unavailable_positions: ['favor', 'against', 'abstention'],
        availability: 'unavailable',
      },
    ],
    [
      { had_voter_favor: [] },
      { positions: [], unavailable_positions: ['against', 'abstention'], availability: 'partial' },
    ],
    [
      { had_voter_favor: [], had_voter_against: [], had_voter_abstention: [] },
      { positions: [], unavailable_positions: [], availability: 'published' },
    ],
    [
      { had_voter_favor: ['person/1'], had_voter_against: ['person/1'], had_voter_abstention: [] },
      { positions: ['favor', 'against'], unavailable_positions: [], availability: 'published' },
    ],
  ])('preserves member availability and conflicts %j', async (voters, recorded) => {
    installToolHttp(() =>
      envelopeResponse([
        { id: decisionRecord.id, ...voters, had_voter_intended_abstention: ['person/1'] },
      ]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-01-15', mep_id: '1' }),
    );
    expect(data.decisions).toEqual([
      expect.objectContaining({
        mep_position: {
          recorded,
          intended: {
            positions: ['abstention'],
            unavailable_positions: ['favor', 'against'],
            availability: 'partial',
          },
        },
      }),
    ]);
  });
  it.each([
    ['a9−0179/2022', { en: 'A9—0179/2022' }, 1],
    ['as   A whole', { en: '(text as a whole)' }, 1],
    ['[.*]', { en: 'literal [.*] label' }, 1],
    ['[.*]', { en: 'other text' }, 0],
    ['report', undefined, 0],
    ['rapport', { fr: 'Rapport' }, 1],
    ['  ', undefined, 1],
  ] as const)(
    'matches label %s literally with source language preserved',
    async (label_contains, activity_label, totalCount) => {
      installToolHttp(() => envelopeResponse([{ id: decisionRecord.id, activity_label }]));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-01-15', label_contains }),
      );
      expect(data.totalCount).toBe(totalCount);
      expect(data.decisions).toHaveLength(totalCount);
      if (label_contains.trim() === '')
        expect(data.appliedFilters).not.toHaveProperty('label_contains');
      if (activity_label && 'fr' in activity_label)
        expect(data).toMatchObject({
          decisions: [{ label: { language: 'fr', value: 'Rapport' } }],
        });
    },
  );
  it('combines filters before paging, scopes normalized selectors and handles an offset past the end', async () => {
    installToolHttp(() =>
      envelopeResponse(
        Array.from({ length: 3 }, (_, index) => ({
          ...decisionRecord,
          activity_id: `DEC-${index}`,
          activity_label: { en: index === 0 ? 'other' : 'Report – final' },
          inverse_consists_of: 'eli/dl/event/MTG-PL-2025-01-15-VOT-ITM-1',
          decided_on_a_realization_of: 'eli/dl/doc/A-1',
        })),
      ),
    );
    const filters = {
      sitting_id: '2025-01-15',
      document_id: 'A-1',
      vote_item_id: 'MTG-PL-2025-01-15-VOT-ITM-1',
      mep_id: '1',
      label_contains: ' report - FINAL ',
      limit: 1,
    };
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, filters));
    expect(first).toMatchObject({
      totalCount: 2,
      decisions: [{ decision_id: 'DEC-1' }],
      page: { next_offset: 1 },
    });
    const snapshot = (first.page as { snapshot: string }).snapshot;
    const second = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...filters,
        label_contains: 'REPORT — final',
        mep_id: 'person/1',
        snapshot,
        offset: 1,
      }),
    );
    expect(second).toMatchObject({
      decisions: [{ decision_id: 'DEC-2' }],
      page: { has_more: false, snapshot },
    });
    const past = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...filters, snapshot, offset: 10 }),
    );
    expect(past).toMatchObject({
      decisions: [],
      totalCount: 2,
      page: { returned: 0, has_more: false },
    });
    for (const changed of [{ mep_id: '2' }, { label_contains: 'report' }]) {
      expectErrorTwin(
        await runToolContract(getPlenaryVotesTool, { ...filters, ...changed, snapshot, offset: 1 }),
        'snapshot_changed',
        'Repeat the same tool call with offset 0 and no snapshot, then use the returned snapshot for continuation.',
      );
    }
  });
  it.each([
    { mode: 'sittings', year: 2025 },
    { mode: 'decision', sitting_id: '2025-01-15', decision_id: 'DEC-1' },
    { mode: 'voters', sitting_id: '2025-01-15', decision_id: 'DEC-1', position: 'favor' },
  ] as const)(
    'rejects meaningful label selection outside decisions before HTTP %j',
    async (input) => {
      const fetcher = installToolHttp(() => envelopeResponse([]));
      expectErrorTwin(
        await runToolContract(getPlenaryVotesTool, { ...input, label_contains: 'report' }),
        'invalid_mode_fields',
        'Remove label_contains, or select a mode that accepts label_contains.',
      );
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
});

const sitting0313 = 'eli/dl/event/MTG-PL-2024-03-13';
const item0313 = (number: number) => `${sitting0313}-VOT-ITM-${number}`;
const decisions0313 = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => `${sitting0313}-DEC-${from + index}`);
const plenaryVoteResults = 'def/ep-activities/PLENARY_VOTE_RESULTS';
const published0313 = [941746, 942382, 941852, 941757];
/**
 * Shapes published on 2024-03-13: every vote item embeds its sitting with the complete vote-item
 * list, procedures sit beside it in `inverse_consists_of`, and roll-call requests interleave the
 * items. Relations arrive as arrays, singletons, objects and full URIs; `reverse` reorders each
 * `consists_of` as repeated reads do.
 */
function voteResults0313({
  items = published0313,
  listed = items,
  reverse = false,
}: {
  items?: number[];
  listed?: number[];
  reverse?: boolean;
} = {}) {
  const decisions = (ids: string[]) => (reverse ? ids.toReversed() : ids);
  const sitting = { id: sitting0313, consists_of: listed.map(item0313) };
  const records = new Map<number, Record<string, unknown>>([
    [
      941746,
      {
        id: item0313(941746),
        type: 'Activity',
        activity_id: 'MTG-PL-2024-03-13-VOT-ITM-941746',
        activity_label: {
          fr: 'Orientations pour le budget 2025 – Section III',
          en: 'Guidelines for the 2025 Budget – Section III',
        },
        had_activity_type: plenaryVoteResults,
        based_on_a_realization_of: ['eli/dl/doc/A-9-2024-0068'],
        recorded_in_a_realization_of: ['eli/dl/doc/PV-9-2024-03-13-VOT-ITM-013'],
        consists_of: decisions(decisions0313(166100, 50)),
        inverse_consists_of: [
          sitting,
          { id: 'eli/dl/proc/2023-2220', consists_of: [item0313(941746)] },
        ],
      },
    ],
    [
      942382,
      {
        id: item0313(942382),
        activity_id: 'MTG-PL-2024-03-13-VOT-ITM-942382',
        activity_label: { en: 'Closer ties between the EU and Armenia' },
        had_activity_type: plenaryVoteResults,
        recorded_in_a_realization_of: ['eli/dl/doc/PV-9-2024-03-13-VOT-ITM-022'],
        consists_of: decisions(decisions0313(166200, 17)),
        inverse_consists_of: sitting,
      },
    ],
    [
      941852,
      {
        id: item0313(941852),
        activity_label: { en: 'Reporting requirements in road transport ***I' },
        had_activity_type: plenaryVoteResults,
        based_on_a_realization_of: 'eli/dl/doc/A-9-2024-0033',
        recorded_in_a_realization_of: { id: 'eli/dl/doc/PV-9-2024-03-13-VOT-ITM-005' },
        consists_of: `${sitting0313}-DEC-166300`,
        inverse_consists_of: [sitting, 'https://data.europarl.europa.eu/eli/dl/proc/2023-0361'],
      },
    ],
    [
      941757,
      {
        id: item0313(941757),
        activity_id: 'MTG-PL-2024-03-13-VOT-ITM-941757',
        activity_label: {
          en: 'Artificial Intelligence Act ***I',
          fr: 'Législation sur l’intelligence artificielle ***I',
        },
        had_activity_type: plenaryVoteResults,
        based_on_a_realization_of: ['eli/dl/doc/A-9-2023-0188'],
        recorded_in_a_realization_of: ['eli/dl/doc/PV-9-2024-03-13-VOT-ITM-002'],
        consists_of: [`${sitting0313}-DEC-166051`],
        inverse_consists_of: [
          sitting,
          { id: 'eli/dl/proc/2021-0106', consists_of: [item0313(941757)] },
        ],
      },
    ],
  ]);
  const rollCall = {
    id: `${item0313(941757)}-RCV-1`,
    activity_id: 'MTG-PL-2024-03-13-VOT-ITM-941757-RCV-1',
    activity_label: { en: 'Artificial intelligence: amendments 16, 17, 18' },
    activity_order: '1.0',
    had_activity_type: 'def/ep-activities/REQUEST_VOTE_ROLLCALL',
  };
  const [first, ...rest] = items.flatMap((item) => records.get(item) ?? []);
  return [...(first ? [first] : []), rollCall, ...rest];
}
const source = (id: string) => `https://data.europarl.europa.eu/eli/dl/event/${id}`;
const budgetItem = {
  vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941746',
  label: { value: 'Guidelines for the 2025 Budget – Section III', language: 'en' },
  document_ids: ['A-9-2024-0068'],
  procedure_ids: ['2023-2220'],
  recording_document_ids: ['PV-9-2024-03-13-VOT-ITM-013'],
  decision_count: 50,
  source_url: source('MTG-PL-2024-03-13-VOT-ITM-941746'),
};
const armeniaItem = {
  vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-942382',
  label: { value: 'Closer ties between the EU and Armenia', language: 'en' },
  document_ids: [],
  procedure_ids: [],
  recording_document_ids: ['PV-9-2024-03-13-VOT-ITM-022'],
  decision_count: 17,
  source_url: source('MTG-PL-2024-03-13-VOT-ITM-942382'),
};
const transportItem = {
  vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941852',
  label: { value: 'Reporting requirements in road transport ***I', language: 'en' },
  document_ids: ['A-9-2024-0033'],
  procedure_ids: ['2023-0361'],
  recording_document_ids: ['PV-9-2024-03-13-VOT-ITM-005'],
  decision_count: 1,
  source_url: source('MTG-PL-2024-03-13-VOT-ITM-941852'),
};
const aiActItem = {
  vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941757',
  label: { value: 'Artificial Intelligence Act ***I', language: 'en' },
  document_ids: ['A-9-2023-0188'],
  procedure_ids: ['2021-0106'],
  recording_document_ids: ['PV-9-2024-03-13-VOT-ITM-002'],
  decision_count: 1,
  source_url: source('MTG-PL-2024-03-13-VOT-ITM-941757'),
};
const voteItems0313 = { mode: 'vote_items', sitting_id: '2024-03-13' } as const;
const noVoteItems =
  'No vote items were published for this sitting. Call euparl_get_plenary_votes with mode sittings and year to discover available sittings.';
/** Shapes published on 2019-10-24: French-only titles, reports and procedures, no decision links. */
const voteResults1024 = [834859, 834886].map((number, index) => ({
  id: `eli/dl/event/MTG-PL-2019-10-24-VOT-ITM-${number}`,
  activity_date: '2019-10-24',
  activity_id: `MTG-PL-2019-10-24-VOT-ITM-${number}`,
  activity_label: {
    fr:
      index === 0
        ? 'Situation des personnes LGBTI en Ouganda'
        : 'Aide financière aux États membres',
  },
  based_on_a_realization_of:
    index === 0
      ? ['eli/dl/doc/B-9-2019-0142', 'eli/dl/doc/B-9-2019-0135']
      : ['eli/dl/doc/A-9-2019-0020'],
  had_activity_type: plenaryVoteResults,
  recorded_in_a_realization_of: [`eli/dl/doc/PV-9-2019-10-24-VOT-ITM-00${index + 1}`],
  inverse_consists_of: [
    {
      id: 'eli/dl/event/MTG-PL-2019-10-24',
      consists_of: [
        'eli/dl/event/MTG-PL-2019-10-24-VOT-ITM-834859',
        'eli/dl/event/MTG-PL-2019-10-24-VOT-ITM-834886',
      ],
    },
    {
      id: index === 0 ? 'eli/dl/proc/2019-2879' : 'eli/dl/proc/2019-0183',
      consists_of: [`eli/dl/event/MTG-PL-2019-10-24-VOT-ITM-${number}`],
    },
  ],
}));

const sitting1124 = 'eli/dl/event/MTG-PL-2026-11-24';
const agendaItem1124 = (suffix: string) => `${sitting1124}-OJ-ITM-${suffix}`;
const meetingPart = 'def/ep-activities/MEETING_PART';
const plenaryDebate = 'def/ep-activities/PLENARY_DEBATE';
const agendaDocument = ['eli/dl/doc/OJQ-10-2026-11-24'];
/** The time slot listing each 2026-11-24 fixture item, with its published start time. */
const slots1124 = new Map([
  ['D-76', 'TF-0900'],
  ['D-79', 'TF-1030'],
  ['V-69', 'TF-1200'],
  ['D-8', 'TF-1845'],
]);
/**
 * Shapes published on 2026-11-24, trimmed to two languages and four items: time slots
 * (`MEETING_PART`) come first and list their items in `consists_of`; items follow in ID string
 * order, so D-8 (agenda position 23) arrives before V-69 (position 9); the 09:00 slot publishes
 * `activity_end_date` as an array. `listed` sets what the slots list, `reverse` reverses the records.
 */
function agenda1124({
  items = ['D-76', 'D-79', 'D-8', 'V-69'],
  listed = items,
  reverse = false,
}: {
  items?: string[];
  listed?: string[];
  reverse?: boolean;
} = {}) {
  const slot = (time: string, start: string, end: string | string[], extra = {}) => {
    const listing = listed.filter((item) => slots1124.get(item) === `TF-${time}`);
    return {
      id: `${sitting1124}-TF-${time}`,
      type: 'Activity',
      activity_id: `MTG-PL-2026-11-24-TF-${time}`,
      activity_start_date: `2026-11-24T${start}:00+01:00`,
      activity_end_date: end,
      agendaLabel: { en: 'Debate', fr: 'Débat' },
      had_activity_type: meetingPart,
      inverse_was_scheduled_in: [sitting1124],
      ...extra,
      ...(listing.length && { consists_of: listing.map(agendaItem1124) }),
    };
  };
  const item = (suffix: string, record: Record<string, unknown>) => ({
    id: agendaItem1124(suffix),
    type: 'ForeseenActivity',
    activity_date: '2026-11-24',
    activity_id: `MTG-PL-2026-11-24-OJ-ITM-${suffix}`,
    documented_by_a_realization_of: agendaDocument,
    notation_agendaPoint: suffix,
    ...record,
  });
  const records = new Map<string, Record<string, unknown>>([
    [
      'D-76',
      item('D-76', {
        activity_label: {
          en: 'Restoration of the rule of law and fundamental values of the Union in Hungary (following the 2026 parliamentary elections)',
          fr: 'Rétablissement de l’état de droit et des valeurs fondamentales de l’Union en Hongrie (à la suite des élections législatives de 2026)',
        },
        activity_order: '7.0',
        had_activity_type: plenaryDebate,
        was_purpose_of: [
          {
            id: 'eli/dl/event/GMTG-PL-2026-11-23-DL-76-1',
            type: 'eli-dl:Deadline',
            activity_end_date: '2026-12-09T13:00:00+01:00',
            activity_id: 'GMTG-PL-2026-11-23-DL-76-1',
            activity_label: { en: 'Motions for resolutions' },
            activity_order: '1.0',
            had_activity_type: 'def/ep-activities/TABLING_PLENARY',
          },
        ],
        inverse_was_scheduled_in: ['eli/dl/proc/2026-2946'],
      }),
    ],
    [
      'D-79',
      item('D-79', {
        activity_label: {
          en: "From citizens' demands and youth mobilisation: putting affordability at the heart of Europe's agenda",
          fr: "Répondre aux exigences des citoyens et à la mobilisation des jeunes en plaçant l'accessibilité économique au cœur des priorités de l'Europe",
        },
        activity_order: '8.0',
        had_activity_type: plenaryDebate,
        inverse_was_scheduled_in: ['eli/dl/proc/2026-2980'],
      }),
    ],
    [
      'D-8',
      item('D-8', {
        activity_label: { en: 'Explanations of votes', fr: 'Explications de votes' },
        activity_order: '23.0',
        had_activity_type: plenaryDebate,
      }),
    ],
    [
      'V-69',
      item('V-69', {
        activity_label: {
          fr: 'Réserve de stabilité du marché pour le système d’échange de quotas d’émission de l’UE (SEQE-UE): cessation de l’invalidation de quotas',
          en: 'Market stability reserve for the EU Emissions Trading System (EU ETS): ceasing the invalidation of allowances',
        },
        activity_order: '9.0',
        based_on_a_realization_of: ['eli/dl/doc/C-10-2026-0093', 'eli/dl/doc/A-10-2026-0230'],
        had_activity_type: 'def/ep-activities/PLENARY_VOTE',
        occured_at_stage: 'http://publications.europa.eu/resource/authority/procedure-phase/RDG1',
        inverse_was_scheduled_in: ['eli/dl/proc/2026-0085'],
      }),
    ],
  ]);
  const all = [
    slot('1845', '18:45', '2026-11-24T20:00:00+01:00'),
    slot('0900', '09:00', ['2026-11-24T10:30:00+01:00', '2026-11-24T11:50:00+01:00']),
    slot('1030', '10:30', '2026-11-24T11:50:00+01:00'),
    slot('1200', '12:00', '2026-11-24T13:00:00+01:00', {
      activity_label: { en: 'PLENARY SESSION VOTES', fr: 'SÉANCE PLÉNIÈRE VOTES' },
    }),
    ...items.flatMap((suffix) => records.get(suffix) ?? []),
  ];
  return reverse ? all.toReversed() : all;
}
const agendaRow = <T extends Record<string, unknown>>(suffix: string, row: T) => ({
  agenda_item_id: `MTG-PL-2026-11-24-OJ-ITM-${suffix}`,
  ...row,
  source_url: source(`MTG-PL-2026-11-24-OJ-ITM-${suffix}`),
});
const rowD76 = agendaRow('D-76', {
  activity_type: plenaryDebate,
  label: {
    value:
      'Restoration of the rule of law and fundamental values of the Union in Hungary (following the 2026 parliamentary elections)',
    language: 'en',
  },
  order: '7.0',
  start_time: '2026-11-24T09:00:00+01:00',
  procedure_ids: ['2026-2946'],
  document_ids: [],
});
const rowD79 = agendaRow('D-79', {
  activity_type: plenaryDebate,
  label: {
    value:
      "From citizens' demands and youth mobilisation: putting affordability at the heart of Europe's agenda",
    language: 'en',
  },
  order: '8.0',
  start_time: '2026-11-24T10:30:00+01:00',
  procedure_ids: ['2026-2980'],
  document_ids: [],
});
const rowV69 = agendaRow('V-69', {
  activity_type: 'def/ep-activities/PLENARY_VOTE',
  label: {
    value:
      'Market stability reserve for the EU Emissions Trading System (EU ETS): ceasing the invalidation of allowances',
    language: 'en',
  },
  order: '9.0',
  start_time: '2026-11-24T12:00:00+01:00',
  procedure_ids: ['2026-0085'],
  document_ids: ['C-10-2026-0093', 'A-10-2026-0230'],
});
const rowD8 = agendaRow('D-8', {
  activity_type: plenaryDebate,
  label: { value: 'Explanations of votes', language: 'en' },
  order: '23.0',
  start_time: '2026-11-24T18:45:00+01:00',
  procedure_ids: [],
  document_ids: [],
});
const agenda1124Input = { mode: 'agenda_items', sitting_id: '2026-11-24' } as const;
/** The year and limit make the sittings check one call: a year has fewer than 100 sittings. */
const noAgenda = (year: string) =>
  `No agenda items are published for this date. Parliament returns none both for a sitting whose agenda is not yet published and for a date with no sitting; call euparl_get_plenary_votes with mode sittings, year ${year} and limit 100 to check whether the date is a sitting.`;

describe('euparl_get_plenary_votes agenda items', () => {
  it('leaves a malformed procedure reference out of its agenda item with one notice on both surfaces', async () => {
    installToolHttp(() =>
      envelopeResponse(
        agenda1124().map((published) => {
          const record = z.record(z.string(), z.unknown()).parse(published);
          return record.id === agendaItem1124('D-79')
            ? { ...record, inverse_was_scheduled_in: ['eli/dl/proc/2026-29800'] }
            : record;
        }),
      ),
    );
    const wire = await runToolContract(getPlenaryVotesTool, { ...agenda1124Input, limit: 100 });
    const data = expectSuccessTwin(wire);
    expect(data.agenda_items).toEqual([rowD76, { ...rowD79, procedure_ids: [] }, rowV69, rowD8]);
    const skipped =
      'Parliament publishes procedure references that are not procedure identifiers (YYYY-NNNN), so no procedure ID is returned for them: "eli/dl/proc/2026-29800" on MTG-PL-2026-11-24-OJ-ITM-D-79.';
    expect(data.notice).toBe(skipped);
    // content[] renders a string holding quotes JSON-quoted.
    expect(contractText(wire).split(JSON.stringify(skipped).slice(1, -1))).toHaveLength(2);
  });

  it('lists agenda items in numeric agenda order from one unpaged foreseen-activities read', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(agenda1124()));
    const wire = await runToolContract(getPlenaryVotesTool, {
      ...agenda1124Input,
      language: 'EN',
      limit: 100,
    });
    const data = expectSuccessTwin(wire);
    expect(data.agenda_items).toEqual([rowD76, rowD79, rowV69, rowD8]);
    expect(data).toMatchObject({
      mode: 'agenda_items',
      sitting_id: 'MTG-PL-2026-11-24',
      totalCount: 4,
      page: { offset: 0, limit: 100, returned: 4, has_more: false },
    });
    expect(data.appliedFilters).toEqual({
      mode: 'agenda_items',
      sitting_id: 'MTG-PL-2026-11-24',
      language: 'en',
    });
    for (const absent of ['notice', 'vote_items', 'decisions', 'decision', 'voters', 'sittings'])
      expect(data).not.toHaveProperty(absent);
    const text = contractText(wire);
    expect(text).toContain('result.agenda_items[3].procedure_ids: []');
    expect(text).not.toContain('-TF-');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v2/meetings/MTG-PL-2026-11-24/foreseen-activities');
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: 'application/ld+json' });
  });

  it.each([
    [
      'fr',
      [
        'Rétablissement de l’état de droit et des valeurs fondamentales de l’Union en Hongrie (à la suite des élections législatives de 2026)',
        "Répondre aux exigences des citoyens et à la mobilisation des jeunes en plaçant l'accessibilité économique au cœur des priorités de l'Europe",
        'Réserve de stabilité du marché pour le système d’échange de quotas d’émission de l’UE (SEQE-UE): cessation de l’invalidation de quotas',
        'Explications de votes',
      ],
      'fr',
      undefined,
    ],
    [
      'de',
      [rowD76, rowD79, rowV69, rowD8].map((row) => row.label.value),
      'en',
      'Requested language de unavailable; returned published en text.',
    ],
  ] as const)(
    'selects %s labels locally from the same request',
    async (language, labels, actual, notice) => {
      const fetcher = installToolHttp(() => envelopeResponse(agenda1124()));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...agenda1124Input, language }),
      );
      expect(data.agenda_items).toEqual(
        [rowD76, rowD79, rowV69, rowD8].map((row, index) => ({
          ...row,
          label: { value: labels[index], language: actual },
        })),
      );
      expect(data.notice).toBe(notice);
      expect(Object.fromEntries(new URL(String(fetcher.mock.calls[0]?.[0])).searchParams)).toEqual({
        format: 'application/ld+json',
      });
    },
  );

  it('carries the group heading of grouped debates and the urgency-vote activity type', async () => {
    const heading = (en: string, fr: string) => ({ en, fr });
    const rule150 = heading(
      'Debates on cases of breaches of human rights, democracy and the rule of law (Rule 150)',
      'Débats sur des cas de violation des droits de l’homme, de la démocratie et de l’état de droit (article 150 du règlement intérieur)',
    );
    const records = new Map<string, Record<string, unknown>[]>([
      [
        'MTG-PL-2026-10-07',
        [
          {
            id: 'eli/dl/event/MTG-PL-2026-10-07-TF-1900',
            activity_start_date: '2026-10-07T19:00:00+02:00',
            had_activity_type: meetingPart,
            consists_of: [
              'eli/dl/event/MTG-PL-2026-10-07-OJ-ITM-D-76',
              'eli/dl/event/MTG-PL-2026-10-07-OJ-ITM-D-75',
            ],
          },
          {
            id: 'eli/dl/event/MTG-PL-2026-10-07-OJ-ITM-D-75',
            activity_id: 'MTG-PL-2026-10-07-OJ-ITM-D-75',
            activity_label: {
              en: 'Human rights situation in Iran, notably the cases of Taraneh Rahimi and Leila Abolhasani',
            },
            activity_order: '39.0',
            based_on_a_realization_of: ['eli/dl/doc/B-10-2026-0464', 'eli/dl/doc/RC-10-2026-0452'],
            had_activity_type: plenaryDebate,
            headingLabel: rule150,
            inverse_was_scheduled_in: ['eli/dl/proc/2026-2912'],
          },
          {
            id: 'eli/dl/event/MTG-PL-2026-10-07-OJ-ITM-D-76',
            activity_id: 'MTG-PL-2026-10-07-OJ-ITM-D-76',
            activity_label: {
              en: 'Attempts by the ruling party Georgian Dream to ban opposition parties in Georgia',
            },
            activity_order: '40.0',
            had_activity_type: plenaryDebate,
            headingLabel: rule150,
            inverse_was_scheduled_in: ['eli/dl/proc/2026-2913'],
          },
        ],
      ],
      [
        'MTG-PL-2026-10-20',
        [
          {
            id: 'eli/dl/event/MTG-PL-2026-10-20-TF-1200',
            activity_start_date: '2026-10-20T12:00:00+02:00',
            had_activity_type: meetingPart,
            consists_of: ['eli/dl/event/MTG-PL-2026-10-20-OJ-ITM-V-88'],
          },
          {
            id: 'eli/dl/event/MTG-PL-2026-10-20-OJ-ITM-V-88',
            activity_id: 'MTG-PL-2026-10-20-OJ-ITM-V-88',
            activity_label: {
              en: 'Reduction of methane emissions in the energy sector: postponement of certain obligations',
              fr: 'Réduction des émissions de méthane dans le secteur énergétique: report de certaines obligations',
            },
            activity_order: '11.0',
            based_on_a_realization_of: ['eli/dl/doc/C-10-2026-0258'],
            had_activity_type: 'def/ep-activities/REQUEST_VOTE_URGENCY',
            headingLabel: heading(
              'Vote on request for urgent procedure (Rule 170)',
              "Vote sur la demande d'urgence (article 170 du règlement intérieur)",
            ),
            inverse_was_scheduled_in: ['eli/dl/proc/2026-0325'],
          },
        ],
      ],
    ]);
    installToolHttp((url) => envelopeResponse(records.get(url.pathname.split('/')[4] ?? '') ?? []));
    const october7 = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'agenda_items',
        sitting_id: '2026-10-07',
      }),
    );
    const rule150En = { value: rule150.en, language: 'en' };
    expect(october7.agenda_items).toEqual([
      {
        agenda_item_id: 'MTG-PL-2026-10-07-OJ-ITM-D-75',
        activity_type: plenaryDebate,
        label: {
          value:
            'Human rights situation in Iran, notably the cases of Taraneh Rahimi and Leila Abolhasani',
          language: 'en',
        },
        heading: rule150En,
        order: '39.0',
        start_time: '2026-10-07T19:00:00+02:00',
        procedure_ids: ['2026-2912'],
        document_ids: ['B-10-2026-0464', 'RC-10-2026-0452'],
        source_url: source('MTG-PL-2026-10-07-OJ-ITM-D-75'),
      },
      {
        agenda_item_id: 'MTG-PL-2026-10-07-OJ-ITM-D-76',
        activity_type: plenaryDebate,
        label: {
          value: 'Attempts by the ruling party Georgian Dream to ban opposition parties in Georgia',
          language: 'en',
        },
        heading: rule150En,
        order: '40.0',
        start_time: '2026-10-07T19:00:00+02:00',
        procedure_ids: ['2026-2913'],
        document_ids: [],
        source_url: source('MTG-PL-2026-10-07-OJ-ITM-D-76'),
      },
    ]);
    const october20 = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'agenda_items',
        sitting_id: 'MTG-PL-2026-10-20',
        language: 'fr',
      }),
    );
    expect(october20.agenda_items).toEqual([
      {
        agenda_item_id: 'MTG-PL-2026-10-20-OJ-ITM-V-88',
        activity_type: 'def/ep-activities/REQUEST_VOTE_URGENCY',
        label: {
          value:
            'Réduction des émissions de méthane dans le secteur énergétique: report de certaines obligations',
          language: 'fr',
        },
        heading: {
          value: "Vote sur la demande d'urgence (article 170 du règlement intérieur)",
          language: 'fr',
        },
        order: '11.0',
        start_time: '2026-10-20T12:00:00+02:00',
        procedure_ids: ['2026-0325'],
        document_ids: ['C-10-2026-0258'],
        source_url: source('MTG-PL-2026-10-20-OJ-ITM-V-88'),
      },
    ]);
  });

  it('keeps sparse items whole, absent fields omitted, after every positioned item in ID order', async () => {
    installToolHttp(() =>
      envelopeResponse([
        { id: agendaItem1124('D-90') },
        ...agenda1124({ items: ['D-8', 'D-76'] }),
        {
          id: agendaItem1124('D-91'),
          activity_order: '1.0',
          had_activity_type: plenaryDebate,
          inverse_was_scheduled_in: [sitting1124],
        },
        { id: agendaItem1124('D-100') },
      ]),
    );
    const wire = await runToolContract(getPlenaryVotesTool, agenda1124Input);
    const data = expectSuccessTwin(wire);
    expect(data.agenda_items).toEqual([
      agendaRow('D-91', {
        activity_type: plenaryDebate,
        order: '1.0',
        procedure_ids: [],
        document_ids: [],
      }),
      rowD76,
      rowD8,
      agendaRow('D-100', { procedure_ids: [], document_ids: [] }),
      agendaRow('D-90', { procedure_ids: [], document_ids: [] }),
    ]);
    expect(contractText(wire)).not.toContain('result.agenda_items[4].label');
  });

  it('starts an item two slots list at the earlier slot and omits the start of a slot without one', async () => {
    installToolHttp(() =>
      envelopeResponse([
        {
          id: `${sitting1124}-TF-1500`,
          activity_start_date: '2026-11-24T15:00:00+01:00',
          had_activity_type: meetingPart,
          consists_of: [agendaItem1124('D-76')],
        },
        {
          id: `${sitting1124}-TF-UNTIMED`,
          had_activity_type: meetingPart,
          consists_of: [agendaItem1124('D-79')],
        },
        ...agenda1124({ items: ['D-76', 'D-79'], listed: ['D-76'] }),
      ]),
    );
    const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, agenda1124Input));
    const { start_time: _, ...untimedD79 } = rowD79;
    expect(data.agenda_items).toEqual([rowD76, untimedD79]);
  });

  it.each([
    [204, []],
    [404, []],
    [
      200,
      [
        {
          id: `${sitting1124}-TF-1200`,
          activity_start_date: '2026-11-24T12:00:00+01:00',
          had_activity_type: meetingPart,
        },
      ],
    ],
  ] as const)(
    'returns an empty agenda page naming both causes for HTTP %i with %j',
    async (status, records) => {
      installToolHttp(() =>
        status === 200 ? envelopeResponse([...records]) : new Response(null, { status }),
      );
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          mode: 'agenda_items',
          sitting_id: '2026-12-16',
        }),
      );
      expect(data).toMatchObject({
        mode: 'agenda_items',
        sitting_id: 'MTG-PL-2026-12-16',
        agenda_items: [],
        totalCount: 0,
        page: { returned: 0, has_more: false },
        notice: noAgenda('2026'),
      });
    },
  );

  it('fails upstream_paging_stalled when the read omits an item a time slot lists', async () => {
    installToolHttp(() =>
      envelopeResponse(
        agenda1124({ items: ['D-76', 'D-8', 'V-69'], listed: [...slots1124.keys()] }),
      ),
    );
    const result = await runToolContract(getPlenaryVotesTool, agenda1124Input);
    expectErrorTwin(
      result,
      'upstream_paging_stalled',
      stalledHint,
      JsonRpcErrorCode.ServiceUnavailable,
    );
    expect(contractText(result)).toContain(
      "Parliament returned 3 of the 4 agenda items this sitting's time slots list.",
    );
  });

  it('pages with a snapshot independent of record order and detects item and scope drift', async () => {
    let records = agenda1124();
    const fetcher = installToolHttp(() => envelopeResponse(records));
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...agenda1124Input, limit: 2 }),
    );
    expect(first).toMatchObject({
      agenda_items: [rowD76, rowD79],
      totalCount: 4,
      page: { returned: 2, has_more: true, next_offset: 2 },
      notice: 'Continue with offset 2 and the returned snapshot.',
    });
    const snapshot = snapshotOf(first);
    records = agenda1124({ reverse: true });
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...agenda1124Input,
          limit: 2,
          offset: 2,
          snapshot,
        }),
      ),
    ).toMatchObject({
      agenda_items: [rowV69, rowD8],
      page: { returned: 2, has_more: false, snapshot },
    });
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...agenda1124Input, offset: 10, snapshot }),
      ),
    ).toMatchObject({ agenda_items: [], totalCount: 4, page: { returned: 0, has_more: false } });
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...agenda1124Input,
        language: 'fr',
        limit: 2,
        offset: 2,
        snapshot,
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
    // A moved item leaves the sitting's agenda, as …-2026-11-24-OJ-ITM-V-43 moved to 2026-11-25.
    records = agenda1124({ items: ['D-76', 'D-79', 'D-8'] });
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...agenda1124Input,
        limit: 2,
        offset: 2,
        snapshot,
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it.each([
    [{}, 'Supply sitting_id for the selected mode.'],
    [{ ...agenda1124Input, year: 2026 }, 'Remove year, or select a mode that accepts year.'],
    [
      { ...agenda1124Input, decision_id: 'MTG-PL-2026-11-24-DEC-1' },
      'Remove decision_id, or select a mode that accepts decision_id.',
    ],
    [
      { ...agenda1124Input, position: 'favor' },
      'Remove position, or select a mode that accepts position.',
    ],
    [
      { ...agenda1124Input, document_id: 'A-10-2026-0230' },
      'Remove document_id, or select a mode that accepts document_id.',
    ],
    [
      { ...agenda1124Input, vote_item_id: 'MTG-PL-2026-11-24-VOT-ITM-1' },
      'Remove vote_item_id, or select a mode that accepts vote_item_id.',
    ],
    [
      { ...agenda1124Input, mep_id: '197403' },
      'Remove mep_id, or use mode decisions or decision for member positions.',
    ],
    [
      { ...agenda1124Input, label_contains: 'market' },
      'Remove label_contains, or select a mode that accepts label_contains.',
    ],
    [
      { ...agenda1124Input, resolve_names: true },
      'Remove resolve_names and roster_term, or use mode voters with decision_id and position.',
    ],
    [
      { ...agenda1124Input, roster_term: 10 },
      'Remove resolve_names and roster_term, or use mode voters with decision_id and position.',
    ],
    [
      { ...agenda1124Input, offset: 1 },
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
    ],
  ] as const)('rejects agenda_items fields %j before HTTP', async (input, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse(agenda1124()));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { mode: 'agenda_items', ...input }),
      'invalid_mode_fields',
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('advertises agenda_items between sittings and vote_items', () => {
    const modes = z
      .object({ properties: z.object({ mode: z.object({ enum: z.array(z.string()) }) }) })
      .parse(z.toJSONSchema(getPlenaryVotesTool.input, { io: 'input' })).properties.mode.enum;
    expect(modes).toEqual([
      'sittings',
      'agenda_items',
      'vote_items',
      'decisions',
      'decision',
      'voters',
    ]);
  });
});

describe('euparl_get_plenary_votes activity types', () => {
  const activity = 'def/ep-activities/PLENARY_ACTIVITY';
  const vote = 'def/ep-activities/PLENARY_VOTE';
  /** `records` with the types of the record `id` replaced by several, as 2023 minutes items publish. */
  const retyped = (records: readonly unknown[], id: string, types: readonly string[]) =>
    records.map((published) => {
      const record = z.record(z.string(), z.unknown()).parse(published);
      return record.id === id ? { ...record, had_activity_type: [...types] } : record;
    });

  it.each([[[activity, plenaryVoteResults]], [[plenaryVoteResults, activity]]] as const)(
    'lists a vote item typed %j in published order',
    async (types) => {
      installToolHttp(() => envelopeResponse(retyped(voteResults0313(), item0313(942382), types)));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...voteItems0313, limit: 100 }),
      );
      expect(data.vote_items).toEqual([budgetItem, armeniaItem, transportItem, aiActItem]);
    },
  );

  it('counts a vote item typed with several values toward the sitting completeness check', async () => {
    // The multi-typed item alone embeds the sitting's list, which names an item the read omits.
    installToolHttp(() =>
      envelopeResponse(
        retyped(voteResults0313({ items: [942382], listed: [942382, 941746] }), item0313(942382), [
          activity,
          plenaryVoteResults,
        ]),
      ),
    );
    const result = await runToolContract(getPlenaryVotesTool, voteItems0313);
    expectErrorTwin(
      result,
      'upstream_paging_stalled',
      stalledHint,
      JsonRpcErrorCode.ServiceUnavailable,
    );
    expect(contractText(result)).toContain(
      'Parliament returned 1 of the 2 vote items this sitting lists.',
    );
  });

  it('leaves out a roll-call request whose several types do not include PLENARY_VOTE_RESULTS', async () => {
    installToolHttp(() =>
      envelopeResponse(
        retyped(voteResults0313(), `${item0313(941757)}-RCV-1`, [
          'def/ep-activities/REQUEST_VOTE_ROLLCALL',
          activity,
        ]),
      ),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...voteItems0313, limit: 100 }),
    );
    expect(data.vote_items).toEqual([budgetItem, armeniaItem, transportItem, aiActItem]);
  });

  /** 2026-11-24 with the 12:00 time slot and V-69 each publishing two types; `reverse` flips both. */
  const multiTypeAgenda = (reverse = false) => {
    const order = (types: string[]) => (reverse ? types.toReversed() : types);
    return retyped(
      retyped(agenda1124(), `${sitting1124}-TF-1200`, order([activity, meetingPart])),
      agendaItem1124('V-69'),
      order([vote, activity]),
    );
  };
  const typedV69 = agendaRow('V-69', {
    activity_type_values: [activity, vote],
    label: rowV69.label,
    order: rowV69.order,
    start_time: rowV69.start_time,
    procedure_ids: rowV69.procedure_ids,
    document_ids: rowV69.document_ids,
  });

  it('reads a slot typed with several values as a slot and keeps every type of an item, in either order', async () => {
    installToolHttp((_url, _init, index) => envelopeResponse(multiTypeAgenda(index % 2 === 1)));
    const forwardWire = await runToolContract(getPlenaryVotesTool, {
      ...agenda1124Input,
      limit: 100,
    });
    const forward = expectSuccessTwin(forwardWire);
    expect(forward.agenda_items).toEqual([rowD76, rowD79, typedV69, rowD8]);
    expect(forward.totalCount).toBe(4);
    expect(contractText(forwardWire)).toContain(
      'result.agenda_items[2].activity_type_values[1]: ` "def/ep-activities/PLENARY_VOTE" `',
    );
    expect(contractText(forwardWire)).not.toContain('-TF-');
    const reversed = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...agenda1124Input, limit: 100 }),
    );
    expect(reversed.agenda_items).toEqual(forward.agenda_items);
    const snapshot = snapshotOf(forward);
    expect(snapshotOf(reversed)).toBe(snapshot);
    const second = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...agenda1124Input,
        limit: 2,
        offset: 2,
        snapshot,
      }),
    );
    expect(second).toMatchObject({
      agenda_items: [typedV69, rowD8],
      page: { returned: 2, has_more: false, snapshot },
    });
  });

  it('parses sittings and decisions that publish several activity types, which neither outputs', async () => {
    const read = async (types: string | string[]) => {
      installToolHttp((url) =>
        envelopeResponse([
          url.pathname === '/api/v2/meetings'
            ? {
                id: 'eli/dl/event/MTG-PL-2025-01-15',
                activity_id: 'MTG-PL-2025-01-15',
                activity_date: '2025-01-15',
                had_activity_type: types,
              }
            : { ...decisionRecord, had_activity_type: types },
        ]),
      );
      const sittings = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { mode: 'sittings', year: 2025 }),
      ).sittings;
      const { decisions } = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id: '2025-01-15' }),
      );
      return { sittings, decisions };
    };
    const single = await read('def/ep-activities/PLENARY_OUTCOME');
    expect(single.sittings).toEqual([
      {
        sitting_id: 'MTG-PL-2025-01-15',
        date: '2025-01-15',
        source_url: 'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15',
      },
    ]);
    expect(single.decisions).toMatchObject([{ decision_id: 'MTG-PL-2025-01-15-DEC-900001' }]);
    expect(await read(['def/ep-activities/PLENARY_OUTCOME', activity])).toEqual(single);
  });
});

describe('euparl_get_plenary_votes vote items', () => {
  it('lists published vote items in order from one unpaged vote-results read', async () => {
    const fetcher = installToolHttp(() => envelopeResponse(voteResults0313()));
    const wire = await runToolContract(getPlenaryVotesTool, {
      ...voteItems0313,
      language: 'EN',
      limit: 100,
    });
    const data = expectSuccessTwin(wire);
    expect(data.vote_items).toEqual([budgetItem, armeniaItem, transportItem, aiActItem]);
    expect(data).toMatchObject({
      mode: 'vote_items',
      sitting_id: 'MTG-PL-2024-03-13',
      totalCount: 4,
      page: { offset: 0, limit: 100, returned: 4, has_more: false },
    });
    expect(data.appliedFilters).toEqual({
      mode: 'vote_items',
      sitting_id: 'MTG-PL-2024-03-13',
      language: 'en',
    });
    for (const absent of ['notice', 'decisions', 'decision', 'voters', 'sittings'])
      expect(data).not.toHaveProperty(absent);
    expect(contractText(wire)).toContain('result.vote_items[3].decision_count: 1');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v2/meetings/MTG-PL-2024-03-13/vote-results');
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: 'application/ld+json' });
  });

  it.each([
    ['artificial intelligence', [aiActItem]],
    ['  ARTIFICIAL   Intelligence ACT ', [aiActItem]],
    ['2025 budget - section iii', [budgetItem]],
    ['GUIDELINES FOR THE 2025 BUDGET — SECTION', [budgetItem]],
    ['***i', [transportItem, aiActItem]],
  ] as const)(
    'selects vote item titles matching %j with the decisions-mode label folding',
    async (label_contains, expected) => {
      installToolHttp(() => envelopeResponse(voteResults0313()));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...voteItems0313, label_contains }),
      );
      expect(data.vote_items).toEqual(expected);
      expect(data.totalCount).toBe(expected.length);
      expect(data.appliedFilters).toMatchObject({
        label_contains: label_contains.trim().toLowerCase().replace(/\s+/g, ' ').replace('—', '-'),
      });
    },
  );

  it.each([
    ['en', []],
    [
      'fr',
      [
        {
          ...aiActItem,
          label: { value: 'Législation sur l’intelligence artificielle ***I', language: 'fr' },
        },
      ],
    ],
  ] as const)(
    'matches label_contains against the %s title only, never another published language',
    async (language, expected) => {
      installToolHttp(() => envelopeResponse(voteResults0313()));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...voteItems0313,
          language,
          label_contains: 'intelligence artificielle',
        }),
      );
      expect(data.vote_items).toEqual(expected);
      expect(data.totalCount).toBe(expected.length);
    },
  );

  it('folds diacritics and typographic apostrophes in vote_items label_contains while preserving published titles', async () => {
    const frenchTitle = "Création de l'organisme européen chargé des questions d’éthique";
    const voteItem = {
      id: 'eli/dl/event/MTG-PL-2023-07-12-VOT-ITM-1',
      activity_id: 'MTG-PL-2023-07-12-VOT-ITM-1',
      had_activity_type: 'def/ep-activities/PLENARY_VOTE_RESULTS',
      activity_label: { fr: frenchTitle },
      inverse_consists_of: {
        id: 'eli/dl/event/MTG-PL-2023-07-12',
        consists_of: ['eli/dl/event/MTG-PL-2023-07-12-VOT-ITM-1'],
      },
    };
    installToolHttp(() => envelopeResponse([voteItem]));
    for (const query of ["d'éthique", 'd’éthique', "d'ethique", 'Creation', 'l’organisme']) {
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          mode: 'vote_items',
          sitting_id: '2023-07-12',
          language: 'fr',
          label_contains: query,
        }),
      );
      expect(data.vote_items).toEqual([
        expect.objectContaining({
          vote_item_id: 'MTG-PL-2023-07-12-VOT-ITM-1',
          label: { value: frenchTitle, language: 'fr' },
        }),
      ]);
      expect(data.totalCount).toBe(1);
    }
  });

  it('explains a vote-item title filter that matched nothing', async () => {
    installToolHttp(() => envelopeResponse(voteResults0313()));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...voteItems0313,
        label_contains: 'A9-0188/2023',
      }),
    );
    expect(data).toMatchObject({ vote_items: [], totalCount: 0 });
    expect(data.notice).toBe(
      'No published vote item label matched label_contains. Vote item labels are titles; decision labels carry report citations and amendment numbers, so try mode decisions with the same label_contains or the report citation as decision labels write it (a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022), or remove label_contains to list every vote item.',
    );
  });

  it('leaves a malformed procedure reference out of its vote item with one notice on both surfaces', async () => {
    const [lgbti, aid] = voteResults1024;
    installToolHttp(() =>
      envelopeResponse([
        lgbti,
        {
          ...aid,
          inverse_consists_of: [
            aid?.inverse_consists_of[0],
            { id: 'eli/dl/proc/2019-01830', consists_of: [aid?.id] },
          ],
        },
      ]),
    );
    const wire = await runToolContract(getPlenaryVotesTool, {
      mode: 'vote_items',
      sitting_id: '2019-10-24',
      language: 'fr',
    });
    const data = expectSuccessTwin(wire);
    expect(
      z
        .array(z.object({ vote_item_id: z.string(), procedure_ids: z.array(z.string()) }))
        .parse(data.vote_items)
        .map(({ vote_item_id, procedure_ids }) => [vote_item_id, procedure_ids]),
    ).toEqual([
      ['MTG-PL-2019-10-24-VOT-ITM-834859', ['2019-2879']],
      ['MTG-PL-2019-10-24-VOT-ITM-834886', []],
    ]);
    const skipped =
      'Parliament publishes procedure references that are not procedure identifiers (YYYY-NNNN), so no procedure ID is returned for them: "eli/dl/proc/2019-01830" on MTG-PL-2019-10-24-VOT-ITM-834886.';
    expect(
      String(data.notice).startsWith(`${skipped} 2 of 2 vote items publish no decision links`),
    ).toBe(true);
    // content[] renders a string holding quotes JSON-quoted.
    expect(contractText(wire).split(JSON.stringify(skipped).slice(1, -1))).toHaveLength(2);
    expect(contractText(wire)).toContain('result.vote_items[1].procedure_ids: []');
  });

  it('omits decision_count on vote items that publish no decision links and routes to decision labels', async () => {
    installToolHttp(() => envelopeResponse(voteResults1024));
    const wire = await runToolContract(getPlenaryVotesTool, {
      mode: 'vote_items',
      sitting_id: 'MTG-PL-2019-10-24',
      language: 'en',
    });
    const data = expectSuccessTwin(wire);
    expect(data.vote_items).toEqual([
      {
        vote_item_id: 'MTG-PL-2019-10-24-VOT-ITM-834859',
        label: { value: 'Situation des personnes LGBTI en Ouganda', language: 'fr' },
        document_ids: ['B-9-2019-0142', 'B-9-2019-0135'],
        procedure_ids: ['2019-2879'],
        recording_document_ids: ['PV-9-2019-10-24-VOT-ITM-001'],
        source_url: source('MTG-PL-2019-10-24-VOT-ITM-834859'),
      },
      {
        vote_item_id: 'MTG-PL-2019-10-24-VOT-ITM-834886',
        label: { value: 'Aide financière aux États membres', language: 'fr' },
        document_ids: ['A-9-2019-0020'],
        procedure_ids: ['2019-0183'],
        recording_document_ids: ['PV-9-2019-10-24-VOT-ITM-002'],
        source_url: source('MTG-PL-2019-10-24-VOT-ITM-834886'),
      },
    ]);
    expect(contractText(wire)).not.toContain('].decision_count:');
    expect(data.notice).toBe(
      "Requested language en unavailable; returned published fr text. 2 of 2 vote items publish no decision links: decision_count is omitted rather than 0, and vote_item_id selects none of their decisions. Call euparl_get_plenary_votes with mode decisions, the same sitting_id and label_contains set to the report citation as decision labels write it (a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022), or, when no decision label carries it, to words of the vote item's title with language set to the title's language; matching label text does not establish a final vote.",
    );
  });

  /** One French-only vote item without decision links, as sittings through 2023 publish them. */
  const unlinkedVoteItem = (date: string) => ({
    id: `eli/dl/event/MTG-PL-${date}-VOT-ITM-1`,
    activity_id: `MTG-PL-${date}-VOT-ITM-1`,
    activity_label: { fr: 'Proposition de résolution' },
    based_on_a_realization_of: ['eli/dl/doc/B-8-2018-0001'],
    had_activity_type: plenaryVoteResults,
    recorded_in_a_realization_of: [`eli/dl/doc/PV-8-${date}-VOT-ITM-001`],
    inverse_consists_of: [
      { id: `eli/dl/event/MTG-PL-${date}`, consists_of: [`eli/dl/event/MTG-PL-${date}-VOT-ITM-1`] },
    ],
  });

  it('says no decision records are published for unlinked vote items before the first decision sitting', async () => {
    installToolHttp(() => envelopeResponse([unlinkedVoteItem('2018-12-13')]));
    const wire = await runToolContract(getPlenaryVotesTool, {
      mode: 'vote_items',
      sitting_id: '2018-12-13',
    });
    const data = expectSuccessTwin(wire);
    expect(data.vote_items).toEqual([
      {
        vote_item_id: 'MTG-PL-2018-12-13-VOT-ITM-1',
        label: { value: 'Proposition de résolution', language: 'fr' },
        document_ids: ['B-8-2018-0001'],
        procedure_ids: [],
        recording_document_ids: ['PV-8-2018-12-13-VOT-ITM-001'],
        source_url: source('MTG-PL-2018-12-13-VOT-ITM-1'),
      },
    ]);
    const notice =
      "Requested language en unavailable; returned published fr text. 1 of 1 vote items publish no decision links: decision_count is omitted rather than 0. Parliament publishes no decision records for sittings before 2019-01-14, so decisions mode has none for this sitting; each vote item's recording_document_ids names the minutes item that records it, readable with euparl_search_documents mode get.";
    expect(data.notice).toBe(notice);
    expect(contractText(wire)).toContain(
      'Parliament publishes no decision records for sittings before 2019-01-14',
    );
    expect(contractText(wire)).not.toContain('mode decisions, the same sitting_id');
  });

  it('routes unlinked vote items from the first decision sitting on to decision labels', async () => {
    installToolHttp(() => envelopeResponse([unlinkedVoteItem('2019-01-14')]));
    const wire = await runToolContract(getPlenaryVotesTool, {
      mode: 'vote_items',
      sitting_id: '2019-01-14',
    });
    const data = expectSuccessTwin(wire);
    expect(data).toMatchObject({
      totalCount: 1,
      vote_items: [{ vote_item_id: 'MTG-PL-2019-01-14-VOT-ITM-1' }],
    });
    const notice =
      "Requested language en unavailable; returned published fr text. 1 of 1 vote items publish no decision links: decision_count is omitted rather than 0, and vote_item_id selects none of their decisions. Call euparl_get_plenary_votes with mode decisions, the same sitting_id and label_contains set to the report citation as decision labels write it (a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022), or, when no decision label carries it, to words of the vote item's title with language set to the title's language; matching label text does not establish a final vote.";
    expect(data.notice).toBe(notice);
    expect(contractText(wire)).toContain('Call euparl_get_plenary_votes with mode decisions');
  });

  it('states how a document_ids entry is cited wherever the definition routes to decision labels', () => {
    const rule =
      'a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022';
    expect(getPlenaryVotesTool.description).toContain(
      `without altering published text or establishing a final vote; in a decision label ${rule}.`,
    );
    const labelContains = z
      .object({
        properties: z.object({ label_contains: z.object({ description: z.string() }) }),
      })
      .parse(z.toJSONSchema(getPlenaryVotesTool.input, { io: 'input' })).properties.label_contains;
    expect(labelContains.description).toContain(
      `combine with document_id and vote_item_id; in a decision label ${rule}. Vote item labels are titles`,
    );
  });

  it.each([
    [204, []],
    [404, []],
    [
      200,
      [{ id: 'eli/dl/event/X-RCV-1', had_activity_type: 'def/ep-activities/REQUEST_VOTE_SPLIT' }],
    ],
  ] as const)('returns an empty vote-item page for HTTP %i with %j', async (status, records) => {
    installToolHttp(() =>
      status === 200 ? envelopeResponse([...records]) : new Response(null, { status }),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'vote_items',
        sitting_id: '2024-03-16',
        label_contains: 'budget',
      }),
    );
    expect(data).toMatchObject({
      vote_items: [],
      totalCount: 0,
      page: { returned: 0, has_more: false },
      notice: noVoteItems,
    });
  });

  it.each([
    [
      'one vote item its sitting lists',
      voteResults0313({ listed: [...published0313, 941999] }),
      4,
      5,
    ],
    [
      'the 50-row default page of a 54-item sitting',
      Array.from({ length: 50 }, (_, index) => ({
        id: item0313(950000 + index),
        had_activity_type: plenaryVoteResults,
        consists_of: [`${sitting0313}-DEC-${170000 + index}`],
        inverse_consists_of: [
          {
            id: sitting0313,
            consists_of: Array.from({ length: 54 }, (_, item) => item0313(950000 + item)),
          },
        ],
      })),
      50,
      54,
    ],
  ] as const)(
    'fails upstream_paging_stalled when the read omits %s',
    async (_, records, got, listed) => {
      installToolHttp(() => envelopeResponse([...records]));
      const result = await runToolContract(getPlenaryVotesTool, voteItems0313);
      expectErrorTwin(
        result,
        'upstream_paging_stalled',
        stalledHint,
        JsonRpcErrorCode.ServiceUnavailable,
      );
      expect(contractText(result)).toContain(
        `Parliament returned ${got} of the ${listed} vote items this sitting lists.`,
      );
    },
  );

  it('pages with a snapshot that ignores consists_of order and detects item and scope drift', async () => {
    let records = voteResults0313();
    const fetcher = installToolHttp(() => envelopeResponse(records));
    const first = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...voteItems0313, limit: 2 }),
    );
    expect(first).toMatchObject({
      vote_items: [budgetItem, armeniaItem],
      totalCount: 4,
      page: { returned: 2, has_more: true, next_offset: 2 },
      notice: 'Continue with offset 2 and the returned snapshot.',
    });
    const snapshot = snapshotOf(first);
    records = voteResults0313({ reverse: true });
    expect(
      snapshotOf(
        expectSuccessTwin(
          await runToolContract(getPlenaryVotesTool, { ...voteItems0313, limit: 2 }),
        ),
      ),
    ).toBe(snapshot);
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...voteItems0313,
          limit: 2,
          offset: 2,
          snapshot,
        }),
      ),
    ).toMatchObject({
      vote_items: [transportItem, aiActItem],
      page: { returned: 2, has_more: false, snapshot },
    });
    expect(
      expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { ...voteItems0313, offset: 10, snapshot }),
      ),
    ).toMatchObject({ vote_items: [], totalCount: 4, page: { returned: 0, has_more: false } });
    for (const changed of [{ label_contains: 'act' }, { language: 'fr' }])
      expectErrorTwin(
        await runToolContract(getPlenaryVotesTool, {
          ...voteItems0313,
          ...changed,
          limit: 2,
          offset: 2,
          snapshot,
        }),
        'snapshot_changed',
        snapshotHint,
        JsonRpcErrorCode.Conflict,
      );
    records = voteResults0313({ items: [941746, 941852, 941757] });
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...voteItems0313,
        limit: 2,
        offset: 2,
        snapshot,
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
    expect(fetcher).toHaveBeenCalledTimes(7);
  });

  it.each([
    [{}, 'Supply sitting_id for the selected mode.'],
    [{ ...voteItems0313, year: 2024 }, 'Remove year, or select a mode that accepts year.'],
    [
      { ...voteItems0313, decision_id: 'MTG-PL-2024-03-13-DEC-166051' },
      'Remove decision_id, or select a mode that accepts decision_id.',
    ],
    [
      { ...voteItems0313, position: 'favor' },
      'Remove position, or select a mode that accepts position.',
    ],
    [
      { ...voteItems0313, document_id: 'A-9-2023-0188' },
      'Remove document_id, or select a mode that accepts document_id.',
    ],
    [
      { ...voteItems0313, vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941757' },
      'Remove vote_item_id, or select a mode that accepts vote_item_id.',
    ],
    [
      { ...voteItems0313, mep_id: '197403' },
      'Remove mep_id, or use mode decisions or decision for member positions.',
    ],
    [
      { ...voteItems0313, resolve_names: true },
      'Remove resolve_names and roster_term, or use mode voters with decision_id and position.',
    ],
    [
      { ...voteItems0313, roster_term: 9 },
      'Remove resolve_names and roster_term, or use mode voters with decision_id and position.',
    ],
    [
      { ...voteItems0313, offset: 1 },
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
    ],
  ] as const)('rejects vote_items fields %j before HTTP', async (input, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse(voteResults0313()));
    expectErrorTwin(
      await runToolContract(getPlenaryVotesTool, { mode: 'vote_items', ...input }),
      'invalid_mode_fields',
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
});

const decisions0115 = '/api/v2/meetings/MTG-PL-2025-01-15/decisions';

describe('euparl_get_plenary_votes decision_id sitting date', () => {
  it.each([
    ['MTG-PL-2025-01-15-DEC-900001', '2025-01-15'],
    ['eli/dl/event/MTG-PL-2025-01-15-DEC-900001', 'MTG-PL-2025-01-15'],
    [
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15-DEC-900001',
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2025-01-15',
    ],
  ])(
    'reads decision_id %s of its own sitting %s once per call in decision and voters modes',
    async (decision_id, sitting_id) => {
      const fetcher = installToolHttp(() => envelopeResponse([decisionRecord]));
      const record = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { mode: 'decision', sitting_id, decision_id }),
      );
      expect(record).toMatchObject({
        sitting_id: 'MTG-PL-2025-01-15',
        decision_id: 'MTG-PL-2025-01-15-DEC-900001',
        decision: { decision_id: 'MTG-PL-2025-01-15-DEC-900001', favor: 2 },
      });
      const voters = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          mode: 'voters',
          sitting_id,
          decision_id,
          position: 'favor',
        }),
      );
      expect(voters).toMatchObject({
        decision_id: 'MTG-PL-2025-01-15-DEC-900001',
        voters: [{ mep_id: '900000001' }, { mep_id: '900000002' }],
        available: true,
        totalCount: 2,
      });
      expect(requestPaths(fetcher)).toEqual([decisions0115, decisions0115]);
    },
  );

  it.each([
    'EXAMPLE-SECOND',
    'eli/dl/event/EXAMPLE-SECOND',
    'https://data.europarl.europa.eu/eli/dl/event/EXAMPLE-SECOND',
    'MTG-PL-2024-03-13',
  ])(
    'reads the sitting for decision_id %s, which carries no MTG-PL-YYYY-MM-DD- prefix, and fails decision_not_found when absent',
    async (decision_id) => {
      for (const mode of ['decision', 'voters'] as const) {
        const fetcher = installToolHttp(() => envelopeResponse([decisionRecord]));
        expectErrorTwin(
          await runToolContract(getPlenaryVotesTool, {
            mode,
            sitting_id: '2025-01-15',
            decision_id,
            ...(mode === 'voters' && { position: 'favor' }),
          }),
          'decision_not_found',
          missingHint,
          JsonRpcErrorCode.NotFound,
        );
        expect(requestPaths(fetcher)).toEqual([decisions0115]);
      }
    },
  );

  it('returns a decision whose ID carries no sitting date from the sitting that publishes it', async () => {
    const fetcher = installToolHttp(() =>
      envelopeResponse([decisionRecord, { id: 'eli/dl/event/EXAMPLE-SECOND' }]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'decision',
        sitting_id: '2025-01-15',
        decision_id: 'EXAMPLE-SECOND',
      }),
    );
    expect(data).toMatchObject({
      decision_id: 'EXAMPLE-SECOND',
      decision: { decision_id: 'EXAMPLE-SECOND' },
    });
    expect(requestPaths(fetcher)).toEqual([decisions0115]);
  });

  it.each([
    [
      'decision',
      'MTG-PL-2024-03-13-DEC-166051',
      '2024-03-12',
      {},
      'decision_id "MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "2024-03-12"; both must name the same sitting.',
    ],
    [
      'decision',
      'eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
      'MTG-PL-2024-03-12',
      {},
      'decision_id "eli/dl/event/MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "MTG-PL-2024-03-12"; both must name the same sitting.',
    ],
    [
      'decision',
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-12',
      { breakdown: true },
      'decision_id "https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-12"; both must name the same sitting.',
    ],
    [
      'voters',
      'MTG-PL-2024-03-13-DEC-166051',
      '2024-03-12',
      { position: 'favor' },
      'decision_id "MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "2024-03-12"; both must name the same sitting.',
    ],
    [
      'voters',
      'eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
      'eli/dl/event/MTG-PL-2024-03-12',
      { position: 'against' },
      'decision_id "eli/dl/event/MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "eli/dl/event/MTG-PL-2024-03-12"; both must name the same sitting.',
    ],
    [
      'voters',
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
      '2024-03-12',
      { position: 'intended_favor', resolve_names: true, roster_term: 9 },
      'decision_id "https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051" belongs to the 2024-03-13 sitting, not to sitting_id "2024-03-12"; both must name the same sitting.',
    ],
  ] as const)(
    'rejects %s decision_id %s dated off sitting_id %s before HTTP, quoting both values',
    async (mode, decision_id, sitting_id, extra, message) => {
      const fetcher = installToolHttp(() => envelopeResponse([]));
      const result = await runToolContract(getPlenaryVotesTool, {
        mode,
        sitting_id,
        decision_id,
        ...extra,
      });
      expectErrorTwin(
        result,
        'invalid_filter',
        'Retry with sitting_id 2024-03-13, the date in decision_id.',
        JsonRpcErrorCode.ValidationError,
      );
      expect(result.structuredContent).toMatchObject({ error: { message } });
      expect(contractText(result)).toContain(message);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
});

const decisionsRoute0313 = '/api/v2/meetings/MTG-PL-2024-03-13/decisions';
/** Live shape of MTG-PL-2024-03-13-DEC-166051 (voter arrays trimmed; published tallies kept). */
const aiActDecision = {
  id: 'eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
  type: 'Vote',
  activity_date: '2024-03-13',
  activity_id: 'MTG-PL-2024-03-13-DEC-166051',
  activity_label: {
    en: 'A9-0188/2023 – Brando Benifei, Dragoş Tudorache – Provisional agreement – Am 808',
  },
  activity_order: '2.0',
  decided_on_a_realization_of: ['eli/dl/doc/A-9-2023-0188-AM-808'],
  decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
  decision_outcome: 'def/ep-statuses/ADOPTED',
  had_activity_type: 'def/ep-activities/PLENARY_OUTCOME',
  had_voter_favor: ['person/197448', 'person/1892', 'person/28226'],
  had_voter_against: ['person/23699'],
  had_voter_abstention: ['person/197481'],
  number_of_votes_favor: 523,
  number_of_votes_against: 46,
  number_of_votes_abstention: 49,
  recorded_in_a_realization_of: ['eli/dl/doc/PV-9-2024-03-13-RCV-ITM-003'],
  inverse_consists_of: ['eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941757'],
};
/** A decision of another 2024-03-13 vote item, so vote_item_id has something to leave out. */
const budgetDecision = {
  id: 'eli/dl/event/MTG-PL-2024-03-13-DEC-166086',
  activity_date: '2024-03-13',
  activity_id: 'MTG-PL-2024-03-13-DEC-166086',
  inverse_consists_of: ['eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941746'],
};
const decisionRecords0313 = [aiActDecision, budgetDecision];
const unmatchedVoteItem =
  'No decision in this sitting belongs to vote_item_id. Remove vote_item_id to inspect all published decisions.';

describe('euparl_get_plenary_votes decision and vote item ID kinds', () => {
  it.each([
    'MTG-PL-2024-03-13-VOT-ITM-941757',
    'eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941757',
    'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941757',
  ])('reads the decisions of vote item %s', async (vote_item_id) => {
    const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2024-03-13', vote_item_id }),
    );
    expect(data).toMatchObject({
      decisions: [{ decision_id: 'MTG-PL-2024-03-13-DEC-166051', favor: 523 }],
      totalCount: 1,
      appliedFilters: { vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941757' },
    });
    expect(requestPaths(fetcher)).toEqual([decisionsRoute0313]);
  });

  it.each([
    'MTG-PL-2024-03-13-DEC-166051',
    'eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
    'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051',
  ])('reads decision %s in decision and voters modes', async (decision_id) => {
    const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
    const record = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'decision',
        sitting_id: '2024-03-13',
        decision_id,
      }),
    );
    expect(record).toMatchObject({
      decision_id: 'MTG-PL-2024-03-13-DEC-166051',
      decision: { favor: 523, against: 46, abstention: 49 },
    });
    const voters = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        mode: 'voters',
        sitting_id: '2024-03-13',
        decision_id,
        position: 'against',
      }),
    );
    expect(voters).toMatchObject({
      decision_id: 'MTG-PL-2024-03-13-DEC-166051',
      voters: [{ mep_id: '23699' }],
      totalCount: 1,
    });
    expect(requestPaths(fetcher)).toEqual([decisionsRoute0313, decisionsRoute0313]);
  });

  /** A -DEC- or -VOT-ITM- substring alone marks no kind: these keep the sitting read. */
  it.each([
    ['a procedure decision event', '2021-0106-DEC-DCPL-2024-03-13'],
    ['a procedure decision event, prefixed', 'eli/dl/event/2021-0106-DEC-DCPL-2024-03-13'],
    ['a roll-call request', 'MTG-PL-2024-03-13-VOT-ITM-941726-RCV-2'],
    ['a split-vote request', 'MTG-PL-2024-03-13-VOT-ITM-941726-SPLIT-1'],
    ['a decision ID with a trailing segment', 'MTG-PL-2024-03-13-DEC-166051-1'],
  ])(
    'reads the sitting for %s as vote_item_id %s and selects none',
    async (_case, vote_item_id) => {
      const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
      const data = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, { sitting_id: '2024-03-13', vote_item_id }),
      );
      expect(data).toMatchObject({ decisions: [], totalCount: 0, notice: unmatchedVoteItem });
      expect(requestPaths(fetcher)).toEqual([decisionsRoute0313]);
    },
  );

  it.each([
    ['a procedure decision event', '2021-0106-DEC-DCPL-2024-03-13'],
    [
      'a procedure decision event in its URI',
      'https://data.europarl.europa.eu/eli/dl/event/2021-0106-DEC-DCPL-2024-03-13',
    ],
    ['a roll-call request', 'MTG-PL-2024-03-13-VOT-ITM-941726-RCV-2'],
    ['a separate-vote request', 'MTG-PL-2024-03-13-VOT-ITM-941726-SEPARATE-1'],
    ['a vote item ID with a third number', 'MTG-PL-2024-03-13-VOT-ITM-941757-1-1'],
  ])(
    'reads the sitting for %s as decision_id %s and fails decision_not_found',
    async (_case, decision_id) => {
      for (const mode of ['decision', 'voters'] as const) {
        const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
        expectErrorTwin(
          await runToolContract(getPlenaryVotesTool, {
            mode,
            sitting_id: '2024-03-13',
            decision_id,
            ...(mode === 'voters' && { position: 'favor' }),
          }),
          'decision_not_found',
          missingHint,
          JsonRpcErrorCode.NotFound,
        );
        expect(requestPaths(fetcher)).toEqual([decisionsRoute0313]);
      }
    },
  );

  it.each([
    ['MTG-PL-2024-03-13-DEC-166051', '2024-03-13'],
    ['eli/dl/event/MTG-PL-2024-03-13-DEC-166051', 'MTG-PL-2024-03-13'],
    ['https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-DEC-166051', '2024-03-13'],
    ['mtg-pl-2024-03-13-dec-166051', '2024-03-13'],
    ['eli/dl/event/Mtg-Pl-2024-03-13-Dec-166051', '2024-03-13'],
    ['MTG-PL-2025-12-17-DEC-182811', '2025-12-17'],
    // Kind first: the date in a swapped ID would otherwise route to the wrong sitting.
    ['MTG-PL-2024-03-12-DEC-1', '2024-03-13'],
  ])('refuses decision ID %s as vote_item_id before HTTP', async (vote_item_id, sitting_id) => {
    const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
    const result = await runToolContract(getPlenaryVotesTool, { sitting_id, vote_item_id });
    expectErrorTwin(
      result,
      'invalid_filter',
      'Retry with this value as decision_id in mode decision or voters, or call euparl_get_plenary_votes with mode decisions and the same sitting_id to list decisions with their vote_item_ids.',
      JsonRpcErrorCode.ValidationError,
    );
    const message = `vote_item_id ${JSON.stringify(vote_item_id)} is a decision ID: pass it as decision_id. vote_item_id takes a vote item ID, MTG-PL-YYYY-MM-DD-VOT-ITM-N, from a vote_items row, a decision's vote_item_ids or a procedure's PLENARY_VOTE_RESULTS event.`;
    expect(result.structuredContent).toMatchObject({ error: { message } });
    expect(contractText(result)).toContain(message);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ['decision', 'MTG-PL-2024-03-13-VOT-ITM-941757', '2024-03-13', {}],
    [
      'decision',
      'eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941757',
      'MTG-PL-2024-03-13',
      { breakdown: true },
    ],
    [
      'voters',
      'https://data.europarl.europa.eu/eli/dl/event/MTG-PL-2024-03-13-VOT-ITM-941757',
      '2024-03-13',
      { position: 'favor' },
    ],
    [
      'voters',
      'mtg-pl-2024-03-13-vot-itm-941757',
      '2024-03-13',
      { position: 'against', resolve_names: true, roster_term: 9 },
    ],
    ['decision', 'MTG-PL-2025-12-17-VOT-ITM-978310', '2025-12-17', {}],
    // Term 8 vote items, to 2019-04, carry a second number.
    ['decision', 'MTG-PL-2018-12-12-VOT-ITM-754013-13', '2018-12-12', {}],
    ['voters', 'MTG-PL-2018-12-12-VOT-ITM-754013-13', '2018-12-12', { position: 'abstention' }],
    ['decision', 'MTG-PL-2024-03-12-VOT-ITM-941000', '2024-03-13', {}],
  ] as const)(
    'refuses %s decision_id %s, a vote item ID, before HTTP',
    async (mode, decision_id, sitting_id, extra) => {
      const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
      const result = await runToolContract(getPlenaryVotesTool, {
        mode,
        sitting_id,
        decision_id,
        ...extra,
      });
      expectErrorTwin(
        result,
        'invalid_filter',
        "Retry with this value as vote_item_id in mode decisions, which lists that vote item's decisions with their decision_id values.",
        JsonRpcErrorCode.ValidationError,
      );
      const message = `decision_id ${JSON.stringify(decision_id)} is a vote item ID: pass it as vote_item_id. decision_id takes a decision ID, MTG-PL-YYYY-MM-DD-DEC-N, from a decisions row.`;
      expect(result.structuredContent).toMatchObject({ error: { message } });
      expect(contractText(result)).toContain(message);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each([
    'mtg-pl-2024-03-13-vot-itm-941757',
    'eli/dl/event/Mtg-Pl-2024-03-13-Vot-Itm-941757',
    'https://data.europarl.europa.eu/eli/dl/event/mtg-pl-2024-03-13-vot-itm-941757',
  ])('answers vote_item_id %s as its upper-case ID', async (vote_item_id) => {
    const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { sitting_id: '2024-03-13', vote_item_id }),
    );
    expect(data).toMatchObject({
      decisions: [{ decision_id: 'MTG-PL-2024-03-13-DEC-166051', favor: 523 }],
      totalCount: 1,
      appliedFilters: { vote_item_id: 'MTG-PL-2024-03-13-VOT-ITM-941757' },
    });
    expect(data).not.toHaveProperty('notice');
    expect(requestPaths(fetcher)).toEqual([decisionsRoute0313]);
  });

  it.each(['mtg-pl-2024-03-13-dec-166051', 'eli/dl/event/Mtg-Pl-2024-03-13-Dec-166051'])(
    'answers decision_id %s as its upper-case ID in decision and voters modes',
    async (decision_id) => {
      const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
      const record = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          mode: 'decision',
          sitting_id: '2024-03-13',
          decision_id,
        }),
      );
      expect(record).toMatchObject({
        decision_id: 'MTG-PL-2024-03-13-DEC-166051',
        decision: { decision_id: 'MTG-PL-2024-03-13-DEC-166051', favor: 523 },
        appliedFilters: { decision_id: 'MTG-PL-2024-03-13-DEC-166051' },
      });
      const voters = expectSuccessTwin(
        await runToolContract(getPlenaryVotesTool, {
          mode: 'voters',
          sitting_id: '2024-03-13',
          decision_id,
          position: 'favor',
        }),
      );
      expect(voters).toMatchObject({
        decision_id: 'MTG-PL-2024-03-13-DEC-166051',
        voters: [{ mep_id: '197448' }, { mep_id: '1892' }, { mep_id: '28226' }],
        totalCount: 3,
      });
      expect(requestPaths(fetcher)).toEqual([decisionsRoute0313, decisionsRoute0313]);
    },
  );

  it.each([
    ['decision_id', 'mtg-pl-2024-03-13-dec-166051', { mode: 'decision' }],
    ['decision_id', 'mtg-pl-2024-03-13-dec-166051', { mode: 'voters', position: 'favor' }],
    ['vote_item_id', 'mtg-pl-2024-03-13-vot-itm-941757', {}],
  ] as const)(
    'rejects lower-case %s %s dated off sitting_id before HTTP, quoting it as passed',
    async (parameter, value, extra) => {
      const fetcher = installToolHttp(() => envelopeResponse(decisionRecords0313));
      const result = await runToolContract(getPlenaryVotesTool, {
        sitting_id: '2024-03-12',
        ...(parameter === 'decision_id' ? { decision_id: value } : { vote_item_id: value }),
        ...extra,
      });
      expectErrorTwin(
        result,
        'invalid_filter',
        `Retry with sitting_id 2024-03-13, the date in ${parameter}.`,
        JsonRpcErrorCode.ValidationError,
      );
      const message = `${parameter} ${JSON.stringify(value)} belongs to the 2024-03-13 sitting, not to sitting_id "2024-03-12"; both must name the same sitting.`;
      expect(result.structuredContent).toMatchObject({ error: { message } });
      expect(contractText(result)).toContain(message);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );
});

describe('euparl_get_plenary_votes voters name resolution without a named voter', () => {
  const provenance =
    'Names are published identities in the selected term roster, not proof of spelling or affiliation on the vote date.';
  const zeroResolution = (term: number, sitting_date: string) => ({
    scope: 'parliamentary_term',
    term,
    sitting_date,
    resolved: 0,
    unresolved: 0,
  });
  const unpublished = {
    ...selected,
    mode: 'voters',
    position: 'intended_abstention',
    resolve_names: true,
    roster_term: 9,
  } as const;
  const unpublishedDecision = { ...decisionRecord, had_voter_intended_abstention: undefined };
  /** structuredContent the previous release returned for a position Parliament does not publish. */
  const unpublishedResult = {
    mode: 'voters',
    sitting_id: 'MTG-PL-2025-01-15',
    decision_id: 'MTG-PL-2025-01-15-DEC-900001',
    position: 'intended_abstention',
    voters: [],
    page: {
      offset: 0,
      limit: 20,
      returned: 0,
      has_more: false,
      snapshot: '10b18c87be3dffa8a86508159290b8dd7976d485ba2783608a19f70582dc8299',
    },
    voter_resolution: zeroResolution(9, '2025-01-15'),
    appliedFilters: {
      mode: 'voters',
      sitting_id: 'MTG-PL-2025-01-15',
      language: 'en',
      decision_id: 'MTG-PL-2025-01-15-DEC-900001',
      position: 'intended_abstention',
      resolve_names: true,
      roster_term: 9,
    },
    notice: `${provenance} This voter position array was not published in the response.`,
    available: false,
  };
  /** Live shape of MTG-PL-2019-01-14-DEC-100087: each recorded voter array holds only "person/". */
  const unnamed20190114 = {
    id: 'eli/dl/event/MTG-PL-2019-01-14-DEC-100087',
    type: 'Vote',
    activity_date: '2019-01-14',
    activity_id: 'MTG-PL-2019-01-14-DEC-100087',
    decision_method: 'def/ep-decision-methods/VOTE_ELECTRONIC_ROLLCALL',
    had_voter_abstention: ['person/'],
    had_voter_against: ['person/'],
    had_voter_favor: ['person/'],
    number_of_votes_abstention: 18,
    number_of_votes_against: 153,
    number_of_votes_favor: 143,
  };
  const voters0115 = { ...selected, mode: 'voters', resolve_names: true, roster_term: 9 } as const;
  /** Positions that name no voter, each with the output the previous release returned for it. */
  const zeroVoterCases = [
    [
      'an unpublished position',
      [unpublishedDecision],
      unpublished,
      {
        voters: [],
        available: false,
        voter_resolution: zeroResolution(9, '2025-01-15'),
        notice: `${provenance} This voter position array was not published in the response.`,
      },
    ],
    [
      'a published empty position',
      [decisionRecord],
      { ...voters0115, position: 'abstention' },
      {
        voters: [],
        available: true,
        totalCount: 0,
        voter_resolution: zeroResolution(9, '2025-01-15'),
        notice: provenance,
      },
    ],
    [
      'a position of entries naming no person',
      [unnamed20190114],
      {
        sitting_id: '2019-01-14',
        decision_id: 'MTG-PL-2019-01-14-DEC-100087',
        mode: 'voters',
        position: 'favor',
        resolve_names: true,
        roster_term: 8,
      },
      {
        voters: [],
        available: true,
        totalCount: 0,
        voter_resolution: zeroResolution(8, '2019-01-14'),
        notice: `${provenance} Parliament publishes voter entries that name no person (person/ with no identifier) on some decisions; they are left out of voters, voter_counts and mep_position, and favor, against and abstention keep the published tallies.`,
      },
    ],
    [
      'a position of malformed person references',
      [{ ...decisionRecord, had_voter_favor: ['person/abc'] }],
      { ...voters0115, position: 'favor' },
      {
        voters: [],
        available: true,
        totalCount: 0,
        voter_resolution: zeroResolution(9, '2025-01-15'),
        notice: `Parliament published a malformed person reference "person/abc" on MTG-PL-2025-01-15-DEC-900001; the reference was omitted. ${provenance}`,
      },
    ],
  ] as const;
  /** Decisions route answers `decisions`; the roster route serves the roster or fails like an unreadable one. */
  const http = (decisions: readonly unknown[], roster: 'served' | 'failing') =>
    installToolHttp((url) =>
      url.pathname.endsWith('/decisions')
        ? envelopeResponse([...decisions])
        : roster === 'served'
          ? envelopeResponse(rosterRecords)
          : new Response(null, { status: 500 }),
    );

  it('returns the previous structuredContent for an unpublished position with resolve_names', async () => {
    http([unpublishedDecision], 'served');
    expect(expectSuccessTwin(await runToolContract(getPlenaryVotesTool, unpublished))).toEqual(
      unpublishedResult,
    );
  });

  it.each(zeroVoterCases)(
    'keeps voter_resolution with zero counts for %s',
    async (_case, decisions, input, expected) => {
      http(decisions, 'served');
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(data).toMatchObject(expected);
      if (!('totalCount' in expected)) expect(data).not.toHaveProperty('totalCount');
    },
  );

  it.each(zeroVoterCases)(
    'reads no roster for %s, so an unreadable roster cannot fail the call',
    async (_case, decisions, input, expected) => {
      const fetcher = http(decisions, 'failing');
      const data = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
      expect(data).toMatchObject(expected);
      if (!('totalCount' in expected)) expect(data).not.toHaveProperty('totalCount');
      expect(requestPaths(fetcher)).toEqual([
        `/api/v2/meetings/MTG-PL-${input.sitting_id}/decisions`,
      ]);
    },
  );

  it('returns the previous structuredContent for an unpublished position without the roster', async () => {
    const fetcher = http([unpublishedDecision], 'failing');
    expect(expectSuccessTwin(await runToolContract(getPlenaryVotesTool, unpublished))).toEqual(
      unpublishedResult,
    );
    expect(requestPaths(fetcher)).toEqual([decisions0115]);
  });

  it('continues past the end of a published empty position on its snapshot, without the roster', async () => {
    const fetcher = http([decisionRecord], 'failing');
    const input = { ...voters0115, position: 'abstention' } as const;
    const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, input));
    const next = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, {
        ...input,
        offset: 20,
        snapshot: snapshotOf(first),
      }),
    );
    expect(next).toMatchObject({
      voters: [],
      page: { offset: 20, returned: 0, has_more: false, snapshot: snapshotOf(first) },
      voter_resolution: zeroResolution(9, '2025-01-15'),
      available: true,
      totalCount: 0,
    });
    expect(requestPaths(fetcher)).toEqual([decisions0115, decisions0115]);
  });

  it('still reads the roster once when the position names a voter', async () => {
    const fetcher = http([decisionRecord], 'served');
    const data = expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...voters0115, position: 'favor' }),
    );
    expect(data).toMatchObject({
      voters: [
        { mep_id: '900000001', name: 'Alex EXAMPLE' },
        { mep_id: '900000002', name: 'Élodie DEMO' },
      ],
      voter_resolution: { ...zeroResolution(9, '2025-01-15'), resolved: 2 },
      available: true,
      totalCount: 2,
      notice: provenance,
    });
    expect(requestPaths(fetcher)).toEqual([decisions0115, '/api/v2/meps']);
  });
});
