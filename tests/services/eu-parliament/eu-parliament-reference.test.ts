/** @fileoverview Input code aliases and discoverable coverage constraints. */
import { describe, expect, it } from 'vitest';
import {
  documentFamily,
  normalizeCode,
  politicalGroupNotice,
  referenceEntries,
  representedCountry,
} from '../../../src/services/eu-parliament/eu-parliament-reference.js';

/** Every EU_POLITICAL_GROUP code record with a published version, as of 2026-11-13 (PATRIOTS has none). */
const groupCodes =
  'ALDE, ARC, ARE, AUCUN, C, CD, CDI, CG, COM, CTDI, DE, DEP, DR, ECR, ED, EDD, EDN, EFD, EFDD, ELDR, ENF, ESN, FE, GUE, GUE-NGL, I-EDN, ID, IND-DEM, ITS, L, LDR, NI, PFE, PPE, PPE-DE, PSE, RDE, RENEW, S, S-D, TDI, THE-LEFT, UEN, UPE, V, VERTS-ALE';

const countries = [
  ['BE', 'Belgium'],
  ['BG', 'Bulgaria'],
  ['CZ', 'Czechia'],
  ['DK', 'Denmark'],
  ['DE', 'Germany'],
  ['EE', 'Estonia'],
  ['IE', 'Ireland'],
  ['GR', 'Greece'],
  ['ES', 'Spain'],
  ['FR', 'France'],
  ['HR', 'Croatia'],
  ['IT', 'Italy'],
  ['CY', 'Cyprus'],
  ['LV', 'Latvia'],
  ['LT', 'Lithuania'],
  ['LU', 'Luxembourg'],
  ['HU', 'Hungary'],
  ['MT', 'Malta'],
  ['NL', 'Netherlands'],
  ['AT', 'Austria'],
  ['PL', 'Poland'],
  ['PT', 'Portugal'],
  ['RO', 'Romania'],
  ['SI', 'Slovenia'],
  ['SK', 'Slovakia'],
  ['FI', 'Finland'],
  ['SE', 'Sweden'],
  ['GB', 'United Kingdom'],
] as const;

