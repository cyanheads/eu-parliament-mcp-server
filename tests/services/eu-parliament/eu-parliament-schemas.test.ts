/** @fileoverview Sparse and nested published shapes at the JSON-LD parsing edge. */
import { describe, expect, it } from 'vitest';
import {
  adoptedTextRowSchema,
  agendaRecordSchema,
  bodySchema,
  decisionSchema,
  declarationFamilySchema,
  declarationRowSchema,
  documentSchema,
  mepSchema,
  procedureAgendaSchema,
  procedureSchema,
  questionSchema,
  sittingSchema,
  speechSchema,
  voteItemSchema,
} from '../../../src/services/eu-parliament/eu-parliament-schemas.js';
import {
  awareDeclarationFamilyRecord,
  awareDeclarationRecord,
  decisionRecord,
  declarationRow,
  documentRecord,
  mepRecord,
  multiValuedFilesRecord,
  multiValuedTitleRecord,
  nullGroupOn20200129,
  questionRecord,
  rosterRecords,
  supersededDeclarationRows,
} from '../../helpers/eu-parliament-fixtures.js';

describe('Parliament noun schemas', () => {
  it('retains published full body names and sparse temporal intervals', () => {
    const body = {
      id: 'org/5144',
      label: 'DLAT',
      prefLabel: { en: 'Delegation example' },
      temporal: { startDate: '2019-07-02' },
    };
    expect(bodySchema.parse(body)).toEqual(body);
    expect(bodySchema.parse({ id: 'org/2' })).toEqual({ id: 'org/2' });
  });
  it('retains singleton and array document adoption relations and register notation', () => {
    const raw = {
      id: 'eli/dl/doc/TA-9-2024-0138',
      adopts: { id: 'eli/dl/doc/A-9-2023-0188' },
      based_on: ['RULES-9-2023-05-08-ITM-A58'],
      notation_publicRegister: 'P9_TA(2024)0138',
    };
    expect(documentSchema.parse(raw)).toEqual(raw);
  });
  it('reads adopted-text list rows for title, date and family relation, never their expressions', () => {
    const row = {
      id: 'eli/dl/doc/TA-9-2019-10-23-ANN01',
      type: 'Work',
      identifier: 'TA-9-2019-10-23-ANN01',
      work_type: 'def/ep-document-types/AMENDMENT_BUDGET_EU_DRAFT',
      document_date: '2019-10-23',
      is_annex_of: ['eli/dl/doc/TA-9-2019-10-23'],
      // Live list rows embed bare expression IDs, a shape document detail rejects.
      is_realized_by: [
        'eli/dl/doc/TA-9-2019-10-23-ANN01/es',
        'eli/dl/doc/TA-9-2019-10-23-ANN01/it',
      ],
    };
    expect(documentSchema.safeParse(row).success).toBe(false);
    expect(adoptedTextRowSchema.parse(row)).toEqual({
      id: 'eli/dl/doc/TA-9-2019-10-23-ANN01',
      identifier: 'TA-9-2019-10-23-ANN01',
      work_type: 'def/ep-document-types/AMENDMENT_BUDGET_EU_DRAFT',
      document_date: '2019-10-23',
    });
    const titled = {
      id: 'eli/dl/doc/TA-9-2024-0138',
      identifier: 'TA-9-2024-0138',
      label: 'T9-0138/2024',
      title_dcterms: { en: 'Artificial Intelligence Act' },
      document_date: '2024-03-13',
      inverse_created_a_realization_of: [
        'eli/dl/event/MTG-PL-2024-03-13-PVCRE-ITM-8-2',
        'eli/dl/proc/2021-0106',
      ],
      is_realized_by: [
        {
          id: 'eli/dl/doc/TA-9-2024-0138/en',
          is_embodied_by: [{ id: 'm', issued: ['2024-03-13', '2024-03-14'] }],
        },
      ],
    };
    expect(documentSchema.safeParse(titled).success).toBe(true);
    const { is_realized_by: _expressions, ...kept } = titled;
    expect(adoptedTextRowSchema.parse(titled)).toEqual(kept);
  });
  it('accepts several published values for a file date or size and for a same-language document title, verbatim', () => {
    expect(
      documentSchema.parse(multiValuedFilesRecord).is_realized_by?.[0]?.is_embodied_by,
    ).toEqual(
      multiValuedFilesRecord.is_realized_by[0]?.is_embodied_by.map(
        ({ id, is_exemplified_by, media_type, issued, byteSize }) => ({
          id,
          is_exemplified_by,
          ...(media_type && { media_type }),
          issued,
          byteSize,
        }),
      ),
    );
    const titles = documentSchema.parse(multiValuedTitleRecord);
    expect(titles.title_dcterms).toEqual(multiValuedTitleRecord.title_dcterms);
    expect(titles.is_realized_by?.[0]?.title).toEqual(
      multiValuedTitleRecord.is_realized_by[0]?.title,
    );
    const alternative = ['Question E-900001/2023', 'Question E-900001/2023 rev.'];
    const question = questionSchema.parse({
      id: 'eli/dl/doc/E-9-2023-900001',
      is_realized_by: [{ id: 'e', title_alternative: { en: alternative } }],
      inverse_answers_to: [
        {
          id: 'eli/dl/doc/E-9-2023-900001-ASW',
          is_realized_by: [
            { id: 'a', is_embodied_by: [{ id: 'm', issued: ['2023-12-01', '2023-11-01'] }] },
          ],
        },
      ],
    });
    expect(question.is_realized_by?.[0]?.title_alternative).toEqual({ en: alternative });
    expect(question.inverse_answers_to?.[0]).toMatchObject({
      is_realized_by: [{ is_embodied_by: [{ issued: ['2023-12-01', '2023-11-01'] }] }],
    });
    const hu = ['Kiépítése ', 'Kiépítése'];
    expect(
      adoptedTextRowSchema.parse({ id: 'eli/dl/doc/TA-9-2023-0261', title_dcterms: { hu } }),
    ).toEqual({ id: 'eli/dl/doc/TA-9-2023-0261', title_dcterms: { hu } });
  });
  it.each([
    [
      'an empty issue-date array',
      { is_realized_by: [{ id: 'e', is_embodied_by: [{ id: 'm', issued: [] }] }] },
    ],
    [
      'a non-string size',
      { is_realized_by: [{ id: 'e', is_embodied_by: [{ id: 'm', byteSize: [1, 2] }] }] },
    ],
    ['an empty title array', { title_dcterms: { en: [] } }],
    ['a nested title array', { is_realized_by: [{ id: 'e', title: { en: [['a', 'b']] } }] }],
  ])('rejects %s on a document record', (_, extra) => {
    expect(documentSchema.safeParse({ id: 'eli/dl/doc/X', ...extra }).success).toBe(false);
  });
  describe('MEP declaration records', () => {
    it('reads a declaration list row for what was declared and its relations, never its expressions', () => {
      expect(documentSchema.safeParse(declarationRow).success).toBe(false);
      expect(declarationRowSchema.parse(declarationRow)).toEqual({
        id: declarationRow.id,
        identifier: declarationRow.identifier,
        label: declarationRow.label,
        work_type: declarationRow.work_type,
        title_dcterms: declarationRow.title_dcterms,
        document_date: '2023-11-17',
        refers_to: ['eli/dl/proc/2021-0106'],
        awarenessOfConflict: false,
        workHadParticipation: [
          {
            had_participant_person: ['person/124884'],
            inCapacityOf: {
              capacityRole: 'def/ep-roles/RAPPORTEUR_SHADOW_REPORT',
              capacityOrganization: 'org/IMCO',
              capacityActivity: 'eli/dl/proc/2021-0106',
              capacityActivityLabel: '2021/0106(COD)  Artificial Intelligence Act',
              politicalGroup: 'org/ECR',
            },
          },
        ],
      });
      const [replaced, replacing] = supersededDeclarationRows.map((row) =>
        declarationRowSchema.parse(row),
      );
      expect(replaced?.inverse_previousVersion).toEqual([
        'eli/dl/doc/DCI-124867-2026-03-12-540997',
      ]);
      expect(replacing?.previousVersion).toEqual(['eli/dl/doc/DCI-124867-2026-02-27-538194']);
    });
    it('keeps the declaration on the generic record and the participation on the declaration record', () => {
      const generic = documentSchema.parse(awareDeclarationRecord);
      expect(generic).toMatchObject({
        awarenessOfConflict: true,
        conflictDescription: awareDeclarationRecord.conflictDescription,
      });
      expect(generic).not.toHaveProperty('workHadParticipation');
      expect(declarationFamilySchema.parse(awareDeclarationFamilyRecord)).toEqual({
        id: awareDeclarationRecord.id,
        workHadParticipation: [
          {
            had_participant_person: ['person/124760'],
            inCapacityOf: {
              capacityRole: 'def/ep-roles/RAPPORTEUR',
              capacityOrganization: 'org/LIBE',
              capacityActivity: 'eli/dl/proc/2021-0387',
              capacityActivityLabel:
                awareDeclarationFamilyRecord.workHadParticipation[0]?.inCapacityOf
                  .capacityActivityLabel,
              politicalGroup: 'org/ECR',
            },
          },
        ],
      });
      // The generic record's bare participation ID is not a declaration participation.
      expect(declarationFamilySchema.safeParse(awareDeclarationRecord).success).toBe(false);
    });
  });
  it('keeps one value per language on records outside documents', () => {
    expect(
      procedureSchema.safeParse({ id: 'eli/dl/proc/2021-0106', process_title: { en: ['a', 'b'] } })
        .success,
    ).toBe(false);
    expect(
      decisionSchema.safeParse({ id: decisionRecord.id, activity_label: { en: ['a', 'b'] } })
        .success,
    ).toBe(false);
  });
  it('preserves sparse historical roster identities without inventing context', () => {
    expect(mepSchema.parse(rosterRecords[1])).toEqual({
      id: 'person/900000002',
      identifier: '900000002',
      label: 'Élodie DEMO',
      givenName: 'Élodie',
      familyName: 'Demo',
    });
  });
  it.each(['api:political-group', 'api:country-of-representation'] as const)(
    'reads a roster %s published as null as absent',
    (key) => {
      const parsed = mepSchema.parse({ ...nullGroupOn20200129, [key]: null });
      expect(parsed[key]).toBeUndefined();
      expect(parsed).toMatchObject({ identifier: '185974', label: 'Jordi SOLÉ' });
    },
  );

  it('preserves camelCase membership intervals', () => {
    expect(mepSchema.parse(mepRecord).hasMembership).toEqual([
      {
        id: 'membership/900000001-m-1',
        organization: 'org/ep-10',
        role: 'def/ep-roles/MEMBER_PARLIAMENT',
        memberDuring: { startDate: '2024-07-16' },
        represents: ['http://publications.europa.eu/resource/authority/country/FRA'],
      },
    ]);
  });

  const france = 'http://publications.europa.eu/resource/authority/country/FRA';
  it.each([
    ['the one-element array Parliament publishes', [france]],
    ['a compacted string', france],
    ['an embedded { id }', { id: france }],
  ])('retains a membership represents published as %s', (_shape, represents) => {
    const [membership] =
      mepSchema.parse({
        ...mepRecord,
        hasMembership: [{ ...mepRecord.hasMembership[0], represents }],
      }).hasMembership ?? [];
    expect(membership?.represents).toEqual(represents);
  });

  it('retains every nested expression and manifestation', () => {
    const parsed = documentSchema.parse(documentRecord);
    expect(
      parsed.is_realized_by?.map((expression) =>
        expression.is_embodied_by?.map((file) => file.is_exemplified_by),
      ),
    ).toEqual([
      ['distribution/example/opinion_fr.pdf', 'distribution/example/opinion_fr.html'],
      ['distribution/example/opinion_en.pdf'],
    ]);
  });

  it('retains embedded answer works with their selected-language files', () => {
    const parsed = questionSchema.parse(questionRecord);
    expect(parsed.inverse_answers_to).toHaveLength(1);
    expect(parsed.inverse_answers_to?.[0]).toMatchObject({
      identifier: 'E-10-2025-900001-ASW',
      document_date: '2025-02-15',
      is_realized_by: [
        {
          is_embodied_by: [
            { is_exemplified_by: 'distribution/example/opinion_fr.pdf' },
            { is_exemplified_by: 'distribution/example/opinion_fr.html' },
          ],
        },
        { is_embodied_by: [{ is_exemplified_by: 'distribution/example/opinion_en.pdf' }] },
      ],
    });
  });

  it('preserves zero tallies and all six positions while leaving absent tallies absent', () => {
    const parsed = decisionSchema.parse(decisionRecord);
    expect(parsed.number_of_votes_abstention).toBe(0);
    expect(parsed).not.toHaveProperty('number_of_attendees');
    expect(parsed.had_voter_favor).toEqual(['person/900000001', 'person/900000002']);
    expect(parsed.had_voter_against).toEqual(['person/900000003']);
    expect(parsed.had_voter_abstention).toEqual([]);
    expect(parsed.had_voter_intended_favor).toEqual(['person/900000004']);
    expect(parsed.had_voter_intended_against).toEqual(['person/900000005']);
    expect(parsed.had_voter_intended_abstention).toEqual(['person/900000006']);
    expect(decisionSchema.parse({ id: decisionRecord.id })).not.toHaveProperty('had_voter_favor');
  });

  it.each([
    ['sitting', sittingSchema],
    ['speech', speechSchema],
    ['decision', decisionSchema],
  ] as const)(
    'reads a %s date published only as a typed literal as its written calendar day',
    (_, schema) => {
      for (const [value, date] of [
        ['2019-01-14T00:00:00+01:00', '2019-01-14'],
        ['2019-07-02T00:00:00+02:00', '2019-07-02'],
      ])
        expect(
          schema.parse({
            id: 'eli/dl/event/EXAMPLE',
            'eli-dl:activity_date': { '@value': value, type: 'xsd:dateTime' },
          }),
        ).toEqual({ id: 'eli/dl/event/EXAMPLE', activity_date: date });
    },
  );

  it('reads typed-literal dates on nested procedure events and on singleton or array participations', () => {
    const typed = (value: string) => ({ '@value': value, type: 'xsd:dateTime' });
    const procedure = procedureSchema.parse({
      id: 'eli/dl/proc/2018-0089',
      consists_of: [
        { id: 'eli/dl/event/EV-1', 'eli-dl:activity_date': typed('2018-05-02T00:00:00+02:00') },
        { id: 'eli/dl/event/EV-2', activity_date: '2020-11-24' },
      ],
      had_participation: [
        {
          id: 'eli/dl/participation/P-1',
          'eli-dl:activity_date': typed('2018-12-12T00:00:00+01:00'),
        },
      ],
    });
    expect(procedure.consists_of).toEqual([
      { id: 'eli/dl/event/EV-1', activity_date: '2018-05-02' },
      { id: 'eli/dl/event/EV-2', activity_date: '2020-11-24' },
    ]);
    expect(procedure.had_participation).toEqual([
      { id: 'eli/dl/participation/P-1', activity_date: '2018-12-12' },
    ]);
    expect(
      speechSchema.parse({
        id: 'eli/dl/event/S-1',
        had_participation: {
          id: 'p/1',
          'eli-dl:activity_date': typed('2021-07-05T00:00:00+02:00'),
        },
      }).had_participation,
    ).toEqual({ id: 'p/1', activity_date: '2021-07-05' });
  });

  it('rejects a typed-literal date that does not open with a calendar day', () => {
    expect(
      sittingSchema.safeParse({
        id: 'eli/dl/event/MTG-PL-2019-01-14',
        'eli-dl:activity_date': { '@value': 'Monday, 14 January 2019', type: 'xsd:dateTime' },
      }).success,
    ).toBe(false);
  });

  it('parses an agenda time slot whose activity_end_date is an array, reading no end time', () => {
    /** Live shape of MTG-PL-2026-11-24-TF-0900 (2026-11-25), trimmed. */
    const slot = {
      id: 'eli/dl/event/MTG-PL-2026-11-24-TF-0900',
      activity_id: 'MTG-PL-2026-11-24-TF-0900',
      activity_start_date: '2026-11-24T09:00:00+01:00',
      activity_end_date: ['2026-11-24T10:30:00+01:00', '2026-11-24T11:50:00+01:00'],
      agendaLabel: { en: 'Debate' },
      consists_of: ['eli/dl/event/MTG-PL-2026-11-24-OJ-ITM-D-76'],
      had_activity_type: 'def/ep-activities/MEETING_PART',
      inverse_was_scheduled_in: ['eli/dl/event/MTG-PL-2026-11-24'],
    };
    // The shared activity fields read activity_end_date as one string.
    expect(sittingSchema.safeParse(slot).success).toBe(false);
    expect(agendaRecordSchema.parse(slot)).toEqual({
      id: slot.id,
      activity_id: slot.activity_id,
      activity_start_date: slot.activity_start_date,
      consists_of: slot.consists_of,
      had_activity_type: slot.had_activity_type,
      inverse_was_scheduled_in: slot.inverse_was_scheduled_in,
    });
  });

  it('accepts singleton speech participation and sparse source references', () => {
    expect(
      speechSchema.parse({
        id: 'eli/dl/event/MTG-PL-2025-01-15-OTH-900001',
        had_participation: {
          id: 'eli/dl/participation/example',
          had_participant_person: ['person/900000001'],
        },
        recorded_in_a_realization_of: ['eli/dl/doc/CRE-10-2025-01-15-OTH-900001'],
      }),
    ).toMatchObject({ had_participation: { had_participant_person: ['person/900000001'] } });
  });

  it('keeps the original languages and text fragments of speech recording documents', () => {
    const recording = {
      id: 'eli/dl/doc/CRE-10-2026-04-28-OTH-2017073719859',
      type: 'WorkSubdivision',
      identifier: 'CRE-10-2026-04-28-OTH-2017073719859',
      originalLanguage: [
        'http://publications.europa.eu/resource/authority/language/DEU',
        'http://publications.europa.eu/resource/authority/language/ENG',
      ],
      'api:xmlFragment': { en: '<oralStatements><speech/></oralStatements>' },
    };
    expect(
      speechSchema.parse({ id: 'eli/dl/event/S-1', recorded_in_a_realization_of: [recording] })
        .recorded_in_a_realization_of,
    ).toEqual([
      {
        id: recording.id,
        originalLanguage: recording.originalLanguage,
        'api:xmlFragment': recording['api:xmlFragment'],
      },
    ]);
    expect(
      speechSchema.parse({
        id: 'eli/dl/event/S-2',
        recorded_in_a_realization_of: {
          id: recording.id,
          originalLanguage: 'http://publications.europa.eu/resource/authority/language/ITA',
        },
      }).recorded_in_a_realization_of,
    ).toEqual({
      id: recording.id,
      originalLanguage: 'http://publications.europa.eu/resource/authority/language/ITA',
    });
    expect(
      speechSchema.safeParse({
        id: 'eli/dl/event/S-3',
        recorded_in_a_realization_of: [{ id: recording.id, 'api:xmlFragment': { en: 1 } }],
      }).success,
    ).toBe(false);
  });

  it('keeps the parent events of a speech and the parent item of each recording document', () => {
    /** MTG-PL-2026-04-28-OTH-2017073824349 as published on 2026-12-13, trimmed: a joint-debate speech. */
    const recording = {
      id: 'eli/dl/doc/CRE-10-2026-04-28-OTH-2017073824349',
      type: 'WorkSubdivision',
      is_part_of: 'eli/dl/doc/CRE-10-2026-04-28-ITM-012',
      numbering: 187,
    };
    const parents = [
      'eli/dl/event/MTG-PL-2026-04-28-PVCRE-ITM-11',
      'eli/dl/event/MTG-PL-2026-04-28-PVCRE-ITM-12',
    ];
    const parsed = speechSchema.parse({
      id: 'eli/dl/event/MTG-PL-2026-04-28-OTH-2017073824349',
      recorded_in_a_realization_of: [recording, 'eli/dl/doc/CRE-10-2026-04-28-OTH-BARE'],
      inverse_consists_of: parents,
    });
    expect(parsed.inverse_consists_of).toEqual(parents);
    expect(parsed.recorded_in_a_realization_of).toEqual([
      { id: recording.id, is_part_of: recording.is_part_of },
      'eli/dl/doc/CRE-10-2026-04-28-OTH-BARE',
    ]);
    expect(
      speechSchema.parse({
        id: 'eli/dl/event/MTG-PL-2025-02-13-PVCRE-CHA-5',
        recorded_in_a_realization_of: { id: recording.id, is_part_of: [{ id: 'eli/dl/doc/A' }] },
        inverse_consists_of: { id: 'eli/dl/event/MTG-PL-2025-02-13' },
      }),
    ).toMatchObject({
      recorded_in_a_realization_of: { is_part_of: [{ id: 'eli/dl/doc/A' }] },
      inverse_consists_of: { id: 'eli/dl/event/MTG-PL-2025-02-13' },
    });
  });

  it('keeps question roles published as a string or an array, original languages and alternative titles', () => {
    const parsed = questionSchema.parse({
      id: 'eli/dl/doc/E-8-2017-000005',
      workHadParticipation: [
        {
          id: 'eli/dl/participation/E-8-2017-000005_127330',
          had_participant_person: ['person/127330'],
          participation_role: [
            'http://publications.europa.eu/resource/authority/role/AUT',
            'def/ep-roles/AUTHOR',
          ],
        },
        {
          id: 'eli/dl/participation/E-8-2017-000005_COM',
          had_participant_organization: [
            'http://publications.europa.eu/resource/authority/corporate-body/COM',
            'org/EU_COMMISSION',
          ],
          participation_role: 'def/ep-roles/ADDRESSEE',
        },
      ],
      originalLanguage: ['http://publications.europa.eu/resource/authority/language/SPA'],
      is_realized_by: [
        {
          id: 'eli/dl/doc/E-8-2017-000005/en',
          title_alternative: {
            en: 'Question for written answer E-000005/2017<br/>to the Commission',
          },
        },
      ],
    });
    expect(parsed.workHadParticipation).toEqual([
      {
        participation_role: [
          'http://publications.europa.eu/resource/authority/role/AUT',
          'def/ep-roles/AUTHOR',
        ],
      },
      {
        had_participant_organization: [
          'http://publications.europa.eu/resource/authority/corporate-body/COM',
          'org/EU_COMMISSION',
        ],
        participation_role: 'def/ep-roles/ADDRESSEE',
      },
    ]);
    expect(parsed.originalLanguage).toEqual([
      'http://publications.europa.eu/resource/authority/language/SPA',
    ]);
    expect(parsed.is_realized_by?.[0]?.title_alternative).toEqual({
      en: 'Question for written answer E-000005/2017<br/>to the Commission',
    });
    expect(questionSchema.parse({ id: 'eli/dl/doc/K-8-2017-000001' })).toEqual({
      id: 'eli/dl/doc/K-8-2017-000001',
    });
  });
});

