/** @fileoverview Procedure section contracts, nested evidence, and stateless continuations. */
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getProcedureTool } from '../../src/mcp-server/tools/definitions/get-procedure.tool.js';
import {
  contractText,
  expectErrorTwin,
  expectSuccessTwin,
  installToolHttp,
} from '../helpers/eu-parliament-contract.js';
import { envelopeResponse } from '../helpers/eu-parliament-fixtures.js';

const snapshotHint =
  'Repeat the same tool call with offset 0 and no snapshot, then use the returned snapshot for continuation.';
const rejectedHint =
  'Call euparl_list_reference for supported filters and identifiers, then retry with a narrower supported request.';
const rateHint = 'Wait for the reported retry interval, then repeat the same euparl tool call.';
const procedure = {
  id: 'eli/dl/proc/2025-9001',
  process_id: '2025-9001',
  label: '2025/9001(COD)',
  process_type: 'def/ep-procedure-types/COD',
  current_stage: 'def/stages/ADOPTED',
  process_title: {
    en: 'Example `code` **literal**\n[title](https://example.org) | \\ end',
    fr: 'Titre exemple',
  },
  consists_of: [
    {
      id: 'eli/dl/event/EXAMPLE-1',
      activity_id: 'EXAMPLE-1',
      activity_date: '2025-01-15',
      had_activity_type: 'def/ep-activities/PLENARY_VOTE',
      occured_at_stage: 'def/stages/RDG1',
      decided_on_a_realization_of: ['eli/dl/doc/A-10-2025-900001'],
      was_scheduled_in: ['eli/dl/event/MTG-PL-2025-01-15'],
    },
    {
      id: 'eli/dl/event/EXAMPLE-2',
      based_on_a_realization_of: ['eli/dl/doc/A-10-2025-900001'],
      recorded_in_a_realization_of: ['eli/dl/doc/PV-10-2025-01-15'],
    },
  ],
  had_participation: [
    {
      id: 'eli/dl/participation/EXAMPLE-1',
      had_participant_person: ['person/900000001'],
      had_participant_organization: ['org/EXAMPLE'],
      participation_role: 'def/ep-roles/AUTHOR',
      activity_date: '2024-01-15',
      occured_at_stage: 'def/stages/RDG1',
      politicalGroup: 'org/HISTORICAL',
      participation_in_name_of: 'org/REPRESENTED',
      parliamentary_term: 'org/ep-9',
    },
    { id: 'eli/dl/participation/EXAMPLE-2', had_participant_person: ['person/900000002'] },
  ],
};
const reorder = <T>(items: T[], reverse: boolean) => (reverse ? items.toReversed() : items);
/** The same records in upstream order, or with every top-level and nested array reversed. */
const reorderingProcedure = (reverse: boolean) => ({
  id: 'eli/dl/proc/2025-9002',
  process_id: '2025-9002',
  created_a_realization_of: reorder(['eli/dl/doc/DOC-9', 'eli/dl/doc/DOC-5'], reverse),
  consists_of: reorder(
    [
      {
        id: 'eli/dl/event/EV-C',
        activity_id: 'EV-C',
        activity_date: '2025-03-01',
        based_on_a_realization_of: reorder(
          ['eli/dl/doc/DOC-3', 'eli/dl/doc/DOC-1', 'eli/dl/doc/DOC-2'],
          reverse,
        ),
      },
      {
        id: 'eli/dl/event/EV-A',
        activity_id: 'EV-A',
        recorded_in_a_realization_of: ['eli/dl/doc/DOC-4'],
      },
      {
        id: 'eli/dl/event/EV-B',
        activity_id: 'EV-B',
        activity_date: '2024-12-01',
        was_scheduled_in: reorder(['eli/dl/event/MTG-2', 'eli/dl/event/MTG-1'], reverse),
      },
      { id: 'eli/dl/event/EV-D', activity_id: 'EV-D', activity_date: '2024-12-01' },
    ],
    reverse,
  ),
  had_participation: reorder(
    [
      {
        id: 'eli/dl/participation/P-2',
        activity_date: '2024-05-01',
        had_participant_person: reorder(['person/900000002', 'person/900000001'], reverse),
        had_participant_organization: reorder(['org/B', 'org/A'], reverse),
      },
      { id: 'eli/dl/participation/P-3', had_participant_person: ['person/900000003'] },
      { id: 'eli/dl/participation/P-1', activity_date: '2024-05-01' },
      { id: 'eli/dl/participation/P-0', activity_date: '2023-01-01' },
    ],
    reverse,
  ),
});
const sortedSections = {
  events: [
    { id: 'EV-B', date: '2024-12-01', document_ids: [], sitting_ids: ['MTG-1', 'MTG-2'] },
    { id: 'EV-D', date: '2024-12-01', document_ids: [], sitting_ids: [] },
    { id: 'EV-C', date: '2025-03-01', document_ids: ['DOC-1', 'DOC-2', 'DOC-3'], sitting_ids: [] },
    { id: 'EV-A', document_ids: ['DOC-4'], sitting_ids: [] },
  ],
  participants: [
    {
      id: 'eli/dl/participation/P-0',
      date: '2023-01-01',
      person_ids: [],
      organization_ids: [],
    },
    {
      id: 'eli/dl/participation/P-1',
      date: '2024-05-01',
      person_ids: [],
      organization_ids: [],
    },
    {
      id: 'eli/dl/participation/P-2',
      date: '2024-05-01',
      person_ids: ['900000001', '900000002'],
      organization_ids: ['org/A', 'org/B'],
    },
    { id: 'eli/dl/participation/P-3', person_ids: ['900000003'], organization_ids: [] },
  ],
  documents: ['DOC-1', 'DOC-2', 'DOC-3', 'DOC-4', 'DOC-5', 'DOC-9'].map((document_id) => ({
    document_id,
    source_url: `https://data.europarl.europa.eu/eli/dl/doc/${document_id}`,
  })),
};
const snapshotOf = (data: Record<string, unknown>) =>
  z.object({ snapshot: z.string() }).parse(data.page).snapshot;