describe('Parliament reference codes', () => {
  it.each(countries)('accepts the exact country code %s with mixed case and spaces', (code) => {
    expect(normalizeCode(` ${code.slice(0, 1).toLowerCase()}${code.slice(1)} `, 'country')).toBe(
      code,
    );
  });
  it.each(countries)('resolves country %s from its English name %s', (code, name) => {
    expect(normalizeCode(` ${name.toLowerCase()} `, 'country')).toBe(code);
    expect(
      referenceEntries('mep_filters').find((entry) => entry.code === code)?.description,
    ).toContain(name);
  });
  it.each([
    ['Czech Republic', 'CZ'],
    ['Holland', 'NL'],
    ['Great Britain', 'GB'],
  ])('resolves the alternate country name %s to %s', (name, code) => {
    expect(normalizeCode(name, 'country')).toBe(code);
    expect(
      referenceEntries('mep_filters').find((entry) => entry.code === code)?.description,
    ).toContain(name);
  });
  it('treats blank country and group filters as unset and rejects partial spellings', () => {
    expect(normalizeCode(' ', 'country')).toBeUndefined();
    expect(normalizeCode('', 'political_group')).toBeUndefined();
    expect(() => normalizeCode('Germ', 'country')).toThrow('Unsupported country filter "Germ"');
    expect(() => normalizeCode('Gree', 'political_group')).toThrow(
      'Unsupported political_group filter "Gree"',
    );
  });
  it.each([
    ['S&D', 'S-D'],
    ['Verts/ALE', 'VERTS-ALE'],
    ['The Left', 'THE-LEFT'],
    [' PfE ', 'PFE'],
    ['Renew', 'RENEW'],
    [' epp ', 'PPE'],
    [' greens/efa ', 'VERTS-ALE'],
    ['Greens', 'VERTS-ALE'],
    [' greens ', 'VERTS-ALE'],
    [' Gue/Ngl ', 'THE-LEFT'],
    [' patriots ', 'PFE'],
  ])('normalizes political group alias %s', (input, expected) => {
    expect(normalizeCode(input, 'political_group')).toBe(expected);
  });
  it('normalizes language and procedure codes without accepting arbitrary values', () => {
    expect(normalizeCode(' FR ', 'language')).toBe('fr');
    expect(normalizeCode('cod', 'process_type')).toBe('COD');
    expect(() => normalizeCode('committee-name', 'process_type')).toThrow();
    expect(() => normalizeCode('__proto__', 'political_group')).toThrow();
    expect(() => normalizeCode('constructor', 'country')).toThrow();
  });
  it('treats omitted and whitespace-only optional filters as unset', () => {
    expect(normalizeCode(undefined, 'gender')).toBeUndefined();
    expect(normalizeCode('  ', 'gender')).toBeUndefined();
  });
  it.each([' gb ', 'GB', ' uk ', 'Uk'])(
    'normalizes United Kingdom input %j to the published GB code',
    (input) => {
      expect(normalizeCode(input, 'country')).toBe('GB');
    },
  );
  it('keeps United Kingdom codes out of other filter families', () => {
    expect(() => normalizeCode('GB', 'political_group')).toThrow();
    expect(() => normalizeCode('UK', 'gender')).toThrow();
    expect(() => normalizeCode('EPP', 'country')).toThrow();
  });
  it('lists GB, never UK, as the United Kingdom mep_filters code', () => {
    const countries = referenceEntries('mep_filters').filter((entry) =>
      entry.description?.startsWith('country;'),
    );
    expect(countries.map((entry) => entry.code)).toContain('GB');
    expect(countries.map((entry) => entry.code)).not.toContain('UK');
    expect(countries.find((entry) => entry.code === 'GB')?.description).toContain('UK→GB');
  });
  it('documents date-bound group matching and the mandate_date roster selector', () => {
    expect(
      referenceEntries('mep_filters').find((entry) => entry.code === 'THE-LEFT')?.description,
    ).toContain('On mandate_date rosters a code matches only members published under it');
    const roster = referenceEntries('coverage').find((entry) => entry.code === 'meps')?.description;
    expect(roster).toContain('mandate_date');
    expect(roster).toContain('exclusive with term');
    expect(roster).toContain("A term's first sitting day can return an incomplete roster");
  });
  it.each([
    ['PPE-DE', 'PPE-DE'],
    [' pse ', 'PSE'],
    ['ALDE', 'ALDE'],
    ['enf', 'ENF'],
    ['IND/DEM', 'IND-DEM'],
    [' ind/dem ', 'IND-DEM'],
    ['Aucun', 'AUCUN'],
    ['gue-ngl', 'GUE-NGL'],
  ])('accepts historical group code or label %j as %s on any roster', (value, expected) => {
    for (const roster of [{}, { term: 6 }, { mandate_date: '2016-03-09' }])
      expect(normalizeCode(value, 'political_group', roster)).toBe(expected);
  });
  it.each(['__proto__', 'constructor', 'bogus', 'GUE%2FNGL', 'S%26D', '4281', 'org/GUE-NGL'])(
    'keeps arbitrary group %s invalid',
    (value) => expect(() => normalizeCode(value, 'political_group')).toThrow(),
  );
  it.each([
    [{}, 'THE-LEFT'],
    [{ term: 0 }, 'GUE-NGL'],
    [{ term: 8 }, 'GUE-NGL'],
    [{ term: 9 }, 'THE-LEFT'],
    [{ term: 10 }, 'THE-LEFT'],
    [{ mandate_date: '2016-03-09' }, 'GUE-NGL'],
    [{ mandate_date: '2020-12-17' }, 'GUE-NGL'],
    [{ mandate_date: '2020-12-18' }, 'GUE-NGL'],
    [{ mandate_date: '2020-12-19' }, 'THE-LEFT'],
    [{ mandate_date: '2021-01-18' }, 'THE-LEFT'],
  ] as const)('sends GUE/NGL on roster %j as %s, and each code as itself', (roster, expected) => {
    expect(normalizeCode(' Gue/Ngl ', 'political_group', roster)).toBe(expected);
    expect(normalizeCode('GUE-NGL', 'political_group', roster)).toBe('GUE-NGL');
    expect(normalizeCode('The Left', 'political_group', roster)).toBe('THE-LEFT');
  });
  const twoCodes =
    'GUE/NGL names two group codes: GUE-NGL (label GUE/NGL, 1995-01-06 to 2020-12-17) and THE-LEFT (The Left, from 2020-12-18, whose published name ends in GUE/NGL).';
  const leftDays =
    'from 2020-12-19 (the dated roster runs a day later than the published versions)';
  const gueDays =
    'from 1995-01-07 through 2020-12-18 (the dated roster runs a day later than the published versions)';
  const leftSent = `${twoCodes} This call sent THE-LEFT; to select the other group, pass political_group GUE-NGL.`;
  const gueOnTerm = `${twoCodes} This call sent GUE-NGL; to select the other group, pass political_group THE-LEFT with term 9, whose roster holds both codes, or with a mandate_date ${leftDays}.`;
  const leftOnTerm = `${twoCodes} This call sent THE-LEFT; to select the other group, pass political_group GUE-NGL with term 9, whose roster holds both codes, or with a mandate_date ${gueDays}.`;
  const gueOnDay = `${twoCodes} This call sent GUE-NGL. A mandate_date or current roster matches only the code in force that day, so THE-LEFT matches no member here; to select it, pass political_group THE-LEFT with a mandate_date ${leftDays} or with term 9.`;
  const leftOnDay = `${twoCodes} This call sent THE-LEFT. A mandate_date or current roster matches only the code in force that day, so GUE-NGL matches no member here; to select it, pass political_group GUE-NGL with a mandate_date ${gueDays} or with term 9.`;
  it.each([
    [{ term: 9 }, 'THE-LEFT', leftSent],
    [{ term: 8 }, 'GUE-NGL', gueOnTerm],
    [{ term: 0 }, 'GUE-NGL', gueOnTerm],
    [{ term: 10 }, 'THE-LEFT', leftOnTerm],
    [{ mandate_date: '2020-12-17' }, 'GUE-NGL', gueOnDay],
    [{ mandate_date: '2020-12-18' }, 'GUE-NGL', gueOnDay],
    [{ mandate_date: '2021-01-18' }, 'THE-LEFT', leftOnDay],
    [{}, 'THE-LEFT', leftOnDay],
  ] as const)(
    'routes the other code of GUE/NGL on roster %j, sent as %s, to a roster that matches it',
    (roster, code, notice) => {
      expect(politicalGroupNotice(' gue/ngl ', code, roster)).toBe(notice);
    },
  );
  it.each([
    ['GUE-NGL', 'GUE-NGL'],
    ['The Left', 'THE-LEFT'],
    [undefined, undefined],
  ])('adds no two-code notice for %j', (value, code) => {
    expect(politicalGroupNotice(value, code)).toBeUndefined();
  });
  it('rejects an unknown group naming the parameter, the value, every code and the listing call', () => {
    let error: unknown;
    try {
      normalizeCode(' bogus ', 'political_group');
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      `Unsupported political_group filter "bogus". Accepted codes: ${groupCodes}. Published labels (Aucun, GUE/NGL, IND/DEM, PfE, Renew, S&D, The Left, Verts/ALE) and the aliases EPP, Greens/EFA, Greens, and Patriots are accepted too, in any case.`,
    );
    expect(error).toMatchObject({
      data: {
        reason: 'invalid_filter',
        recovery: {
          hint: 'Call euparl_list_reference with topic mep_filters for each group code with its label and periods, then retry with one of them.',
        },
      },
    });
  });
  it('lists each published group code once with its label and merged version periods', () => {
    const groups = referenceEntries('mep_filters').filter((entry) =>
      entry.description?.startsWith('political_group;'),
    );
    expect(groups.map((entry) => entry.code).join(', ')).toBe(groupCodes);
    const row = (code: string) => groups.find((entry) => entry.code === code);
    expect(row('GUE-NGL')?.label).toEqual({ value: 'GUE/NGL', language: 'mul' });
    expect(row('GUE-NGL')?.description).toContain('versions 1995-01-06 to 2020-12-17;');
    expect(row('PPE')?.description).toContain(
      'versions 1979-07-17 to 1999-07-19 and from 2009-07-14;',
    );
    expect(row('EFDD')?.description).toContain(
      'versions 2014-07-01 to 2014-10-15 and 2014-10-20 to 2019-07-01;',
    );
    expect(row('NI')?.description).toContain('versions from 1953-06-23;');
    expect(row('IND-DEM')?.label).toEqual({ value: 'IND/DEM', language: 'mul' });
    expect(row('PFE')?.description).toContain('also PfE and Patriots');
    expect(row('VERTS-ALE')?.description).toContain('also Verts/ALE, Greens/EFA, and Greens');
    expect(row('THE-LEFT')?.description).toContain(
      'GUE/NGL selects it on term 9 and later, the current roster and dates after 2020-12-18;',
    );
    expect(row('GUE-NGL')?.description).toContain(
      'GUE/NGL selects it on terms 0–8 and dates through 2020-12-18;',
    );
    for (const code of ['GUE-NGL', 'THE-LEFT'])
      expect(row(code)?.description).toContain(
        'the dated roster switches from GUE-NGL to THE-LEFT after 2020-12-18, a day later than the published versions.',
      );
    expect(groups.map((entry) => entry.code)).not.toContain('PATRIOTS');
  });
  it.each([
    [
      'country',
      'BE, BG, CZ, DK, DE, EE, IE, GR, ES, FR, HR, IT, CY, LV, LT, LU, HU, MT, NL, AT, PL, PT, RO, SI, SK, FI, SE, GB',
    ],
    ['political_group', groupCodes],
    ['gender', 'FEMALE, MALE, NAP, NKN, NST'],
  ] as const)('lists every canonical %s code in invalid-filter guidance', (family, expected) => {
    expect(() => normalizeCode('invalid', family)).toThrow(`Accepted codes: ${expected}.`);
  });
  /** The thrown rejection, for message and data assertions. */
  function rejection(run: () => unknown): { message: string; data: unknown } {
    try {
      run();
    } catch (caught) {
      return caught as { message: string; data: unknown };
    }
    throw new Error('expected a rejection');
  }
  it.each([
    [
      'language',
      ' xx ',
      'Unsupported language filter "xx". Accepted codes: bg, es, cs, da, de, et, el, en, fr, ga, hr, it, lv, lt, hu, mt, nl, pl, pt, ro, sk, sl, fi, sv.',
      'Call euparl_list_reference with topic identifiers for every accepted code, then retry language with one of them.',
    ],
    [
      'process_type',
      'XYZ',
      'Unsupported process_type filter "XYZ". Accepted codes: ACI, APP, AVC, BUD, CNS, COD, DEC, NLE, SYN, BUI, COS, DEA, DCE, IMM, INI, INL, INS, REG, RPS, RSO, RSP, GBD.',
      'Call euparl_list_reference with topic procedure_types for every accepted code, then retry process_type with one of them.',
    ],
    [
      'adopted_texts',
      'UNKNOWN',
      'Unsupported work_type filter "UNKNOWN" for source adopted_texts. Accepted codes: TEXT_ADOPTED, AMENDMENT_BUDGET_EU_DRAFT, BUDGET_EP_DRAFT.',
      'Call euparl_list_reference with topic document_types for every accepted code, then retry work_type with one of them.',
    ],
    [
      'mep_declarations',
      'UNKNOWN',
      'Unsupported work_type filter "UNKNOWN" for source mep_declarations. Accepted codes: MEMBER_DECLARATION_INTEREST_CONFLICT.',
      'Call euparl_list_reference with topic document_types for every accepted code, then retry work_type with one of them.',
    ],
    [
      'question',
      'UNKNOWN',
      'Unsupported work_type filter "UNKNOWN". Accepted codes: QUESTION_WRITTEN_PRIORITY, QUESTION_WRITTEN, QUESTION_ORAL, INTERPELLATION_MAJOR, INTERPELLATION_MINOR, QUESTION_TIME.',
      'Call euparl_list_reference with topic question_types for every accepted code, then retry work_type with one of them.',
    ],
    [
      'activity_type',
      'speech',
      'Unsupported activity_type filter "speech". Accepted codes: MEETING_NAME_CHAIR, PROCEEDING_ACTIVITY, PLENARY_DEBATE_SPEECH, PLENARY_DEBATE_WRITTEN_STATEMENT, VOTE_EXPLANATION_ORAL.',
      'Call euparl_list_reference with topic activity_types for every accepted code, then retry activity_type with one of them.',
    ],
    [
      'country',
      'XX',
      'Unsupported country filter "XX". Accepted codes: BE, BG, CZ, DK, DE, EE, IE, GR, ES, FR, HR, IT, CY, LV, LT, LU, HU, MT, NL, AT, PL, PT, RO, SI, SK, FI, SE, GB. English country names are accepted too, in any case.',
      'Call euparl_list_reference with topic mep_filters for every accepted code, then retry country with one of them.',
    ],
    [
      'gender',
      'other',
      'Unsupported gender filter "other". Accepted codes: FEMALE, MALE, NAP, NKN, NST.',
      'Call euparl_list_reference with topic mep_filters for every accepted code, then retry gender with one of them.',
    ],
  ] as const)(
    'rejects an unsupported %s code naming the parameter, the value, every code and the topic',
    (family, value, message, hint) => {
      const error = rejection(() => normalizeCode(value, family));
      expect(error.message).toBe(message);
      expect(error.data).toEqual({ reason: 'invalid_filter', field: family, recovery: { hint } });
    },
  );
  it.each([
    [
      'adopted_texts',
      ' report_plenary ',
      'Unsupported work_type filter "report_plenary" for source adopted_texts. Accepted codes: TEXT_ADOPTED, AMENDMENT_BUDGET_EU_DRAFT, BUDGET_EP_DRAFT. REPORT_PLENARY is a document work type accepted with source "plenary".',
      'Retry with source "plenary" and work_type REPORT_PLENARY, or call euparl_list_reference with topic document_types for each work type and its source.',
    ],
    [
      'committee',
      'TEXT_ADOPTED',
      'Unsupported work_type filter "TEXT_ADOPTED" for source committee. Accepted codes: OPINION_PARLIAMENTARY_COMMITTEE_DRAFT, OPINION_PARLIAMENTARY_COMMITTEE, OPINION_LETTER_PARLIAMENTARY_COMMITTEE, REPORT_PARLIAMENTARY_COMMITTEE_DRAFT, AGREEMENT_PROVISIONAL. TEXT_ADOPTED is a document work type accepted with source "adopted_texts".',
      'Retry with source "adopted_texts" and work_type TEXT_ADOPTED, or call euparl_list_reference with topic document_types for each work type and its source.',
    ],
    [
      'plenary',
      'question_written',
      'Unsupported work_type filter "question_written" for source plenary. Accepted codes: REPORT_PLENARY, RESOLUTION_MOTION, RESOLUTION_MOTION_JOINT, QUESTION_RESOLUTION_MOTION. QUESTION_WRITTEN is a question work type accepted by euparl_list_questions.',
      'Call euparl_list_questions with work_type QUESTION_WRITTEN, or call euparl_list_reference with topic document_types for each document work type and its source.',
    ],
    [
      'question',
      'REPORT_PLENARY',
      'Unsupported work_type filter "REPORT_PLENARY". Accepted codes: QUESTION_WRITTEN_PRIORITY, QUESTION_WRITTEN, QUESTION_ORAL, INTERPELLATION_MAJOR, INTERPELLATION_MINOR, QUESTION_TIME. REPORT_PLENARY is a document work type accepted by euparl_search_documents with source "plenary".',
      'Call euparl_search_documents with source "plenary" and work_type REPORT_PLENARY, or call euparl_list_reference with topic question_types for each question work type.',
    ],
    [
      'adopted_texts',
      ' member_declaration_interest_conflict ',
      'Unsupported work_type filter "member_declaration_interest_conflict" for source adopted_texts. Accepted codes: TEXT_ADOPTED, AMENDMENT_BUDGET_EU_DRAFT, BUDGET_EP_DRAFT. MEMBER_DECLARATION_INTEREST_CONFLICT is a document work type accepted with source "mep_declarations".',
      'Retry with source "mep_declarations" and work_type MEMBER_DECLARATION_INTEREST_CONFLICT, or call euparl_list_reference with topic document_types for each work type and its source.',
    ],
    [
      'mep_declarations',
      'TEXT_ADOPTED',
      'Unsupported work_type filter "TEXT_ADOPTED" for source mep_declarations. Accepted codes: MEMBER_DECLARATION_INTEREST_CONFLICT. TEXT_ADOPTED is a document work type accepted with source "adopted_texts".',
      'Retry with source "adopted_texts" and work_type TEXT_ADOPTED, or call euparl_list_reference with topic document_types for each work type and its source.',
    ],
    [
      'question',
      'MEMBER_DECLARATION_INTEREST_CONFLICT',
      'Unsupported work_type filter "MEMBER_DECLARATION_INTEREST_CONFLICT". Accepted codes: QUESTION_WRITTEN_PRIORITY, QUESTION_WRITTEN, QUESTION_ORAL, INTERPELLATION_MAJOR, INTERPELLATION_MINOR, QUESTION_TIME. MEMBER_DECLARATION_INTEREST_CONFLICT is a document work type accepted by euparl_search_documents with source "mep_declarations".',
      'Call euparl_search_documents with source "mep_declarations" and work_type MEMBER_DECLARATION_INTEREST_CONFLICT, or call euparl_list_reference with topic question_types for each question work type.',
    ],
  ] as const)(
    'rejects %s work type %j naming the source or tool that takes it',
    (family, value, message, hint) => {
      const error = rejection(() => normalizeCode(value, family));
      expect(error.message).toBe(message);
      expect(error.data).toEqual({ reason: 'invalid_filter', field: family, recovery: { hint } });
    },
  );
  it('exposes actual identifiers and operational coverage rather than unsupported search promises', () => {
    expect(
      referenceEntries('identifiers').find((item) => item.code === 'question')?.description,
    ).toContain('Omitted term verifies canonical candidates for all overlapping terms');
    const speeches = referenceEntries('coverage').find(
      (item) => item.code === 'speeches',
    )?.description;
    expect(speeches).toContain('not transcripts');
    expect(speeches).toContain(
      'Search returns at most 400 rows per call, 1000 with relevance-ordered text or title keywords. Sorted keyword pages use the non-keyword bound.',
    );
    expect(speeches).toContain('at most 100 search rows per call');
    expect(
      referenceEntries('coverage').find((item) => item.code === 'questions')?.description,
    ).toContain('Missing answer links do not prove unanswered');
  });
  it('keeps question addressees and EU authority URIs away from topic organizations', () => {
    const organization = referenceEntries('identifiers').find(
      (item) => item.code === 'organization',
    )?.description;
    expect(organization).toContain(
      'EU authority URIs (http://publications.europa.eu/resource/authority/corporate-body/…) are not accepted, and question addressee_ids do not resolve here: COM is the Communist and Allies Group, and EU_COMMISSION, EU_COUNCIL and HRVP return no name.',
    );
  });
  it('states acquisition bounds, local sizing, snapshots and stable search geometry', () => {
    const paging = referenceEntries('coverage').find((item) => item.code === 'paging')?.description;
    for (const expected of [
      'Acquisition bounds: 10000 procedures, 10000 questions, 10000 documents,',
      'Unfiltered procedure pages can repeat or omit records, though one call with limit 10000 at offset 0 reads the window from one ordering;',
      '400 speeches',
      '1000 keyword speeches',
      '100 speeches with text',
      '1000 sittings',
      '1000 reference entries',
      '20 organization lookups',
      'without an output-size cap',
      'EUPARL_CLAMP_LIMITS=false',
      'adopted texts, speeches and MEP declarations counting their 10000-result search window as that bound while still returning pages within their acquisition bounds',
      'aligned 100-row pages',
      'relevance order',
      'offsets of 10000 or more fail',
      'optional snapshot',
      'snapshot_changed before slicing',
    ])
      expect(paging).toContain(expected);
    expect(paging).not.toContain('92000');
  });
  it('lists the MEP declaration work type in document_types with its source family', () => {
    expect(referenceEntries('document_types').at(-1)).toEqual({
      code: 'MEMBER_DECLARATION_INTEREST_CONFLICT',
      description: 'mep_declarations family; case-insensitive input.',
    });
    expect(normalizeCode(' member_declaration_interest_conflict ', 'mep_declarations')).toBe(
      'MEMBER_DECLARATION_INTEREST_CONFLICT',
    );
  });
  it.each([
    ['def/ep-document-types/MEMBER_DECLARATION_INTEREST_CONFLICT', 'mep_declarations'],
    ['def/ep-document-types/TEXT_ADOPTED', 'adopted_texts'],
    ['def/ep-document-types/OPINION_PARLIAMENTARY_COMMITTEE', 'committee'],
    ['def/ep-document-types/REPORT_PLENARY', 'plenary'],
    ['def/ep-document-types/QUESTION_WRITTEN', undefined],
    [undefined, undefined],
  ])('routes a document of work type %s to its %s family record', (workType, family) => {
    expect(documentFamily(workType)).toBe(family);
  });
  it('states the declaration filters, their term rule and declaration paging in coverage', () => {
    const coverage = (code: string) =>
      referenceEntries('coverage').find((item) => item.code === code)?.description;
    expect(coverage('documents')).toContain(
      'MEP declarations on awareness of conflicts of interest filter by person_id, related_process_id, title, year, term, awareness_of_conflict, current_only, committee and capacity_role; Parliament matches no declaration for a member within a term, so term and person_id are not combined. current_only keeps the versions Parliament marks current, which can still include declarations a later one replaces (superseded_by_ids, counted in a notice); Parliament applies one of current_only and awareness_of_conflict per request, so they are not combined.',
    );
    const paging = coverage('paging');
    for (const expected of [
      '100 MEP declarations',
      'MEP declarations ignore sort-by: each call reads aligned 100-row pages sorted by document_id and returns at most 100 rows inside the same 10000-result window',
      'when more than 100 match, pages can repeat and omit declarations',
    ])
      expect(paging).toContain(expected);
  });
});