describe('published activity types', () => {
  /**
   * `had_activity_type` of MTG-PL-2023-06-01-PVCRE-ITM-6-4 as /procedures/2022-0051 embeds it; the
   * sitting's minutes route lists the same two types in the other order.
   */
  const several = ['def/ep-activities/PLENARY_VOTE', 'def/ep-activities/PLENARY_ACTIVITY'];
  const id = 'eli/dl/event/MTG-PL-2023-06-01-PVCRE-ITM-6-4';
  /** Every schema that reads `had_activity_type`, returning the value it parsed. */
  const readers: [string, (type: unknown) => unknown][] = [
    [
      'procedure event',
      (type) =>
        procedureSchema.parse({
          id: 'eli/dl/proc/2022-0051',
          consists_of: [{ id, had_activity_type: type }],
        }).consists_of?.[0]?.had_activity_type,
    ],
    [
      'procedure agenda record',
      (type) =>
        procedureAgendaSchema.parse([{ id, had_activity_type: type }])?.[0]?.had_activity_type,
    ],
    ['speech', (type) => speechSchema.parse({ id, had_activity_type: type }).had_activity_type],
    ['sitting', (type) => sittingSchema.parse({ id, had_activity_type: type }).had_activity_type],
    ['decision', (type) => decisionSchema.parse({ id, had_activity_type: type }).had_activity_type],
    [
      'vote item',
      (type) => voteItemSchema.parse({ id, had_activity_type: type }).had_activity_type,
    ],
    [
      'agenda record',
      (type) => agendaRecordSchema.parse({ id, had_activity_type: type }).had_activity_type,
    ],
  ];

  it.each(readers)('reads one activity type on a %s as published', (_name, read) => {
    expect(read('def/ep-activities/PLENARY_VOTE')).toBe('def/ep-activities/PLENARY_VOTE');
    expect(read(undefined)).toBeUndefined();
  });

  it.each(readers)(
    'reads several activity types on a %s verbatim, in published order',
    (_name, read) => {
      expect(read(several)).toEqual(several);
      expect(read(several.toReversed())).toEqual(several.toReversed());
    },
  );

  it.each(readers)('rejects an empty activity-type array on a %s', (_name, read) => {
    expect(() => read([])).toThrow();
  });
});