afterEach(() => vi.useRealTimers());

describe('euparl_get_procedure contract', () => {
  it('reports the last dated event in the overview regardless of the events page', async () => {
    const publication = {
      id: 'eli/dl/event/2021-0106-PUB-2024-07-12',
      activity_date: '2024-07-12',
      had_activity_type: 'def/ep-activities/PUBLICATION_OFFICIAL_JOURNAL',
    };
    const fetcher = installToolHttp(() =>
      envelopeResponse([
        {
          ...procedure,
          current_stage: 'http://publications.europa.eu/resource/authority/procedure-phase/RDG1',
          consists_of: [
            publication,
            { id: 'eli/dl/event/SIGN', activity_date: '2024-06-13' },
            { id: 'eli/dl/event/UNDATED' },
          ],
        },
      ]),
    );
    const procedure_id = procedure.process_id;
    const first = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id, section: 'events', limit: 1 }),
    );
    expect(first.events).toEqual([
      { id: 'SIGN', date: '2024-06-13', document_ids: [], sitting_ids: [] },
    ]);
    expect(first).not.toHaveProperty('latest_event');
    const overview = expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id }));
    expect(overview).toMatchObject({
      stage: 'http://publications.europa.eu/resource/authority/procedure-phase/RDG1',
      latest_event: {
        id: '2021-0106-PUB-2024-07-12',
        date: '2024-07-12',
        activity_type: 'def/ep-activities/PUBLICATION_OFFICIAL_JOURNAL',
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('breaks date ties in event order (reverse: %s)', async (reverse) => {
    const date = '2025-01-02';
    const vote = 'def/ep-activities/PLENARY_VOTE';
    const activity = 'def/ep-activities/PLENARY_ACTIVITY';
    const events = [
      { id: 'eli/dl/event/EV-A', activity_date: date },
      { id: 'eli/dl/event/EV-B', activity_date: date, had_activity_type: vote },
      {
        id: 'eli/dl/event/EV-B',
        'eli-dl:activity_date': { '@value': '2025-01-02T00:00:00+02:00' },
        had_activity_type: reverse ? [activity, vote] : [vote, activity],
      },
      { id: 'eli/dl/event/ZZZ' },
    ];
    const fetcher = installToolHttp(() =>
      envelopeResponse([{ ...procedure, consists_of: reorder(events, reverse) }]),
    );
    const data = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id: procedure.process_id }),
    );
    expect(data.latest_event).toEqual({
      id: 'EV-B',
      date,
      activity_type_values: [activity, vote],
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('omits the latest event without a published date and keeps a dated event without type', async () => {
    const id = 'eli/dl/event/EV-X';
    const get = (activity_date?: string) => {
      installToolHttp(() =>
        envelopeResponse([{ ...procedure, consists_of: [{ id, activity_date }] }]),
      );
      return runToolContract(getProcedureTool, { procedure_id: procedure.process_id });
    };
    expect(expectSuccessTwin(await get())).not.toHaveProperty('latest_event');
    expect(expectSuccessTwin(await get('2025-01-02')).latest_event).toEqual({
      id: 'EV-X',
      date: '2025-01-02',
    });
  });

  it('routes a vote-results event id to vote_item_id and older sittings to decision labels', () => {
    const event = z
      .object({
        properties: z.object({
          events: z.object({
            items: z.object({
              properties: z.object({
                id: z.object({ description: z.string() }),
                sitting_ids: z.object({ description: z.string() }),
              }),
            }),
          }),
        }),
      })
      .parse(z.toJSONSchema(getProcedureTool.output)).properties.events.items.properties;
    expect(event.id.description).toContain(
      'A PLENARY_VOTE_RESULTS event id is a vote item: pass it as vote_item_id to euparl_get_plenary_votes',
    );
    expect(event.sitting_ids.description).toContain('decisions with vote_item_id or document_id');
    expect(event.sitting_ids.description).toContain('match label_contains to the report citation');
    expect(event.sitting_ids.description).toContain(
      "match label_contains to the report citation (a document_ids entry is cited with its prefix and term joined and the year after the number, so A-9-2022-0116 is A9-0116/2022 and the joint motion RC-9-2022-0257 is RC-B9-0257/2022) or to words of the vote item's title in the title's language (decision records start",
    );
    expect(event.sitting_ids.description).toContain(
      "Older sittings publish vote items without decision links and decisions without report relations, so neither filter matches there: list the sitting's vote items with mode vote_items",
    );
    expect(event.sitting_ids.description).toContain(
      'decision records start with the 2019-01-14 sitting',
    );
    expect(event.sitting_ids.description).not.toContain('publish no vote items');
  });
  it.each([
    '2025-9001',
    '2025/9001(COD)',
    'eli/dl/proc/2025-9001',
    'https://data.europarl.europa.eu/eli/dl/proc/2025-9001',
  ])('resolves %s to the exact canonical route and rich overview', async (procedure_id) => {
    const fetcher = installToolHttp(() => envelopeResponse([procedure]));
    const data = expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id }));
    expect(data).toMatchObject({
      found: true,
      procedure_id: '2025-9001',
      reference: '2025/9001(COD)',
      title: {
        value: 'Example `code` **literal**\n[title](https://example.org) | \\ end',
        language: 'en',
      },
      process_type: 'def/ep-procedure-types/COD',
      stage: 'def/stages/ADOPTED',
      source_url: 'https://data.europarl.europa.eu/eli/dl/proc/2025-9001',
      section: 'overview',
      available_sections: [
        { name: 'events', count: 2 },
        { name: 'participants', count: 2 },
        { name: 'documents', count: 2 },
        { name: 'agenda_items', count: 0 },
      ],
      appliedFilters: { procedure_id: '2025-9001', section: 'overview', language: 'en' },
    });
    expect(data).not.toHaveProperty('events');
    expect(data).not.toHaveProperty('participants');
    expect(data).not.toHaveProperty('documents');
    expect(data).not.toHaveProperty('agenda_items');
    expect(data).not.toHaveProperty('page');
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).pathname).toBe(
      '/api/v2/procedures/2025-9001',
    );
  });

  it('pages scheduled agenda items across reordered Parliament responses', async () => {
    const row = (date: string, point: string, kind: string) => ({
      id: `eli/dl/event/MTG-PL-${date}-OJ-ITM-${point}`,
      activity_date: date,
      notation_agendaPoint: point,
      had_activity_type: `def/ep-activities/PLENARY_${kind}`,
      documented_by_a_realization_of: [`eli/dl/doc/OJQ-9-${date}`],
    });
    const rows = [
      row('2026-11-25', 'V-61', 'VOTE'),
      row('2024-04-10', 'V-34', 'VOTE'),
      {
        ...row('2024-04-10', 'D-34', 'DEBATE'),
        occured_at_stage: 'def/stages/RDG1',
      },
    ];
    installToolHttp((_url, _init, index) =>
      envelopeResponse([
        {
          id: 'eli/dl/proc/2023-0131',
          was_scheduled_in: reorder(rows, index % 2 === 1),
        },
      ]),
    );
    const input = { procedure_id: '2023-0131', section: 'agenda_items', limit: 1 } as const;
    const first = expectSuccessTwin(await runToolContract(getProcedureTool, input));
    expect(first.agenda_items).toEqual([
      {
        agenda_item_id: 'MTG-PL-2024-04-10-OJ-ITM-D-34',
        date: '2024-04-10',
        agenda_point: 'D-34',
        activity_type: 'def/ep-activities/PLENARY_DEBATE',
        stage: 'def/stages/RDG1',
        document_ids: ['OJQ-9-2024-04-10'],
      },
    ]);
    expect(first.totalCount).toBe(3);
    const snapshot = snapshotOf(first);
    const rest = expectSuccessTwin(
      await runToolContract(getProcedureTool, { ...input, snapshot, offset: 1, limit: 2 }),
    );
    expect(rest.agenda_items).toMatchObject([{ agenda_point: 'V-34' }, { agenda_point: 'V-61' }]);
    expect(snapshotOf(rest)).toBe(snapshot);
    const past = expectSuccessTwin(
      await runToolContract(getProcedureTool, { ...input, snapshot, offset: 3 }),
    );
    expect(past.agenda_items).toEqual([]);
    rows.pop();
    expectErrorTwin(
      await runToolContract(getProcedureTool, { ...input, snapshot, offset: 1 }),
      'snapshot_changed',
      snapshotHint,
    );
  });

  it('counts bare agenda references and interprets their metadata only in the agenda section', async () => {
    const procedure_id = '2025-9001';
    const reference = 'eli/dl/event/MTG-PL-2025-01-15-OJ-ITM-D-8';
    for (const published of [reference, [reference]]) {
      installToolHttp(() => envelopeResponse([{ ...procedure, was_scheduled_in: published }]));
      const overview = expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id }));
      expect(overview.available_sections).toContainEqual({ name: 'agenda_items', count: 1 });
      const agenda = expectSuccessTwin(
        await runToolContract(getProcedureTool, { procedure_id, section: 'agenda_items' }),
      );
      expect(agenda.agenda_items).toEqual([
        { agenda_item_id: 'MTG-PL-2025-01-15-OJ-ITM-D-8', document_ids: [] },
      ]);
    }

    installToolHttp(() =>
      envelopeResponse([
        { ...procedure, was_scheduled_in: [{ id: reference, activity_date: 42 }] },
      ]),
    );
    const overview = expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id }));
    expect(overview.available_sections).toContainEqual({ name: 'agenda_items', count: 1 });
    const events = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id, section: 'events' }),
    );
    expect(events.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'EXAMPLE-1',
        }),
      ]),
    );
    const invalid = await runToolContract(getProcedureTool, {
      procedure_id,
      section: 'agenda_items',
    });
    expect(invalid.structuredContent).toMatchObject({
      error: {
        code: JsonRpcErrorCode.SerializationError,
        message: 'Parliament returned an unexpected JSON-LD record shape.',
      },
    });
  });

  it('renders every historical participant field without joining current affiliations', async () => {
    installToolHttp(() => envelopeResponse([procedure]));
    const data = expectSuccessTwin(
      await runToolContract(getProcedureTool, {
        procedure_id: '2025-9001',
        section: 'participants',
      }),
    );
    expect(data.participants).toEqual([
      {
        id: 'eli/dl/participation/EXAMPLE-1',
        person_ids: ['900000001'],
        organization_ids: ['org/EXAMPLE'],
        role: 'def/ep-roles/AUTHOR',
        date: '2024-01-15',
        stage: 'def/stages/RDG1',
        political_group_id: 'org/HISTORICAL',
        represented_organization_id: 'org/REPRESENTED',
        term_id: 'org/ep-9',
      },
      { id: 'eli/dl/participation/EXAMPLE-2', person_ids: ['900000002'], organization_ids: [] },
    ]);
    expect(data.totalCount).toBe(2);
  });

  it('renders deeper event relations and deduplicated documents with active public links', async () => {
    installToolHttp(() => envelopeResponse([procedure]));
    const events = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id: '2025-9001', section: 'events' }),
    );
    expect(events.events).toEqual([
      {
        id: 'EXAMPLE-1',
        date: '2025-01-15',
        activity_type: 'def/ep-activities/PLENARY_VOTE',
        stage: 'def/stages/RDG1',
        document_ids: ['A-10-2025-900001'],
        sitting_ids: ['MTG-PL-2025-01-15'],
      },
      { id: 'EXAMPLE-2', document_ids: ['A-10-2025-900001', 'PV-10-2025-01-15'], sitting_ids: [] },
    ]);
    const documents = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id: '2025-9001', section: 'documents' }),
    );
    expect(documents.documents).toEqual([
      {
        document_id: 'A-10-2025-900001',
        source_url: 'https://data.europarl.europa.eu/eli/dl/doc/A-10-2025-900001',
      },
      {
        document_id: 'PV-10-2025-01-15',
        source_url: 'https://data.europarl.europa.eu/eli/dl/doc/PV-10-2025-01-15',
      },
    ]);
  });

  it.each(['events', 'participants', 'documents'] as const)(
    'continues %s with complete snapshots and handles offsets past the end',
    async (section) => {
      installToolHttp(() => envelopeResponse([procedure]));
      const first = expectSuccessTwin(
        await runToolContract(getProcedureTool, { procedure_id: '2025-9001', section, limit: 1 }),
      );
      expect(first).toMatchObject({
        page: { offset: 0, limit: 1, returned: 1, has_more: true, next_offset: 1 },
        totalCount: 2,
        truncated: true,
        shown: 1,
        cap: 1,
      });
      expect(first.notice).toBe('Continue with offset 1 and the returned snapshot.');
      const snapshot = snapshotOf(first);
      const second = expectSuccessTwin(
        await runToolContract(getProcedureTool, {
          procedure_id: '2025-9001',
          section,
          offset: 1,
          limit: 1,
          snapshot,
        }),
      );
      expect(second).toMatchObject({ page: { offset: 1, returned: 1, has_more: false, snapshot } });
      const expected =
        section === 'events'
          ? { id: 'EXAMPLE-2' }
          : section === 'participants'
            ? { id: 'eli/dl/participation/EXAMPLE-2', person_ids: ['900000002'] }
            : { document_id: 'PV-10-2025-01-15' };
      expect(second[section]).toEqual([expect.objectContaining(expected)]);
      const pastEnd = expectSuccessTwin(
        await runToolContract(getProcedureTool, {
          procedure_id: '2025-9001',
          section,
          offset: 1000,
          snapshot,
        }),
      );
      expect(pastEnd[section]).toEqual([]);
      expect(pastEnd.page).toMatchObject({ offset: 1000, returned: 0, has_more: false });
    },
  );

  it.each(['events', 'participants', 'documents'] as const)(
    'keeps the %s snapshot and pages every record once when upstream reorders between calls',
    async (section) => {
      const fetcher = installToolHttp((_url, _init, index) =>
        envelopeResponse([reorderingProcedure(index % 2 === 1)]),
      );
      const records: unknown[] = [];
      let snapshot: string | undefined;
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const data = expectSuccessTwin(
          await runToolContract(getProcedureTool, {
            procedure_id: '2025-9002',
            section,
            limit: 2,
            offset,
            ...(snapshot !== undefined && { snapshot }),
          }),
        );
        snapshot ??= snapshotOf(data);
        expect(snapshotOf(data)).toBe(snapshot);
        records.push(...z.array(z.unknown()).parse(data[section]));
        offset = z.object({ next_offset: z.number().optional() }).parse(data.page).next_offset;
      }
      expect(records).toEqual(sortedSections[section]);
      expect(fetcher.mock.calls.length).toBe(Math.ceil(sortedSections[section].length / 2));
    },
  );

  it('pages whole events alongside snapshot continuation', async () => {
    const events = Array.from({ length: 126 }, (_, index) => ({
      id: `eli/dl/event/EXAMPLE-${index}`,
    }));
    installToolHttp(() => envelopeResponse([{ id: procedure.id, consists_of: events }]));
    const data = expectSuccessTwin(
      await runToolContract(getProcedureTool, {
        procedure_id: '2025-9001',
        section: 'events',
        limit: 125,
      }),
    );
    expect(data.events).toHaveLength(125);
    expect(data).toMatchObject({
      page: { limit: 125, returned: 125, next_offset: 125 },
      totalCount: 126,
      cap: 125,
      shown: 125,
    });
    expect(data.notice).toBe('Continue with offset 125 and the returned snapshot.');
  });

  it.each(['events', 'participants', 'documents', 'agenda_items'] as const)(
    'renders a genuinely sparse empty %s collection',
    async (section) => {
      installToolHttp(() => envelopeResponse([{ id: procedure.id }]));
      const data = expectSuccessTwin(
        await runToolContract(getProcedureTool, {
          procedure_id: '2025-9001',
          section,
          language: '',
        }),
      );
      expect(data[section]).toEqual([]);
      expect(data).toMatchObject({
        found: true,
        totalCount: 0,
        page: { returned: 0, has_more: false },
        appliedFilters: { language: 'en' },
      });
      expect(data).not.toHaveProperty('title');
      expect(data).not.toHaveProperty('reference');
    },
  );

  it.each([204, 404])(
    'renders missing HTTP %i as found false with exact text and discovery guidance',
    async (status) => {
      installToolHttp(() => new Response(null, { status }));
      const result = await runToolContract(getProcedureTool, { procedure_id: '2025-9001' });
      const data = expectSuccessTwin(result);
      expect(data).toEqual({
        found: false,
        procedure_id: '2025-9001',
        source_url: 'https://data.europarl.europa.eu/eli/dl/proc/2025-9001',
        section: 'overview',
        appliedFilters: { procedure_id: '2025-9001', section: 'overview', language: 'en' },
        notice:
          'No procedure detail was published. Call euparl_list_procedures to discover references.',
      });
      expect(result.content[0]).toEqual({
        type: 'text',
        text: 'result.found: false\n\nresult.procedure_id: ` "2025-9001" `\n\nresult.source_url: [` "https://data.europarl.europa.eu/eli/dl/proc/2025-9001" `](<https://data.europarl.europa.eu/eli/dl/proc/2025-9001>)\n\nresult.section: ` "overview" `',
      });
    },
  );

  it('preserves fallback notices on both surfaces', async () => {
    installToolHttp(() => envelopeResponse([procedure]));
    const data = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id: '2025-9001', language: 'pl' }),
    );
    expect(data.title).toEqual({ value: procedure.process_title.en, language: 'en' });
    expect(data.notice).toBe('Requested language pl unavailable; returned published en text.');
  });

  it.each([
    [
      procedure,
      'procedure_id "2025/9001(INI)" names type INI, but Parliament publishes procedure 2025-9001 as type COD.',
      'Retry with procedure_id 2025-9001, without the type suffix, or 2025-9001(COD).',
    ],
    [
      { ...procedure, process_type: undefined },
      'procedure_id "2025/9001(INI)" names type INI, but Parliament publishes no type for procedure 2025-9001.',
      'Retry with procedure_id 2025-9001, without the type suffix.',
    ],
  ])(
    'rejects a citation type conflict naming the published type after one request (%#)',
    async (record, message, hint) => {
      const fetcher = installToolHttp(() => envelopeResponse([record]));
      const failure = await runToolContract(getProcedureTool, { procedure_id: '2025/9001(INI)' });
      expectErrorTwin(failure, 'invalid_filter', hint, JsonRpcErrorCode.ValidationError);
      expect(contractText(failure)).toContain(message);
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    [
      { section: 'overview' as const, offset: 1 },
      'Use offset 0 for overview, or select events, participants, documents or agenda_items for continuation.',
    ],
    [
      { section: 'events' as const, offset: 1 },
      'Pass the previous page.snapshot with the same filters, or restart at offset 0 without snapshot.',
    ],
  ])('rejects incompatible continuation %j before HTTP', async (input, hint) => {
    const fetcher = installToolHttp(() => envelopeResponse([procedure]));
    expectErrorTwin(
      await runToolContract(getProcedureTool, { procedure_id: '2025-9001', ...input }),
      'invalid_mode_fields',
      hint,
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects unsupported language with declared recovery', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([procedure]));
    expectErrorTwin(
      await runToolContract(getProcedureTool, { procedure_id: '2025-9001', language: 'xx' }),
      'invalid_filter',
      'Call euparl_list_reference with topic identifiers for every accepted code, then retry language with one of them.',
      JsonRpcErrorCode.ValidationError,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('detects changed fields beyond the first page and reports restart recovery', async () => {
    installToolHttp((_url, _init, index) =>
      envelopeResponse([
        index === 0
          ? procedure
          : {
              ...procedure,
              consists_of: [
                procedure.consists_of[0],
                { ...procedure.consists_of[1], activity_date: '2025-02-01' },
              ],
            },
      ]),
    );
    const first = expectSuccessTwin(
      await runToolContract(getProcedureTool, {
        procedure_id: '2025-9001',
        section: 'events',
        limit: 1,
      }),
    );
    const result = await runToolContract(getProcedureTool, {
      procedure_id: '2025-9001',
      section: 'events',
      limit: 1,
      offset: 1,
      snapshot: snapshotOf(first),
    });
    expectErrorTwin(result, 'snapshot_changed', snapshotHint, JsonRpcErrorCode.Conflict);
  });

  it('detects changed retrieval scope even when selected rows are identical', async () => {
    installToolHttp(() => envelopeResponse([procedure]));
    const first = expectSuccessTwin(
      await runToolContract(getProcedureTool, {
        procedure_id: '2025-9001',
        section: 'events',
        limit: 1,
      }),
    );
    expectErrorTwin(
      await runToolContract(getProcedureTool, {
        procedure_id: '2025-9001',
        section: 'events',
        limit: 1,
        offset: 1,
        language: 'fr',
        snapshot: snapshotOf(first),
      }),
      'snapshot_changed',
      snapshotHint,
      JsonRpcErrorCode.Conflict,
    );
  });

  it('rejects blank and malformed identifiers at schema boundary', async () => {
    const fetcher = installToolHttp(() => envelopeResponse([procedure]));
    for (const procedure_id of ['', ' ', 'https://evil.example/2025-9001', '2025-9001?text=x']) {
      const result = await runToolContract(getProcedureTool, { procedure_id });
      expect(result).toMatchObject({
        isError: true,
        structuredContent: { error: { code: JsonRpcErrorCode.InvalidParams } },
      });
      expect(contractText(result)).toContain('euparl_get_procedure');
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('renders upstream rejection with exact recovery', async () => {
    installToolHttp(() => new Response('private trace', { status: 400 }));
    const result = await runToolContract(getProcedureTool, { procedure_id: '2025-9001' });
    expectErrorTwin(result, 'upstream_rejected', rejectedHint, JsonRpcErrorCode.InvalidParams);
    expect(contractText(result)).not.toContain('private trace');
  });

  it('renders rate-limit recovery after fake-timed bounded retries', async () => {
    vi.useFakeTimers();
    const fetcher = installToolHttp(
      () => new Response(null, { status: 429, headers: { 'retry-after': '1' } }),
      async (ms) => {
        await new Promise<void>((resolve) => setTimeout(resolve, ms));
      },
    );
    const pending = runToolContract(getProcedureTool, { procedure_id: '2025-9001' });
    await vi.runAllTimersAsync();
    const result = await pending;
    expectErrorTwin(result, 'upstream_rate_limited', rateHint, JsonRpcErrorCode.RateLimited);
    expect(result.structuredContent).toMatchObject({
      error: { data: { retry_after_ms: 1000, retryAfter: 1 } },
    });
    expect(contractText(result)).toContain(
      '(reason upstream_rate_limited · retryable · retry after 1 s)',
    );
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});

describe('euparl_get_procedure activity types', () => {
  const vote = 'def/ep-activities/PLENARY_VOTE';
  const activity = 'def/ep-activities/PLENARY_ACTIVITY';
  const procedure_id = '2022-0051';
  /**
   * 2022-0051 trimmed to its 2023-06-01 events: the minutes vote item publishes two activity types
   * beside single-type events, as on /procedures/2022-0051, and one agenda entry is given two as
   * well. `reverse` flips every multi-type array: the sitting's minutes route lists that item's
   * types in the other order.
   */
  const multiTypeProcedure = (reverse = false) => {
    const types = (values: string[]) => (reverse ? values.toReversed() : values);
    return {
      id: 'eli/dl/proc/2022-0051',
      process_id: '2022-0051',
      label: '2022/0051(COD)',
      consists_of: [
        {
          id: 'eli/dl/event/MTG-PL-2023-06-01-VOT-ITM-939184',
          activity_date: '2023-06-01',
          had_activity_type: 'def/ep-activities/PLENARY_VOTE_RESULTS',
        },
        {
          id: 'eli/dl/event/MTG-PL-2023-06-01-PVCRE-ITM-6-4',
          activity_id: 'MTG-PL-2023-06-01-PVCRE-ITM-6-4',
          activity_date: '2023-06-01',
          had_activity_type: types([vote, activity]),
          based_on_a_realization_of: ['eli/dl/doc/C-9-2022-0050', 'eli/dl/doc/A-9-2023-0184'],
          recorded_in_a_realization_of: ['eli/dl/doc/PV-9-2023-06-01-ITM-006-04'],
        },
        {
          id: 'eli/dl/event/2022-0051-DEC-DCPL-2023-06-01',
          activity_date: '2023-06-01',
          had_activity_type: 'def/ep-activities/PLENARY_AMEND',
        },
      ],
      had_participation: [
        { id: 'eli/dl/participation/P-1', had_participant_person: ['person/900000001'] },
      ],
      was_scheduled_in: [
        {
          id: 'eli/dl/event/MTG-PL-2023-06-01-OJ-ITM-V-12',
          activity_date: '2023-06-01',
          notation_agendaPoint: 'V-12',
          had_activity_type: types([vote, activity]),
        },
        {
          id: 'eli/dl/event/MTG-PL-2023-05-31-OJ-ITM-D-12',
          activity_date: '2023-05-31',
          notation_agendaPoint: 'D-12',
          had_activity_type: 'def/ep-activities/PLENARY_DEBATE',
        },
      ],
    };
  };
  const events = [
    {
      id: '2022-0051-DEC-DCPL-2023-06-01',
      date: '2023-06-01',
      activity_type: 'def/ep-activities/PLENARY_AMEND',
      document_ids: [],
      sitting_ids: [],
    },
    {
      id: 'MTG-PL-2023-06-01-PVCRE-ITM-6-4',
      date: '2023-06-01',
      activity_type_values: [activity, vote],
      document_ids: ['A-9-2023-0184', 'C-9-2022-0050', 'PV-9-2023-06-01-ITM-006-04'],
      sitting_ids: [],
    },
    {
      id: 'MTG-PL-2023-06-01-VOT-ITM-939184',
      date: '2023-06-01',
      activity_type: 'def/ep-activities/PLENARY_VOTE_RESULTS',
      document_ids: [],
      sitting_ids: [],
    },
  ];
  const agendaItems = [
    {
      agenda_item_id: 'MTG-PL-2023-05-31-OJ-ITM-D-12',
      date: '2023-05-31',
      activity_type: 'def/ep-activities/PLENARY_DEBATE',
      agenda_point: 'D-12',
      document_ids: [],
    },
    {
      agenda_item_id: 'MTG-PL-2023-06-01-OJ-ITM-V-12',
      date: '2023-06-01',
      activity_type_values: [activity, vote],
      agenda_point: 'V-12',
      document_ids: [],
    },
  ];

  it('answers every section of a procedure whose vote event publishes two activity types', async () => {
    installToolHttp(() => envelopeResponse([multiTypeProcedure()]));
    const overview = expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id }));
    expect(overview).toMatchObject({
      found: true,
      reference: '2022/0051(COD)',
      available_sections: [
        { name: 'events', count: 3 },
        { name: 'participants', count: 1 },
        { name: 'documents', count: 3 },
        { name: 'agenda_items', count: 2 },
      ],
    });
    for (const section of ['participants', 'documents'] as const)
      expect(
        expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id, section })),
      ).toMatchObject({ found: true, totalCount: section === 'documents' ? 3 : 1 });
    const eventsWire = await runToolContract(getProcedureTool, { procedure_id, section: 'events' });
    expect(expectSuccessTwin(eventsWire).events).toEqual(events);
    expect(contractText(eventsWire)).toContain(
      'result.events[1].activity_type_values[0]: ` "def/ep-activities/PLENARY_ACTIVITY" `\n\nresult.events[1].activity_type_values[1]: ` "def/ep-activities/PLENARY_VOTE" `',
    );
    expect(contractText(eventsWire)).not.toContain('result.events[1].activity_type:');
    const agenda = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id, section: 'agenda_items' }),
    );
    expect(agenda.agenda_items).toEqual(agendaItems);
  });

  it.each([
    ['events', events],
    ['agenda_items', agendaItems],
  ] as const)(
    'returns the same %s pages and snapshot whichever order the activity types arrive in',
    async (section, expected) => {
      installToolHttp((_url, _init, index) =>
        envelopeResponse([multiTypeProcedure(index % 2 === 1)]),
      );
      const forward = expectSuccessTwin(
        await runToolContract(getProcedureTool, { procedure_id, section }),
      );
      const reversed = expectSuccessTwin(
        await runToolContract(getProcedureTool, { procedure_id, section }),
      );
      expect(forward[section]).toEqual(expected);
      expect(reversed[section]).toEqual(expected);
      const snapshot = snapshotOf(forward);
      expect(snapshotOf(reversed)).toBe(snapshot);
      // One row per page, the upstream order flipping on every request.
      const rows: unknown[] = [];
      for (let offset = 0; offset < expected.length; offset++) {
        const page = expectSuccessTwin(
          await runToolContract(getProcedureTool, {
            procedure_id,
            section,
            limit: 1,
            offset,
            ...(offset > 0 && { snapshot }),
          }),
        );
        expect(snapshotOf(page)).toBe(snapshot);
        expect(page).toMatchObject({
          totalCount: expected.length,
          page: { returned: 1, has_more: offset < expected.length - 1 },
        });
        rows.push(...z.array(z.unknown()).parse(page[section]));
      }
      expect(rows).toEqual(expected);
      const past = expectSuccessTwin(
        await runToolContract(getProcedureTool, {
          procedure_id,
          section,
          offset: expected.length,
          snapshot,
        }),
      );
      expect(past[section]).toEqual([]);
      expect(past.page).toMatchObject({ returned: 0, has_more: false, snapshot });
    },
  );
});