describe('represented-country authority codes', () => {
  const authority = 'http://publications.europa.eu/resource/authority/country/';
  /**
   * Each EU Publications Office country concept's code with its ISO_3166_1_ALPHA_2 notation,
   * read 2026-12-07 at http://publications.europa.eu/resource/authority/country/{code}.
   */
  const published = [
    ['BEL', 'BE'],
    ['BGR', 'BG'],
    ['CZE', 'CZ'],
    ['DNK', 'DK'],
    ['DEU', 'DE'],
    ['EST', 'EE'],
    ['IRL', 'IE'],
    ['GRC', 'GR'],
    ['ESP', 'ES'],
    ['FRA', 'FR'],
    ['HRV', 'HR'],
    ['ITA', 'IT'],
    ['CYP', 'CY'],
    ['LVA', 'LV'],
    ['LTU', 'LT'],
    ['LUX', 'LU'],
    ['HUN', 'HU'],
    ['MLT', 'MT'],
    ['NLD', 'NL'],
    ['AUT', 'AT'],
    ['POL', 'PL'],
    ['PRT', 'PT'],
    ['ROU', 'RO'],
    ['SVN', 'SI'],
    ['SVK', 'SK'],
    ['FIN', 'FI'],
    ['SWE', 'SE'],
    ['GBR', 'GB'],
  ] as const;

  it.each(published)('reads %s as the roster code %s', (code, expected) => {
    expect(representedCountry(`${authority}${code}`)).toBe(expected);
  });

  it('covers every country filter code once', () => {
    expect(published.map(([, code]) => code).toSorted()).toEqual(
      countries.map(([code]) => code).toSorted(),
    );
  });

  it.each([
    ['a code outside the table', `${authority}CHE`],
    ['an alpha-2 code', `${authority}FR`],
    ['a lowercase code', `${authority}fra`],
    ['another authority', 'http://publications.europa.eu/resource/authority/language/FRA'],
    ['a bare code', 'FRA'],
  ])('reads %s as no country', (_case, uri) => {
    expect(representedCountry(uri)).toBeUndefined();
  });

  it('states both roster omissions and the member-record breakdown in coverage', () => {
    const coverage = (code: string) =>
      referenceEntries('coverage').find((item) => item.code === code)?.description;
    expect(coverage('meps')).toContain(
      'The current and mandate_date rosters leave out a member on the first day of their mandate and members whose record publishes no MEMBER_PARLIAMENT membership for the date; euparl_get_mep with section memberships and active_on reads their memberships.',
    );
    expect(coverage('meps')).not.toContain('selects members seated that day');
    expect(coverage('votes')).toContain(
      'counting the voters that roster leaves out from their member records',
    );
  });
});
