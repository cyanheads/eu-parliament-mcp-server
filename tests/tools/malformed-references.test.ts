/** @fileoverview Published identifier failures through the real tool and upstream parser. */
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { getPlenaryVotesTool } from '../../src/mcp-server/tools/definitions/get-plenary-votes.tool.js';
import { getProcedureTool } from '../../src/mcp-server/tools/definitions/get-procedure.tool.js';
import { listQuestionsTool } from '../../src/mcp-server/tools/definitions/list-questions.tool.js';
import { searchSpeechesTool } from '../../src/mcp-server/tools/definitions/search-speeches.tool.js';
import {
  contractText,
  expectSuccessTwin,
  installToolHttp,
} from '../helpers/eu-parliament-contract.js';
import { envelopeResponse } from '../helpers/eu-parliament-fixtures.js';

const proc = { id: 'eli/dl/proc/2025-9001' };
const events = { procedure_id: '2025-9001', section: 'events', limit: 1 } as const;
const decisionId = 'MTG-PL-2024-03-13-DEC-1';
const sitting = { sitting_id: '2024-03-13' };
const question_id = 'E-10-2025-000003';
const question = { id: `eli/dl/doc/${question_id}` };

it('keeps strict primary event identity validation', async () => {
  for (const [event, message] of [
    [{ activity_id: 'EV-1' }, 'unexpected JSON-LD record shape'],
    [{ id: 'eli/dl/event/' }, 'malformed activity identifier "eli/dl/event/"'],
  ] as const) {
    installToolHttp(() => envelopeResponse([{ ...proc, consists_of: [event] }]));
    const result = await runToolContract(getProcedureTool, events);
    expect(result.structuredContent).toMatchObject({
      error: {
        code: JsonRpcErrorCode.SerializationError,
        message: expect.stringContaining(message),
      },
    });
    expect(contractText(result)).toContain(message);
  }
});

it('pages past a malformed document cross-reference, with its notice on both surfaces', async () => {
  installToolHttp(() =>
    envelopeResponse([
      {
        ...proc,
        consists_of: [
          { id: 'eli/dl/event/EV-1' },
          {
            id: 'eli/dl/event/EV-2',
            based_on_a_realization_of: [
              { id: 'eli/dl/doc/DOC-1' },
              'eli/dl/doc/',
              { id: 'eli/dl/doc/' },
            ],
          },
        ],
      },
    ]),
  );
  const first = expectSuccessTwin(await runToolContract(getProcedureTool, events));
  expect(first).toMatchObject({
    events: [{ id: 'EV-1', document_ids: [] }],
    page: { next_offset: 1 },
  });
  expect(String(first.notice).match(/"eli\/dl\/doc\/" on EV-2/g)).toHaveLength(1);
  const snapshot = z.object({ snapshot: z.string() }).parse(first.page).snapshot;
  expect(
    expectSuccessTwin(await runToolContract(getProcedureTool, { ...events, offset: 1, snapshot })),
  ).toMatchObject({
    events: [{ id: 'EV-2', document_ids: ['DOC-1'] }],
    page: { has_more: false, snapshot },
  });
  expect(
    expectSuccessTwin(await runToolContract(getProcedureTool, { ...events, offset: 2, snapshot })),
  ).toMatchObject({
    events: [],
    page: { has_more: false, returned: 0, snapshot },
  });
});

it('omits an unresolvable answer row from each published shape and keeps valid answer order', async () => {
  installToolHttp(() =>
    envelopeResponse([
      {
        ...question,
        inverse_answers_to: [
          'eli/dl/doc/ANSWER-1',
          'eli/dl/doc/',
          { id: 'eli/dl/doc/', document_date: '2026-02-01' },
          { id: 'eli/dl/doc/ANSWER-2', document_date: '2026-02-02' },
        ],
      },
    ]),
  );
  const result = expectSuccessTwin(
    await runToolContract(listQuestionsTool, { mode: 'get', question_id }),
  );
  expect(result).toMatchObject({
    question: {
      answers: [
        { document_id: 'ANSWER-1', links: [] },
        { document_id: 'ANSWER-2', date: '2026-02-02', links: [] },
      ],
    },
  });
  expect(String(result.notice).match(/"eli\/dl\/doc\/" on E-10-2025-000003/g)).toHaveLength(1);
});