describe('euparl_get_procedure participation roles', () => {
  const procedure_id = '2025-0210';
  const shadow = 'def/ep-roles/RAPPORTEUR_SHADOW';
  const opinion = 'def/ep-roles/RAPPORTEUR_SHADOW_OPINION';
  /**
   * 2025-0210 trimmed: participation NMSR-58766-2025-01-16 publishes two roles, shadow opinion
   * first, as on /procedures/2025-0210 on 2026-12-13, beside a single-role participation.
   * `reverse` flips that role array.
   */
  const multiRoleProcedure = (reverse = false) => ({
    id: 'eli/dl/proc/2025-0210',
    process_id: '2025-0210',
    label: '2025/0210(BUD)',
    process_type: 'def/ep-procedure-types/BUD',
    consists_of: [
      {
        id: 'eli/dl/event/2025-0210-DEC-ADCP-CULT-2025-09-24',
        activity_id: '2025-0210-DEC-ADCP-CULT-2025-09-24',
        activity_date: '2025-09-24',
        had_activity_type: 'def/ep-activities/COMMITTEE_ADOPTING_OPINION',
        decided_on_a_realization_of: ['eli/dl/doc/CULT-AD-775684'],
      },
    ],
    had_participation: [
      {
        id: 'eli/dl/participation/2025-0210-NMSR-88552-2025-02-06',
        activity_date: '2025-02-06',
        had_participant_person: ['person/88552'],
        participation_role: shadow,
        politicalGroup: 'org/PFE',
        precedenceOrder: 603,
      },
      {
        id: 'eli/dl/participation/2025-0210-NMSR-58766-2025-01-16',
        activity_date: '2025-01-16',
        had_participant_person: ['person/58766'],
        participation_role: reverse ? [shadow, opinion] : [opinion, shadow],
        politicalGroup: 'org/VERTS-ALE',
        precedenceOrder: [1306, 606],
      },
    ],
    was_scheduled_in: [
      {
        id: 'eli/dl/event/MTG-PL-2025-11-25-OJ-ITM-D-65',
        activity_date: '2025-11-25',
        had_activity_type: 'def/ep-activities/PLENARY_DEBATE',
        notation_agendaPoint: 'D-65',
      },
    ],
  });
  const participants = [
    {
      id: 'eli/dl/participation/2025-0210-NMSR-58766-2025-01-16',
      person_ids: ['58766'],
      organization_ids: [],
      role_values: [shadow, opinion],
      date: '2025-01-16',
      political_group_id: 'org/VERTS-ALE',
    },
    {
      id: 'eli/dl/participation/2025-0210-NMSR-88552-2025-02-06',
      person_ids: ['88552'],
      organization_ids: [],
      role: shadow,
      date: '2025-02-06',
      political_group_id: 'org/PFE',
    },
  ];

  it('answers every section of a procedure whose participation publishes two roles', async () => {
    installToolHttp(() => envelopeResponse([multiRoleProcedure()]));
    expect(
      expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id })),
    ).toMatchObject({
      found: true,
      reference: '2025/0210(BUD)',
      available_sections: [
        { name: 'events', count: 1 },
        { name: 'participants', count: 2 },
        { name: 'documents', count: 1 },
        { name: 'agenda_items', count: 1 },
      ],
    });
    for (const section of ['events', 'documents', 'agenda_items'] as const)
      expect(
        expectSuccessTwin(await runToolContract(getProcedureTool, { procedure_id, section })),
      ).toMatchObject({ found: true, totalCount: 1 });
    const wire = await runToolContract(getProcedureTool, { procedure_id, section: 'participants' });
    expect(expectSuccessTwin(wire).participants).toEqual(participants);
    const text = contractText(wire);
    expect(text).toContain(
      'result.participants[0].role_values[0]: ` "def/ep-roles/RAPPORTEUR_SHADOW" `\n\nresult.participants[0].role_values[1]: ` "def/ep-roles/RAPPORTEUR_SHADOW_OPINION" `',
    );
    expect(text).not.toContain('result.participants[0].role:');
    expect(text).toContain('result.participants[1].role: ` "def/ep-roles/RAPPORTEUR_SHADOW" `');
    expect(text).not.toContain('result.participants[1].role_values');
  });

  it('returns the same participants pages and snapshot whichever order the roles arrive in', async () => {
    installToolHttp((_url, _init, index) =>
      envelopeResponse([multiRoleProcedure(index % 2 === 1)]),
    );
    const forward = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id, section: 'participants' }),
    );
    const reversed = expectSuccessTwin(
      await runToolContract(getProcedureTool, { procedure_id, section: 'participants' }),
    );
    expect(forward.participants).toEqual(participants);
    expect(reversed.participants).toEqual(participants);
    const snapshot = snapshotOf(forward);
    expect(snapshotOf(reversed)).toBe(snapshot);
    // One row per page, the upstream role order flipping on every request.
    const rows: unknown[] = [];
    for (let offset = 0; offset < participants.length; offset++) {
      const page = expectSuccessTwin(
        await runToolContract(getProcedureTool, {
          procedure_id,
          section: 'participants',
          limit: 1,
          offset,
          ...(offset > 0 && { snapshot }),
        }),
      );
      expect(snapshotOf(page)).toBe(snapshot);
      rows.push(...z.array(z.unknown()).parse(page.participants));
    }
    expect(rows).toEqual(participants);
    const past = expectSuccessTwin(
      await runToolContract(getProcedureTool, {
        procedure_id,
        section: 'participants',
        offset: participants.length,
        snapshot,
      }),
    );
    expect(past.participants).toEqual([]);
    expect(past.page).toMatchObject({ returned: 0, has_more: false, snapshot });
  });

  it('keeps an empty role array, a shape Parliament does not publish, a record-shape failure', async () => {
    const procedure = multiRoleProcedure();
    installToolHttp(() =>
      envelopeResponse([
        {
          ...procedure,
          had_participation: [{ ...procedure.had_participation[0], participation_role: [] }],
        },
      ]),
    );
    const result = await runToolContract(getProcedureTool, { procedure_id });
    expect(result.structuredContent).toMatchObject({
      error: {
        code: JsonRpcErrorCode.SerializationError,
        message: 'Parliament returned an unexpected JSON-LD record shape.',
      },
    });
    expect(contractText(result)).toContain(
      'Parliament returned an unexpected JSON-LD record shape.',
    );
  });
});