describe('published participation roles', () => {
  /**
   * `participation_role` of participation 2025-0210-NMSR-58766-2025-01-16 as /procedures/2025-0210
   * embeds it on 2026-12-13: two shadow nominations under one participation ID.
   */
  const several = ['def/ep-roles/RAPPORTEUR_SHADOW_OPINION', 'def/ep-roles/RAPPORTEUR_SHADOW'];
  const participation = (role: unknown) => ({
    id: 'eli/dl/participation/P-1',
    participation_role: role,
  });
  /** Every schema that reads `participation_role` through the shared participation noun. */
  const readers: [string, (role: unknown) => unknown][] = [
    [
      'procedure participation',
      (role) =>
        [
          procedureSchema.parse({
            id: 'eli/dl/proc/2025-0210',
            had_participation: [participation(role)],
          }).had_participation,
        ].flat()[0]?.participation_role,
    ],
    [
      'singleton speech participation',
      (role) =>
        [
          speechSchema.parse({ id: 'eli/dl/event/S-1', had_participation: participation(role) })
            .had_participation,
        ].flat()[0]?.participation_role,
    ],
  ];

  it.each(readers)('reads one role on a %s as published', (_name, read) => {
    expect(read('def/ep-roles/SPEAKER')).toBe('def/ep-roles/SPEAKER');
    expect(read(undefined)).toBeUndefined();
  });

  it.each(readers)('reads several roles on a %s verbatim, in published order', (_name, read) => {
    expect(read(several)).toEqual(several);
    expect(read(several.toReversed())).toEqual(several.toReversed());
  });

  it.each(readers)('rejects an empty or non-string role array on a %s', (_name, read) => {
    expect(() => read([])).toThrow();
    expect(() => read([several[0], 5])).toThrow();
  });
});