it('omits malformed speech parent references, naming each value and the speech on both surfaces', async () => {
  installToolHttp(() =>
    envelopeResponse([
      {
        id: 'eli/dl/event/SPEECH-1',
        inverse_consists_of: ['eli/dl/event/'],
        recorded_in_a_realization_of: [
          { id: 'eli/dl/doc/REC-1', is_part_of: 'eli/dl/doc/bad id' },
          { id: 'eli/dl/doc/REC-2', is_part_of: 'eli/dl/doc/ITEM-1' },
          { id: 'eli/dl/doc/REC-3', is_part_of: 'eli/dl/doc/ITEM-1' },
          'eli/dl/doc/REC-4',
        ],
      },
    ]),
  );
  const wire = await runToolContract(searchSpeechesTool, { mode: 'get', speech_id: 'SPEECH-1' });
  const result = expectSuccessTwin(wire);
  expect(result).toMatchObject({
    speech: {
      document_ids: ['REC-1', 'REC-2', 'REC-3', 'REC-4'],
      parent_event_ids: [],
      parent_document_ids: ['ITEM-1'],
    },
  });
  const notice =
    'Parliament published a malformed activity reference "eli/dl/event/" on SPEECH-1; the reference was omitted. Parliament published a malformed document reference "eli/dl/doc/bad id" on SPEECH-1; the reference was omitted.';
  expect(result.notice).toBe(notice);
  expect(contractText(wire)).toContain(`notice: \` ${JSON.stringify(notice)} \``);
});

it('filters malformed voters consistently across lists, counts, positions and the roster breakdown', async () => {
  const raw = {
    id: `eli/dl/event/${decisionId}`,
    number_of_votes_favor: 4,
    had_voter_favor: ['person/123', 'person/bad', 'person/', 'person/456'],
    had_voter_against: [],
    had_voter_abstention: ['person/123'],
    had_voter_intended_favor: ['person/bad', 'person/123'],
    had_voter_intended_abstention: ['person/bad'],
  };
  installToolHttp((url) =>
    url.pathname.endsWith('/decisions')
      ? envelopeResponse([raw])
      : envelopeResponse([
          {
            id: 'person/123',
            label: 'First member',
            'api:country-of-representation': 'FR',
            'api:political-group': 'PPE',
          },
          {
            id: 'person/456',
            label: 'Second member',
            'api:country-of-representation': 'FR',
            'api:political-group': 'PPE',
          },
        ]),
  );
  const detail = expectSuccessTwin(
    await runToolContract(getPlenaryVotesTool, {
      ...sitting,
      mode: 'decision',
      decision_id: decisionId,
      mep_id: '123',
      breakdown: true,
    }),
  );
  expect(detail).toMatchObject({
    decision: {
      favor: 4,
      voter_counts: [
        { position: 'favor', count: 2 },
        { position: 'against', count: 0 },
        { position: 'abstention', count: 1 },
        { position: 'intended_favor', count: 1 },
        { position: 'intended_abstention', count: 0 },
      ],
      mep_position: {
        recorded: { positions: ['favor', 'abstention'], availability: 'published' },
        intended: {
          positions: ['favor'],
          unavailable_positions: ['against'],
          availability: 'partial',
        },
      },
    },
    breakdown: {
      countries: [{ country: 'FR', favor: 2, against: 0, abstention: 1 }],
      unmatched_mep_ids: [],
    },
  });
  expect(detail.notice).toContain('(person/ with no identifier)');
  expect(String(detail.notice).match(/"person\/bad" on MTG-PL-2024-03-13-DEC-1/g)).toHaveLength(1);
  const voters = {
    ...sitting,
    mode: 'voters',
    decision_id: decisionId,
    position: 'favor',
    limit: 1,
  } as const;
  const first = expectSuccessTwin(await runToolContract(getPlenaryVotesTool, voters));
  expect(first).toMatchObject({
    voters: [{ mep_id: '123' }],
    totalCount: 2,
    page: { next_offset: 1 },
  });
  expect(first.notice).toContain(`"person/bad" on ${decisionId}`);
  const snapshot = z.object({ snapshot: z.string() }).parse(first.page).snapshot;
  expect(
    expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...voters, offset: 1, snapshot }),
    ),
  ).toMatchObject({
    voters: [{ mep_id: '456' }],
    page: { has_more: false, snapshot },
  });
  expect(
    expectSuccessTwin(
      await runToolContract(getPlenaryVotesTool, { ...voters, position: 'intended_abstention' }),
    ),
  ).toMatchObject({
    voters: [],
    totalCount: 0,
    available: true,
  });
});
