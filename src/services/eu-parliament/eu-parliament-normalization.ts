/**
 * @fileoverview Canonical identifiers and lossless selected-language domain records.
 * @module services/eu-parliament/eu-parliament-normalization
 */
import { createHash } from 'node:crypto';
import { conflict, serializationError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { z } from 'zod';
import type {
  MultiValuedLocalized,
  RawAdoptedTextRow,
  RawAgendaRecord,
  RawDecision,
  RawDeclarationFamily,
  RawDeclarationParticipation,
  RawDeclarationRow,
  RawDocument,
  RawMep,
  RawParticipation,
  RawProcedure,
  RawProcedureAgenda,
  RawQuestion,
  RawSpeech,
  RawVoteItem,
} from './eu-parliament-schemas.js';

const publicOrigin = 'https://data.europarl.europa.eu/';
/** Published value with its actual language. */
export interface LocalizedText {
  language: string;
  value: string;
}
/** A published title: the first value, with every value only when the language publishes several. */
export interface LocalizedTitle extends LocalizedText {
  values?: string[];
}
/**
 * File metadata; source byte sizes retain their decimal string encoding. A manifestation that
 * publishes several issue dates or sizes gives each of its files the whole list in `*_values`,
 * verbatim and in published order, instead of the scalar: no value is tied to a file.
 */
export interface Link {
  issued?: string;
  issued_values?: string[];
  language?: string;
  media_type?: string;
  size_bytes?: string;
  size_bytes_values?: string[];
  url: string;
}
/** Whole-item paging; snapshot is present for reacquired local collections. */
export interface Page {
  has_more: boolean;
  limit: number;
  next_offset?: number;
  offset: number;
  returned: number;
  snapshot?: string;
}
/** Shared input accepted by paged operations. */
export interface Paging {
  language?: string;
  limit?: number;
  offset?: number;
  snapshot?: string;
}
/** Scalar omission preserves source uncertainty. */
export function field<K extends string, T>(key: K, value: T | undefined): Partial<Record<K, T>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, T>);
}
const nounPrefixes = {
  document: 'eli/dl/doc/',
  person: 'person/',
  organization: 'org/',
  activity: 'eli/dl/event/',
  procedure: 'eli/dl/proc/',
};
type Noun = keyof typeof nounPrefixes;
type Reference = string | { id: string };
/** Each noun's name and accepted input forms, as a caller rejection states them. */
export const nounForms: Record<Noun, { name: string; forms: string }> = {
  document: {
    name: 'a document identifier',
    forms: `a canonical identifier of letters, digits, hyphens and underscores, bare, after ${nounPrefixes.document}, or in the exact ${publicOrigin}${nounPrefixes.document} URI`,
  },
  person: {
    name: 'a person identifier',
    forms: `a decimal person ID (124867), ${nounPrefixes.person}124867, or ${publicOrigin}${nounPrefixes.person}124867`,
  },
  organization: {
    name: 'an organization identifier',
    forms: `a decimal ID (5144) or a case-sensitive code of letters, digits, hyphens and underscores (IMCO, S-D, ep-9, EU_PARLIAMENT), bare, after ${nounPrefixes.organization}, or in the exact ${publicOrigin}${nounPrefixes.organization} URI; labels such as S&D are not identifiers`,
  },
  activity: {
    name: 'an activity identifier',
    forms: `a canonical identifier of letters, digits, hyphens and underscores, bare, after ${nounPrefixes.activity}, or in the exact ${publicOrigin}${nounPrefixes.activity} URI`,
  },
  procedure: {
    name: 'a procedure identifier',
    forms: `YYYY-NNNN or YYYY/NNNN with an optional letter suffix and (TYPE), such as 2021-0106 or 2021/0106(COD), bare, after ${nounPrefixes.procedure}, or in the exact ${publicOrigin}${nounPrefixes.procedure} URI`,
  },
};
/** A caller-supplied identifier: the parameter as the caller wrote it, and the next call to make. */
export interface IdInput {
  hint: string;
  parameter: string;
}
/** Trims the value and strips a leading public origin, then the noun's prefix, once each. */
function withoutPrefixes(value: string, noun: Noun): string {
  let id = value.trim();
  if (id.startsWith(publicOrigin)) id = id.slice(publicOrigin.length);
  if (id.startsWith(nounPrefixes[noun])) id = id.slice(nounPrefixes[noun].length);
  return id;
}
/** The canonical form of a prefix-free identifier, or undefined when it is not one of the noun. */
function parsedId(id: string, noun: Noun): string | undefined {
  if (noun === 'procedure') {
    const match = /^(\d{4})[-/](\d{4}[A-Z]?)(?:\(([A-Z]+)\))?$/.exec(id);
    return match ? `${match[1]}-${match[2]}` : undefined;
  }
  return (noun === 'person' ? /^\d+$/ : /^[A-Za-z0-9][A-Za-z0-9_-]*$/).test(id) ? id : undefined;
}
/**
 * Strips only a verified public URI and known noun prefix. Organizations accept decimal IDs and
 * Parliament's case-sensitive codes (`IMCO`, `S-D`, `ep-9`, `EU_PARLIAMENT`) without rewriting case.
 * With `input`, a malformed value fails `invalid_filter` naming that parameter; without it the value
 * came from a Parliament record, so it fails as a serialization failure naming no parameter.
 */
export function canonicalId(value: string, noun: Noun, input?: IdInput): string {
  const id = parsedId(withoutPrefixes(value, noun), noun);
  if (id !== undefined) return id;
  throw input
    ? validationError(
        `${input.parameter} ${JSON.stringify(value)} is not ${nounForms[noun].name}. Accepted forms: ${nounForms[noun].forms}.`,
        { reason: 'invalid_filter', recovery: { hint: input.hint } },
      )
    : serializationError(
        `Parliament returned a record with a malformed ${noun} identifier ${JSON.stringify(value)}.`,
        { retryable: false },
      );
}
/** A group reference with neither a supported identifier nor URI cannot be joined. */
export function groupRecordId(reference: string): string | undefined {
  return parsedId(withoutPrefixes(reference, 'organization'), 'organization');
}
/**
 * Citations the tools return beside document identifiers (labels, register references, decision
 * labels), each with the identifier prefixes it can name in reading order. B- motions and QOB-
 * question motions share one number series and both carry B labels.
 */
const documentCitations: readonly (readonly [RegExp, readonly [string, ...string[]]])[] = [
  [/^T(?<term>\d{1,2})-(?<number>\d{4})\/(?<year>\d{4})$/, ['TA']],
  [/^P(?<term>\d{1,2})_TA\((?<year>\d{4})\)(?<number>\d{4})$/, ['TA']],
  [/^A(?<term>\d{1,2})-(?<number>\d{4})\/(?<year>\d{4})$/, ['A']],
  [/^P(?<term>\d{1,2})_A\((?<year>\d{4})\)(?<number>\d{4})$/, ['A']],
  [/^RC-B(?<term>\d{1,2})-(?<number>\d{4})\/(?<year>\d{4})$/, ['RC']],
  [/^B(?<term>\d{1,2})-(?<number>\d{4})\/(?<year>\d{4})$/, ['B', 'QOB']],
  [/^P(?<term>\d{1,2})_OJQ\((?<year>\d{4})\)(?<number>\d{2}-\d{2})$/, ['OJQ']],
];
const documentForms =
  'Pass a canonical identifier such as TA-9-2024-0138, in any letter case, bare, after eli/dl/doc/ or in the exact https://data.europarl.europa.eu/eli/dl/doc/ URI, or a citation: T9-0138/2024 or P9_TA(2024)0138 (adopted text), A9-0188/2023 or P9_A(2023)0188 (report), B9-0163/2024 (motion or question motion), RC-B9-0163/2024 (joint motion), P9_OJQ(2024)03-13 (agenda).';
/**
 * Canonical identifiers a caller's `document_id` names, in reading order: the identifier folded to
 * upper case, or what its citation maps to (a B citation names B- first, then QOB-). Every
 * published document identifier is upper case and `/documents/{id}` is case-sensitive, so folding
 * input never breaks a returned identifier; records keep their published case through
 * `canonicalId`, which this never replaces.
 */
export function documentInputIds(value: string): [string, ...string[]] {
  const id = withoutPrefixes(value, 'document').toUpperCase();
  for (const [pattern, [first, ...rest]] of documentCitations) {
    const groups = pattern.exec(id)?.groups;
    if (!groups) continue;
    const cite = (prefix: string) => `${prefix}-${groups.term}-${groups.year}-${groups.number}`;
    return [cite(first), ...rest.map(cite)];
  }
  if (/^[A-Z0-9][A-Z0-9_-]*$/.test(id)) return [id];
  throw validationError(
    `document_id ${JSON.stringify(value)} is not a document identifier or citation. ${documentForms}`,
    {
      reason: 'invalid_filter',
      recovery: {
        hint: 'Call euparl_search_documents in search mode for canonical document_id values, then retry; pass a question citation such as E-000003/2025 to euparl_list_questions as question_id.',
      },
    },
  );
}
/** Public linked identity; never an API download route. */
export function sourceUrl(id: string): string {
  return new URL(id, publicOrigin).href;
}
/** Published relations arrive as a singleton or an array; order is preserved. */
function toArray<T>(value: T | T[] | undefined): T[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
/** The published identifiers of a relation, verbatim, in source order. */
export function references(value: Reference | Reference[] | undefined): string[] {
  return toArray(value).map((item) => (typeof item === 'string' ? item : item.id));
}
type LinkedNoun = 'document' | 'person' | 'activity';
function linkedId(value: unknown, noun: LinkedNoun, record: string, notices: string[]) {
  const id = typeof value === 'string' ? parsedId(withoutPrefixes(value, noun), noun) : undefined;
  if (id === undefined)
    notices.push(
      `Parliament published a malformed ${noun} reference ${JSON.stringify(value)} on ${record}; the reference was omitted.`,
    );
  return id;
}
/** Normalize published links in source order, with a notice for each unresolvable identifier. */
export function linkedIds(
  value: Reference | Reference[] | undefined,
  noun: LinkedNoun,
  record: string,
  notices: string[],
): string[] {
  return references(value).flatMap((reference) => {
    const id = linkedId(reference, noun, record, notices);
    return id === undefined ? [] : [id];
  });
}
const skippedProcedures =
  'Parliament publishes procedure references that are not procedure identifiers (YYYY-NNNN), so no procedure ID is returned for them: ';
/**
 * Adds `"value" on record` to the call's one skipped-procedure notice, once per pair, in first-seen
 * order. A JSON-quoted value escapes every quote it holds and record IDs hold no semicolon, so
 * `; "value" on record;` matches only that whole entry.
 */
function skipProcedure(notices: string[], record: string, value: string): void {
  const entry = `${JSON.stringify(value)} on ${record}`;
  const notice = notices.find((listed) => listed.startsWith(skippedProcedures));
  if (notice === undefined) notices.push(`${skippedProcedures}${entry}.`);
  else if (!`; ${notice.slice(skippedProcedures.length, -1)};`.includes(`; ${entry};`))
    notices[notices.indexOf(notice)] = `${notice.slice(0, -1)}; ${entry}.`;
}
/**
 * Canonical IDs of a relation's `eli/dl/proc/` entries in published order; other nouns drop out.
 * An entry that is no procedure identifier (`eli/dl/proc/2023-02735`) is left out and named, as
 * published, with `record` in the call's notice: it has no recoverable reading, and failing the
 * whole record on one cross-reference would withhold everything else the record publishes.
 */
export function procedureIds(
  value: Reference | Reference[] | undefined,
  record: string,
  notices: string[],
): string[] {
  return references(value).flatMap((reference) => {
    if (
      !reference.startsWith(nounPrefixes.procedure) &&
      !reference.startsWith(`${publicOrigin}${nounPrefixes.procedure}`)
    )
      return [];
    const id = parsedId(withoutPrefixes(reference, 'procedure'), 'procedure');
    if (id !== undefined) return [id];
    skipProcedure(notices, record, reference);
    return [];
  });
}
/** Published activity identifier, else the canonical form of the record URI. */
export function activityId(raw: { id: string; activity_id?: string | undefined }): string {
  return raw.activity_id ?? canonicalId(raw.id, 'activity');
}
/** Requested language, then English, then the first published language in sort order. */
function selectLanguage(available: readonly string[], language: string): string | undefined {
  return available.includes(language)
    ? language
    : available.includes('en')
      ? 'en'
      : available.toSorted()[0];
}
/** Select requested language, English, then the first available source key. */
export function localized(
  map: Record<string, string> | undefined,
  language: string,
  notices: string[],
): LocalizedText | undefined {
  if (!map) return undefined;
  const selected = selectLanguage(Object.keys(map), language);
  if (selected === undefined) return undefined;
  if (selected !== language)
    notices.push(
      `Requested language ${language} unavailable; returned published ${selected} text.`,
    );
  const value = map[selected];
  if (value === undefined) throw new Error('Selected localization is missing');
  return { value, language: selected };
}
/** The title published in exactly `language`, without fallback or notice; undefined when it has none. */
export function titleInLanguage(
  map: MultiValuedLocalized | undefined,
  language: string,
): LocalizedTitle | undefined {
  const published = map?.[language];
  if (published === undefined) return undefined;
  if (typeof published === 'string') return { value: published, language };
  return { value: published[0], language, ...(published.length > 1 && { values: published }) };
}
/**
 * `localized` over a title map whose languages may publish several titles: it selects the language
 * and discloses any fallback, and that language's titles form the result.
 */
export function localizedTitle(
  map: MultiValuedLocalized | undefined,
  language: string,
  notices: string[],
): LocalizedTitle | undefined {
  if (!map) return undefined;
  const firstTitles = Object.fromEntries(
    Object.entries(map).map(([key, published]) => [
      key,
      typeof published === 'string' ? published : published[0],
    ]),
  );
  const selected = localized(firstTitles, language, notices);
  return selected && titleInLanguage(map, selected.language);
}
/**
 * A manifestation's issue date or size on each of its file links: one published value stays the
 * scalar `key`; several go verbatim, in published order, to `{key}_values`, naming no file.
 */
function fileField<K extends 'issued' | 'size_bytes'>(
  key: K,
  published: string | [string, ...string[]] | undefined,
) {
  if (published === undefined || typeof published === 'string') return field(key, published);
  return published.length === 1
    ? field(key, published[0])
    : field(`${key}_values` as const, published);
}
/** Source-language choice is based on expression IDs, preserving every matching manifestation. */
export function documentLinks(raw: RawDocument, language: string, notices: string[]): Link[] {
  const expressions = raw.is_realized_by ?? [];
  const languageOf = (id: string) => id.slice(id.lastIndexOf('/') + 1);
  const selected = selectLanguage(
    [...new Set(expressions.map(({ id }) => languageOf(id)))],
    language,
  );
  if (!selected) return [];
  if (selected !== language)
    notices.push(
      `Requested file language ${language} unavailable; returned published ${selected} files.`,
    );
  return expressions
    .filter((expression) => languageOf(expression.id) === selected)
    .flatMap((expression) =>
      (expression.is_embodied_by ?? []).flatMap((manifestation) =>
        references(manifestation.is_exemplified_by).map((url) => ({
          url: sourceUrl(url),
          language: selected,
          ...field('media_type', manifestation.media_type),
          ...fileField('issued', manifestation.issued),
          ...fileField('size_bytes', manifestation.byteSize),
        })),
      ),
    );
}
/** Sparse discovery row. */
export function normalizeDocumentSummary(raw: RawDocument) {
  return {
    document_id: canonicalId(raw.identifier ?? raw.id, 'document'),
    ...field('identifier', raw.identifier),
    ...field('label', raw.label),
    ...field('work_type', raw.work_type),
    source_url: sourceUrl(raw.id),
  };
}
const correctionReference = z.object({
  id: z.unknown().optional(),
  document_date: z.unknown().optional(),
});

/** Validate secondary correction links independently so one malformed link cannot hide the work. */
export function normalizeCorrigenda(raw: unknown, record: string, notices: string[]) {
  if (raw === undefined || raw === null) return;
  const entries = (Array.isArray(raw) ? raw : [raw]).flatMap((reference: unknown) => {
    const parsed = correctionReference.safeParse(reference);
    const id = parsed.success ? parsed.data.id : reference;
    const document_id = linkedId(
      typeof id === 'object' || id === undefined ? null : id,
      'document',
      record,
      notices,
    );
    if (document_id === undefined) return [];
    const date = parsed.success ? parsed.data.document_date : undefined;
    return [{ document_id, ...field('date', typeof date === 'string' ? date : undefined) }];
  });
  return entries.length ? entries : undefined;
}
/**
 * Adopted-text search row: the sparse identity plus the title in the requested language (the list
 * publishes no other, so a row without it has none), the date, and the procedures its family
 * relation names, as detail reads them.
 */
export function normalizeAdoptedTextRow(
  raw: RawAdoptedTextRow,
  language: string,
  notices: string[],
) {
  const summary = normalizeDocumentSummary(raw);
  return {
    ...summary,
    ...field('title', titleInLanguage(raw.title_dcterms, language)),
    ...field('date', raw.document_date),
    procedure_ids: procedureIds(raw.inverse_created_a_realization_of, summary.document_id, notices),
    ...field('corrigenda', normalizeCorrigenda(raw.inverse_corrects, summary.document_id, notices)),
  };
}
/**
 * One capacity a member declared in: canonical person IDs from the participation and canonical
 * procedure ID of the capacity's activity (another noun, or a malformed procedure noticed against
 * `record`, gives none); role, organization, label and group verbatim, each only when published.
 */
function normalizeCapacity(raw: RawDeclarationParticipation, record: string, notices: string[]) {
  const capacity = raw.inCapacityOf;
  const [procedure_id] = procedureIds(capacity?.capacityActivity, record, notices);
  return {
    person_ids: linkedIds(raw.had_participant_person, 'person', record, notices),
    ...field('role', capacity?.capacityRole),
    ...field('organization_id', capacity?.capacityOrganization),
    ...field('procedure_id', procedure_id),
    ...field('activity_label', capacity?.capacityActivityLabel),
    ...field('political_group_id', capacity?.politicalGroup),
  };
}
/** A declarant's capacity. */
export type Capacity = ReturnType<typeof normalizeCapacity>;
/** Relations a document publishes only on its family record, which document get reads. */
export interface FamilyRelations {
  capacities?: Capacity[];
  corrigenda?: NonNullable<ReturnType<typeof normalizeCorrigenda>>;
  previous_version_ids?: string[];
  procedure_ids?: string[];
  superseded_by_ids?: string[];
}
/**
 * A declaration's capacities, one per participation, and its version links, canonical and in
 * published order; each absent when the record publishes no such relation. `record` is the
 * declaration's document ID, which a skipped procedure notice names.
 */
export function declarationRelations(
  raw: RawDeclarationFamily | RawDeclarationRow,
  record: string,
  notices: string[],
) {
  const versions = (relation: typeof raw.previousVersion) =>
    relation === undefined ? undefined : linkedIds(relation, 'document', record, notices);
  return {
    ...field(
      'capacities',
      raw.workHadParticipation &&
        toArray(raw.workHadParticipation).map((participation) =>
          normalizeCapacity(participation, record, notices),
        ),
    ),
    ...field('previous_version_ids', versions(raw.previousVersion)),
    ...field('superseded_by_ids', versions(raw.inverse_previousVersion)),
  } satisfies FamilyRelations;
}
/**
 * MEP declaration search row: the adopted-text row's identity, title (requested language only),
 * date and procedures (from `refers_to`), plus what was declared and the declaration's relations.
 */
export function normalizeDeclarationRow(
  raw: RawDeclarationRow,
  language: string,
  notices: string[],
) {
  const summary = normalizeDocumentSummary(raw);
  return {
    ...summary,
    ...field('title', titleInLanguage(raw.title_dcterms, language)),
    ...field('date', raw.document_date),
    procedure_ids: procedureIds(raw.refers_to, summary.document_id, notices),
    ...field('awareness_of_conflict', raw.awarenessOfConflict),
    ...field('conflict_description', raw.conflictDescription),
    ...declarationRelations(raw, summary.document_id, notices),
  };
}
/**
 * Generic work detail preserves only explicitly published relations. Family procedures follow the
 * generic record's own, without repeats; a declaration adds what it declares from the generic
 * record and its capacities and version links from the family record.
 */
export function normalizeDocument(
  raw: RawDocument,
  language: string,
  notices: string[],
  family: FamilyRelations = {},
) {
  const expressionTitles: MultiValuedLocalized = Object.create(null);
  for (const expression of raw.is_realized_by ?? [])
    Object.assign(expressionTitles, expression.title);
  const maps = raw.title_dcterms ?? expressionTitles;
  const summary = normalizeDocumentSummary(raw);
  const correctedIds = normalizeCorrigenda(raw.corrects, summary.document_id, notices)?.map(
    ({ document_id }) => document_id,
  );
  if (family.corrigenda?.length)
    notices.push('Parliament publishes corrigenda for this text; read them before citing it.');
  return {
    ...summary,
    ...field('title', localizedTitle(maps, language, notices)),
    ...field('date', raw.document_date),
    ...field('term_id', raw.parliamentary_term),
    creator_ids: references(raw.creator),
    procedure_ids: [
      ...new Set([
        ...procedureIds(raw.refers_to, summary.document_id, notices),
        ...procedureIds(raw.is_about, summary.document_id, notices),
        ...(family.procedure_ids ?? []),
      ]),
    ],
    parent_document_ids: linkedIds(raw.is_part_of, 'document', summary.document_id, notices),
    adopted_document_ids: linkedIds(raw.adopts, 'document', summary.document_id, notices),
    based_on_document_ids: linkedIds(raw.based_on, 'document', summary.document_id, notices),
    ...field('corrigenda', family.corrigenda),
    ...field('corrected_document_ids', correctedIds),
    ...field('public_register_ref', raw.notation_publicRegister),
    ...field('awareness_of_conflict', raw.awarenessOfConflict),
    ...field('conflict_description', raw.conflictDescription),
    ...field('capacities', family.capacities),
    ...field('previous_version_ids', family.previous_version_ids),
    ...field('superseded_by_ids', family.superseded_by_ids),
    links: documentLinks(raw, language, notices),
  };
}
const languageAuthority = 'http://publications.europa.eu/resource/authority/language/';
/** ISO 639-1 codes of the 24 EU languages, keyed by Parliament's language authority code. */
const isoLanguages = new Map([
  ['BUL', 'bg'],
  ['SPA', 'es'],
  ['CES', 'cs'],
  ['DAN', 'da'],
  ['DEU', 'de'],
  ['EST', 'et'],
  ['ELL', 'el'],
  ['ENG', 'en'],
  ['FRA', 'fr'],
  ['GLE', 'ga'],
  ['HRV', 'hr'],
  ['ITA', 'it'],
  ['LAV', 'lv'],
  ['LIT', 'lt'],
  ['HUN', 'hu'],
  ['MLT', 'mt'],
  ['NLD', 'nl'],
  ['POL', 'pl'],
  ['POR', 'pt'],
  ['RON', 'ro'],
  ['SLK', 'sk'],
  ['SLV', 'sl'],
  ['FIN', 'fi'],
  ['SWE', 'sv'],
]);
/** ISO 639-1 codes in the order advertised for Parliament's language filters. */
export const languageCodes: readonly string[] = [...isoLanguages.values()];
/**
 * Published `originalLanguage` values (`…/authority/language/ITA`) as ISO 639-1 codes in published
 * order; a value outside the 24-language table is passed through verbatim.
 */
export function originalLanguages(values: string | string[] | undefined): string[] {
  return toArray(values).map(
    (value) =>
      (value.startsWith(languageAuthority)
        ? isoLanguages.get(value.slice(languageAuthority.length))
        : undefined) ?? value,
  );
}
const addresseeRole = 'def/ep-roles/ADDRESSEE';
/**
 * Embedded answer metadata is returned without individual answer requests. Addressees are the
 * organizations of participations whose role includes ADDRESSEE, verbatim and in published order;
 * an organization participation without a role is never read as one.
 */
export function normalizeQuestion(raw: RawQuestion, language: string, notices: string[]) {
  const document = normalizeDocument(raw, language, notices);
  const alternativeTitles: MultiValuedLocalized = Object.create(null);
  for (const expression of raw.is_realized_by ?? [])
    Object.assign(alternativeTitles, expression.title_alternative);
  return {
    question_id: document.document_id,
    ...field('title', document.title),
    ...field('alternative_title', localizedTitle(alternativeTitles, language, notices)),
    ...field('date', document.date),
    ...field('work_type', document.work_type),
    ...field('term_id', document.term_id),
    creator_ids: document.creator_ids,
    addressee_ids: toArray(raw.workHadParticipation)
      .filter((participation) => toArray(participation.participation_role).includes(addresseeRole))
      .flatMap((participation) => references(participation.had_participant_organization)),
    original_languages: originalLanguages(raw.originalLanguage),
    links: document.links,
    answers: (raw.inverse_answers_to ?? []).flatMap((answer) => {
      const document_id = linkedId(
        typeof answer === 'string' ? answer : (answer.identifier ?? answer.id),
        'document',
        document.document_id,
        notices,
      );
      if (document_id === undefined) return [];
      return [
        typeof answer === 'string'
          ? { document_id, links: [] }
          : {
              document_id,
              ...field('date', answer.document_date),
              links: documentLinks(answer, language, notices),
            },
      ];
    }),
    source_url: document.source_url,
  };
}
/** Identity only; no contact, birthday, or image fields enter the domain. */
export function normalizeMep(raw: RawMep) {
  return {
    mep_id: canonicalId(raw.identifier ?? raw.id, 'person'),
    ...field('name', raw.label),
    ...field('given_name', raw.givenName),
    ...field('family_name', raw.familyName),
    ...field('country', raw['api:country-of-representation']),
    ...field('political_group', raw['api:political-group']),
  };
}
/** Code-unit order, independent of locale. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
/** A scalar output field and its `_values` twin, of which a record carries at most one. */
type ValueFields<K extends string> = { [P in K]?: string } & { [P in `${K}_values`]?: string[] };
/**
 * A multi-valued literal (a record's activity type, a participation's role) as output fields: one
 * distinct published value stays `key`; several go to `{key}_values` instead, in code-unit order,
 * since no one value stands for the record and Parliament orders the array differently by route.
 */
function valueFields<K extends 'activity_type' | 'role'>(
  key: K,
  published: string | [string, ...string[]] | undefined,
): ValueFields<K> {
  const distinct = typeof published === 'string' ? [published] : [...new Set(published)];
  // TypeScript cannot relate `K` to `${K}_values` in a generic mapped type; each branch sets one.
  return (
    distinct.length > 1
      ? field(`${key}_values`, distinct.toSorted(compareText))
      : field(key, distinct[0])
  ) as ValueFields<K>;
}
/** Whether any published activity type ends in the path segment `code`, such as MEETING_PART. */
export function hasActivityType(
  published: string | readonly string[] | undefined,
  code: string,
): boolean {
  const types: readonly string[] = typeof published === 'string' ? [published] : (published ?? []);
  return types.some((type) => type.split('/').at(-1) === code);
}
type TimelineRow = { date?: string } & ({ id: string } | { agenda_item_id: string });
/** Dated records ascending, undated after them, then by id, then by the whole record: a total order. */
function timelineOrder(a: TimelineRow, b: TimelineRow): number {
  return (
    Number(a.date === undefined) - Number(b.date === undefined) ||
    compareText(a.date ?? '', b.date ?? '') ||
    compareText('id' in a ? a.id : a.agenda_item_id, 'id' in b ? b.id : b.agenda_item_id) ||
    compareText(JSON.stringify(a), JSON.stringify(b))
  );
}
/** Procedure-side agenda entries are ordered independently of the event timeline. */
export function procedureAgendaItems(rows: RawProcedureAgenda, notices: string[]) {
  return rows
    .map((item) => {
      const agenda_item_id = activityId(item);
      return {
        agenda_item_id,
        ...field('date', item.activity_date),
        ...valueFields('activity_type', item.had_activity_type),
        ...field('agenda_point', item.notation_agendaPoint),
        ...field('stage', item.occured_at_stage),
        document_ids: linkedIds(
          item.documented_by_a_realization_of,
          'document',
          agenda_item_id,
          notices,
        ).toSorted(),
      };
    })
    .toSorted(timelineOrder);
}
/** Historical participation fields are never joined to current membership. */
function normalizeParticipant(raw: RawParticipation, notices: string[]) {
  return {
    id: raw.id,
    person_ids: linkedIds(raw.had_participant_person, 'person', raw.id, notices).toSorted(),
    organization_ids: references(raw.had_participant_organization).toSorted(),
    ...valueFields('role', raw.participation_role),
    ...field('date', raw.activity_date),
    ...field('stage', raw.occured_at_stage),
    ...field('political_group_id', raw.politicalGroup),
    ...field('represented_organization_id', raw.participation_in_name_of),
    ...field('term_id', raw.parliamentary_term),
  };
}
/**
 * Complete normalized procedure sections for local paging. The upstream returns the same
 * records and relation arrays in varying order, so every section and nested ID array is sorted
 * into a total order before its snapshot is hashed and sliced.
 */
export function normalizeProcedure(raw: RawProcedure, language: string, notices: string[]) {
  const procedure_id = raw.process_id ?? canonicalId(raw.id, 'procedure');
  const events = (raw.consists_of ?? [])
    .map((event) => {
      const id = activityId(event);
      return {
        id,
        ...field('date', event.activity_date),
        ...valueFields('activity_type', event.had_activity_type),
        ...field('stage', event.occured_at_stage),
        document_ids: [
          ...new Set(
            [
              event.decided_on_a_realization_of,
              event.based_on_a_realization_of,
              event.recorded_in_a_realization_of,
              event.created_a_realization_of,
              event.documented_by_a_realization_of,
            ].flatMap((relation) => linkedIds(relation, 'document', id, notices)),
          ),
        ].toSorted(),
        sitting_ids: linkedIds(event.was_scheduled_in, 'activity', id, notices).toSorted(),
      };
    })
    .toSorted(timelineOrder);
  const ids = new Set([
    ...linkedIds(raw.created_a_realization_of, 'document', procedure_id, notices),
    ...events.flatMap((event) => event.document_ids),
  ]);
  return {
    procedure_id,
    ...field('reference', raw.label),
    ...field('title', localized(raw.process_title, language, notices)),
    ...field('process_type', raw.process_type),
    ...field('stage', raw.current_stage),
    source_url: sourceUrl(raw.id),
    events,
    participants: toArray(raw.had_participation)
      .map((participant) => normalizeParticipant(participant, notices))
      .toSorted(timelineOrder),
    documents: [...ids].toSorted().map((document_id) => ({
      document_id,
      source_url: sourceUrl(`eli/dl/doc/${document_id}`),
    })),
  };
}
/**
 * Elements that open and close a paragraph of speech text: the text-bearing `p`, `heading`,
 * `subheading`, `narrative` and `summary`, the `from` speaker line, and the structural containers
 * around them. Every other element is inline: its markup is dropped and its text kept.
 */
const paragraphElements = new Set([
  'p',
  'heading',
  'subheading',
  'narrative',
  'summary',
  'from',
  'oralStatements',
  'writtenStatements',
  'speech',
  'question',
  'answer',
  'blockContainer',
  'communication',
]);
const xmlEntities = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);
/** XML 1.0 `Char`: the code points a numeric character reference may name. */
function xmlChar(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}
/**
 * Decodes the five XML entities and numeric references in one left-to-right pass, looking at most
 * 32 characters ahead for `;`. An unknown name or a reference outside `Char` stays literal.
 */
function decodeXml(value: string): string {
  let decoded = '';
  let copied = 0;
  for (let at = value.indexOf('&'); at !== -1; at = value.indexOf('&', at + 1)) {
    const end = value.slice(at + 1, at + 34).indexOf(';');
    if (end === -1) continue;
    const name = value.slice(at + 1, at + 1 + end);
    let character = xmlEntities.get(name);
    const numeric = /^#(?:x([0-9a-fA-F]{1,6})|(\d{1,7}))$/.exec(name);
    if (numeric) {
      const code = numeric[1] === undefined ? Number(numeric[2]) : Number.parseInt(numeric[1], 16);
      if (xmlChar(code)) character = String.fromCodePoint(code);
    }
    if (character === undefined) continue;
    decoded += value.slice(copied, at) + character;
    copied = at + end + 2;
    at = copied - 1;
  }
  return decoded + value.slice(copied);
}
function xmlSpace(value: string, at: number): boolean {
  const code = value.charCodeAt(at);
  return code === 0x20 || code === 0x9 || code === 0xa || code === 0xd;
}
/** Collapses each run of XML whitespace to one space and trims both ends; no-break spaces stay. */
function collapseSpace(value: string): string {
  const words: string[] = [];
  let start = -1;
  for (let at = 0; at <= value.length; at++) {
    if (at < value.length && !xmlSpace(value, at)) {
      if (start === -1) start = at;
    } else if (start !== -1) {
      words.push(value.slice(start, at));
      start = -1;
    }
  }
  return words.join(' ');
}
interface Tag {
  closing: boolean;
  empty: boolean;
  /** Index after the tag's `>`. */
  end: number;
  language?: string;
  name: string;
}
/**
 * Reads the start or end tag at `lt` in one forward pass, honouring quoted attribute values.
 * `'text'` means no element name follows the `<`, which is then text; `undefined` means the tag
 * never closes.
 */
function readTag(xml: string, lt: number): Tag | 'text' | undefined {
  let at = lt + 1;
  const closing = xml[at] === '/';
  if (closing) at++;
  const nameStart = at;
  while (at < xml.length && !xmlSpace(xml, at) && xml[at] !== '/' && xml[at] !== '>') at++;
  if (at === nameStart) return 'text';
  const name = xml.slice(nameStart, at);
  let language: string | undefined;
  while (at < xml.length) {
    const char = xml[at];
    if (char === '>')
      return { name, closing, empty: false, end: at + 1, ...field('language', language) };
    if (char === '/' && xml[at + 1] === '>')
      return { name, closing, empty: true, end: at + 2, ...field('language', language) };
    if (char === '/' || xmlSpace(xml, at)) {
      at++;
      continue;
    }
    const attributeStart = at;
    while (
      at < xml.length &&
      !xmlSpace(xml, at) &&
      xml[at] !== '=' &&
      xml[at] !== '>' &&
      xml[at] !== '/'
    )
      at++;
    const attribute = xml.slice(attributeStart, at);
    while (at < xml.length && xmlSpace(xml, at)) at++;
    if (xml[at] !== '=') continue;
    at++;
    while (at < xml.length && xmlSpace(xml, at)) at++;
    const quote = xml[at] === '"' || xml[at] === "'" ? xml[at] : undefined;
    const valueStart = quote === undefined ? at : at + 1;
    at = valueStart;
    while (
      at < xml.length &&
      (quote === undefined ? !xmlSpace(xml, at) && xml[at] !== '>' : xml[at] !== quote)
    )
      at++;
    if (quote !== undefined && at === xml.length) return undefined;
    const value = xml.slice(valueStart, at);
    if (quote !== undefined) at++;
    if (attribute === 'xml:lang') language ??= decodeXml(value);
  }
  return undefined;
}
/** Plain text of a speech fragment, its first speaker line, and its `xml:lang` tags. */
interface FragmentText {
  /** Every distinct `xml:lang` value, verbatim, in document order. */
  language_tags: string[];
  /** The first `<from>` text, whitespace-collapsed; absent when empty or unpublished. */
  speaker?: string;
  /** Paragraphs in document order joined by blank lines. */
  text: string;
}
/**
 * Reads Parliament's verbatim-report XML in one stack-based pass. Paragraph elements become
 * paragraphs with whitespace runs collapsed, entities decoded in one pass, comments, processing
 * instructions and declarations dropped, and CDATA kept verbatim; inline markup such as per-word
 * `<time>` drops and keeps its text. A later `<from>` reads as a paragraph. Malformed input keeps
 * its text: an unclosed tag, comment or attribute value turns the rest into text, an unmatched
 * end tag is ignored, and an end tag closes every element opened inside its own.
 */
export function fragmentText(xml: string): FragmentText {
  const paragraphs: string[] = [];
  const speakerParts: string[] = [];
  const languageTags = new Set<string>();
  const open: string[] = [];
  const openCounts = new Map<string, number>();
  let pieces: string[] = [];
  let speakerRead = false;
  /** Stack depth of the first `<from>` while its text is read as the speaker line. */
  let speakerDepth: number | undefined;
  const flush = () => {
    const paragraph = collapseSpace(pieces.join(''));
    if (paragraph) paragraphs.push(paragraph);
    pieces = [];
  };
  const text = (value: string) => {
    if (value) (speakerDepth === undefined ? pieces : speakerParts).push(value);
  };
  let at = 0;
  while (at < xml.length) {
    const lt = xml.indexOf('<', at);
    if (lt === -1) {
      text(decodeXml(xml.slice(at)));
      break;
    }
    text(decodeXml(xml.slice(at, lt)));
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      text(xml.slice(lt + 9, end === -1 ? xml.length : end));
      at = end === -1 ? xml.length : end + 3;
      continue;
    }
    const [opener, closer] = xml.startsWith('<!--', lt)
      ? ['<!--', '-->']
      : xml.startsWith('<?', lt)
        ? ['<?', '?>']
        : xml.startsWith('<!', lt)
          ? ['<!', '>']
          : [];
    if (opener !== undefined && closer !== undefined) {
      const end = xml.indexOf(closer, lt + opener.length);
      if (end === -1) {
        text(decodeXml(xml.slice(lt)));
        break;
      }
      at = end + closer.length;
      continue;
    }
    const tag = readTag(xml, lt);
    if (tag === undefined) {
      text(decodeXml(xml.slice(lt)));
      break;
    }
    if (tag === 'text') {
      text('<');
      at = lt + 1;
      continue;
    }
    at = tag.end;
    if (tag.language !== undefined) languageTags.add(tag.language);
    const paragraph = paragraphElements.has(tag.name);
    if (tag.closing) {
      if (!openCounts.get(tag.name)) continue;
      let closed: string | undefined;
      do {
        closed = open.pop();
        if (closed === undefined) break;
        openCounts.set(closed, (openCounts.get(closed) ?? 1) - 1);
        if (open.length === speakerDepth) speakerDepth = undefined;
      } while (closed !== tag.name);
      if (paragraph) flush();
      continue;
    }
    if (paragraph) flush();
    if (tag.empty) continue;
    if (tag.name === 'from' && !speakerRead) {
      speakerRead = true;
      speakerDepth = open.length;
    }
    open.push(tag.name);
    openCounts.set(tag.name, (openCounts.get(tag.name) ?? 0) + 1);
  }
  flush();
  return {
    text: paragraphs.join('\n\n'),
    language_tags: [...languageTags],
    ...field('speaker', collapseSpace(speakerParts.join('')) || undefined),
  };
}
/**
 * Activity metadata and source-document references. With `text`, adds the spoken text, speaker
 * line and language tags of the recording fragments published in `language`, and reads the title
 * in that language only: no fallback, since the request narrows both to it.
 */
export function normalizeSpeech(
  raw: RawSpeech,
  language: string,
  notices: string[],
  { text = false }: { text?: boolean } = {},
) {
  const recordings = toArray(raw.recorded_in_a_realization_of).flatMap((recording) =>
    typeof recording === 'string' ? [] : [recording],
  );
  const fragments = recordings.flatMap(
    (recording) => recording['api:xmlFragment']?.[language] ?? [],
  );
  const spoken = text && fragments.length > 0 ? fragmentText(fragments.join('')) : undefined;
  const label = raw.activity_label?.[language];
  const speech_id = activityId(raw);
  return {
    speech_id,
    ...field('date', raw.activity_date),
    ...field('start_time', raw.activity_start_date),
    ...field('end_time', raw.activity_end_date),
    ...field(
      'title',
      text
        ? label === undefined
          ? undefined
          : { value: label, language }
        : localized(raw.activity_label, language, notices),
    ),
    ...valueFields('activity_type', raw.had_activity_type),
    participants: toArray(raw.had_participation).map((part) => ({
      person_ids: linkedIds(part.had_participant_person, 'person', part.id, notices),
      ...valueFields('role', part.participation_role),
    })),
    document_ids: linkedIds(raw.recorded_in_a_realization_of, 'document', speech_id, notices),
    parent_event_ids: linkedIds(raw.inverse_consists_of, 'activity', speech_id, notices),
    parent_document_ids: [
      ...new Set(
        recordings.flatMap((recording) =>
          linkedIds(recording.is_part_of, 'document', speech_id, notices),
        ),
      ),
    ],
    original_languages: recordings.flatMap((recording) =>
      originalLanguages(recording.originalLanguage),
    ),
    ...(spoken && {
      ...field('speaker', spoken.speaker),
      language_tags: spoken.language_tags,
      text: { value: spoken.text, language },
    }),
    source_url: sourceUrl(raw.id),
  };
}
/** Recorded and intended positions are distinct keys. */
export const voterPositions = [
  'favor',
  'against',
  'abstention',
  'intended_favor',
  'intended_against',
  'intended_abstention',
] as const;
/** Accepted voter selector. */
export type VoterPosition = (typeof voterPositions)[number];
/**
 * A voter entry naming no person: `person/`, or its public URI, with nothing after it. Some early
 * decisions (MTG-PL-2019-01-14-DEC-100087) publish only such entries beside their tallies.
 */
function unnamedVoter(id: string): boolean {
  const trimmed = id.trim();
  return trimmed === nounPrefixes.person || trimmed === `${publicOrigin}${nounPrefixes.person}`;
}
/**
 * The notice a page carries when one of `positions` of `raw` holds a voter entry naming no person;
 * worded to hold for every decision on the page.
 */
export function unnamedVotersNotice(
  raw: RawDecision,
  positions: readonly VoterPosition[] = voterPositions,
): string | undefined {
  return positions.some((position) => raw[`had_voter_${position}`]?.some(unnamedVoter))
    ? 'Parliament publishes voter entries that name no person (person/ with no identifier) on some decisions; they are left out of voters, voter_counts and mep_position, and favor, against and abstention keep the published tallies.'
    : undefined;
}
/** Retains unavailable arrays separately from published empty arrays; entries naming no person drop out. */
export function decisionVoters(
  raw: RawDecision,
  position: VoterPosition,
  notices: string[],
): string[] | undefined {
  const voters = raw[`had_voter_${position}`];
  if (voters === undefined) return undefined;
  return linkedIds(
    voters.filter((voter) => !unnamedVoter(voter)),
    'person',
    activityId(raw),
    notices,
  );
}
/** The positions a breakdown tallies; intended corrections stay out. */
const recordedPositions = ['favor', 'against', 'abstention'] as const;
type RecordedPosition = (typeof recordedPositions)[number];
type Tally = Record<RecordedPosition, number>;
/** Named voters of each recorded position. */
export type RecordedVoters = Record<RecordedPosition, string[]>;
/** Named recorded voters, or undefined unless all three recorded arrays are published. */
export function recordedVoters(raw: RawDecision, notices: string[]): RecordedVoters | undefined {
  const [favor, against, abstention] = recordedPositions.map((position) =>
    decisionVoters(raw, position, notices),
  );
  return favor && against && abstention ? { favor, against, abstention } : undefined;
}
/** One row per roster value, by voters descending, then value; the row without a value last. */
function tallyRows<K extends string>(key: K, tallies: Map<string | undefined, Tally>) {
  return [...tallies]
    .sort(
      ([a, x], [b, y]) =>
        Number(a === undefined) - Number(b === undefined) ||
        tallyTotal(y) - tallyTotal(x) ||
        compareText(a ?? '', b ?? ''),
    )
    .map(([value, tally]) => ({ ...field(key, value), ...tally }));
}
function tallyTotal(tally: Tally): number {
  return tally.favor + tally.against + tally.abstention;
}
function compareDimension(a: string | undefined, b: string | undefined): number {
  return Number(a === undefined) - Number(b === undefined) || compareText(a ?? '', b ?? '');
}
/**
 * The group label and alpha-2 country a voter is counted under; an absent value counts in that
 * table's row without a value.
 */
export interface VoterPlacement {
  country?: string | undefined;
  political_group?: string | undefined;
}
/** Index the sitting-date roster by canonical voter identity. */
export function voterRosterPlacements(roster: readonly RawMep[]): Map<string, VoterPlacement> {
  return new Map(
    roster.map((row) => [
      canonicalId(row.identifier ?? row.id, 'person'),
      {
        political_group: row['api:political-group'],
        country: row['api:country-of-representation'],
      },
    ]),
  );
}
/**
 * Recorded voters tallied by the group and the country their roster row publishes, or for voters
 * the roster lacks, the placement `records` holds from their member records. Voters in neither are
 * counted in no row. Both lists hold each voter once, in first-recorded order.
 */
export function voterBreakdown(
  voters: RecordedVoters,
  members: ReadonlyMap<string, VoterPlacement>,
  records: ReadonlyMap<string, VoterPlacement>,
  groupCountries: boolean,
) {
  const groups = new Map<string | undefined, Tally>();
  const countries = new Map<string | undefined, Tally>();
  const pairs = groupCountries
    ? new Map<string | undefined, Map<string | undefined, Tally>>()
    : undefined;
  const count = (
    tallies: Map<string | undefined, Tally>,
    value: string | undefined,
    position: RecordedPosition,
  ) => {
    const tally = tallies.get(value) ?? { favor: 0, against: 0, abstention: 0 };
    tally[position]++;
    tallies.set(value, tally);
  };
  const fromRecords = new Set<string>();
  const unmatched = new Set<string>();
  for (const position of recordedPositions)
    for (const id of voters[position]) {
      const seated = members.get(id);
      const placement = seated ?? records.get(id);
      if (placement === undefined) {
        unmatched.add(id);
        continue;
      }
      if (seated === undefined) fromRecords.add(id);
      count(groups, placement.political_group, position);
      count(countries, placement.country, position);
      if (pairs) {
        let byCountry = pairs.get(placement.political_group);
        if (byCountry === undefined) {
          byCountry = new Map();
          pairs.set(placement.political_group, byCountry);
        }
        count(byCountry, placement.country, position);
      }
    }
  const joint =
    pairs &&
    [...pairs]
      .flatMap(([group, byCountry]) =>
        [...byCountry].map(([country, tally]) => ({ group, country, tally })),
      )
      .sort(
        (a, b) =>
          tallyTotal(b.tally) - tallyTotal(a.tally) ||
          compareDimension(a.group, b.group) ||
          compareDimension(a.country, b.country),
      )
      .map(({ group, country, tally }) => ({
        ...field('political_group', group),
        ...field('country', country),
        ...tally,
      }));
  return {
    political_groups: tallyRows('political_group', groups),
    countries: tallyRows('country', countries),
    ...field('group_countries', joint),
    member_record_mep_ids: [...fromRecords],
    unmatched_mep_ids: [...unmatched],
  };
}
/** Whether a membership interval, both ends inclusive and an open end running on, includes `date`. */
export function intervalIncludes(
  start: string | undefined,
  end: string | undefined,
  date: string,
): boolean {
  return start !== undefined && start <= date && (end === undefined || date <= end);
}
const membershipDates = { start: z.string(), end: z.string().optional() };
/** Validates retained affiliation intervals when reopening the owned cache payload. */
export const memberRecordIntervalsSchema = z.array(
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('group'), ...membershipDates, organization: z.string().optional() }),
    z.object({ kind: z.literal('mandate'), ...membershipDates, countries: z.array(z.string()) }),
  ]),
);
type AffiliationInterval = z.infer<typeof memberRecordIntervalsSchema>[number];

/** Keeps only dated membership fields used for fallback placement across sitting dates. */
export function memberRecordIntervals(raw: RawMep): AffiliationInterval[] {
  const code = (published: string | undefined) => published?.slice(published.lastIndexOf('/') + 1);
  const intervals: AffiliationInterval[] = [];
  for (const membership of raw.hasMembership ?? []) {
    const start = membership.memberDuring?.startDate;
    if (start === undefined) continue;
    const end = membership.memberDuring?.endDate;
    if (code(membership.membershipClassification) === 'EU_POLITICAL_GROUP')
      intervals.push({ kind: 'group', start, end, organization: membership.organization });
    if (code(membership.role) === 'MEMBER_PARLIAMENT')
      intervals.push({ kind: 'mandate', start, end, countries: references(membership.represents) });
  }
  return intervals;
}

/** Selects each unique affiliation value on the sitting date, both interval ends inclusive. */
export function memberRecordAffiliation(
  intervals: readonly AffiliationInterval[],
  date: string,
): { group?: string; represents?: string } {
  const groups = new Set<string | undefined>();
  const countries = new Set<string>();
  for (const interval of intervals) {
    if (!intervalIncludes(interval.start, interval.end, date)) continue;
    if (interval.kind === 'group') groups.add(interval.organization);
    else for (const country of interval.countries) countries.add(country);
  }
  return {
    ...field('group', groups.size === 1 ? groups.values().next().value : undefined),
    ...field('represents', countries.size === 1 ? countries.values().next().value : undefined),
  };
}
/** Compact whole-decision catalogue row. */
export function normalizeDecisionSummary(
  raw: RawDecision,
  language = 'en',
  notices: string[] = [],
  mepId?: string,
) {
  const unnamed = unnamedVotersNotice(raw);
  if (unnamed !== undefined) notices.push(unnamed);
  const decision_id = activityId(raw);
  const summary = {
    decision_id,
    ...field('label', localized(raw.activity_label, language, notices)),
    document_ids: linkedIds(raw.decided_on_a_realization_of, 'document', decision_id, notices),
    recording_document_ids: linkedIds(
      raw.recorded_in_a_realization_of,
      'document',
      decision_id,
      notices,
    ),
    partial_document_ids: linkedIds(
      raw.decided_on_a_part_of_a_realization_of,
      'document',
      decision_id,
      notices,
    ),
    vote_item_ids: linkedIds(raw.inverse_consists_of, 'activity', decision_id, notices),
    ...field('date', raw.activity_date),
    ...field('start_time', raw.activity_start_date),
    ...field('order', raw.activity_order),
    ...field('method', raw.decision_method),
    ...field('outcome', raw.decision_outcome),
    ...field('attendees', raw.number_of_attendees),
    ...field('favor', raw.number_of_votes_favor),
    ...field('against', raw.number_of_votes_against),
    ...field('abstention', raw.number_of_votes_abstention),
  };
  const votersByPosition = new Map(
    voterPositions.map((position) => [position, decisionVoters(raw, position, notices)] as const),
  );
  return {
    ...summary,
    voter_counts: voterPositions.flatMap((position) => {
      const voters = votersByPosition.get(position);
      return voters === undefined ? [] : [{ position, count: voters.length }];
    }),
    source_url: sourceUrl(raw.id),
    ...(mepId !== undefined && {
      mep_position: {
        recorded: memberPositions(votersByPosition, mepId, false),
        intended: memberPositions(votersByPosition, mepId, true),
      },
    }),
  };
}
/** Compact decision row. */
export type DecisionSummary = ReturnType<typeof normalizeDecisionSummary>;
/** Rich single decision; all selected text remains whole. */
export function normalizeDecision(
  raw: RawDecision,
  language: string,
  notices: string[],
  mepId?: string,
) {
  return {
    ...normalizeDecisionSummary(raw, language, notices, mepId),
    ...field('reference_text', localized(raw.referenceText, language, notices)),
    ...field('comment', localized(raw.comment, language, notices)),
  };
}
/**
 * One sitting vote item. `decision_count` counts its published decision links and stays absent,
 * never 0, where the item publishes none (sittings before 2024).
 */
export function normalizeVoteItem(raw: RawVoteItem, language: string, notices: string[]) {
  const vote_item_id = activityId(raw);
  return {
    vote_item_id,
    ...field('label', localized(raw.activity_label, language, notices)),
    document_ids: linkedIds(raw.based_on_a_realization_of, 'document', vote_item_id, notices),
    procedure_ids: procedureIds(raw.inverse_consists_of, vote_item_id, notices),
    recording_document_ids: linkedIds(
      raw.recorded_in_a_realization_of,
      'document',
      vote_item_id,
      notices,
    ),
    ...field(
      'decision_count',
      raw.consists_of === undefined ? undefined : references(raw.consists_of).length,
    ),
    source_url: sourceUrl(raw.id),
  };
}
/** Public URIs of the vote items a record's embedded sitting lists; empty when it embeds none. */
export function listedVoteItems(raw: RawVoteItem, sittingId: string): string[] {
  const sitting = sourceUrl(`eli/dl/event/${sittingId}`);
  return toArray(raw.inverse_consists_of).flatMap((parent) =>
    typeof parent !== 'string' && sourceUrl(parent.id) === sitting
      ? references(parent.consists_of).map(sourceUrl)
      : [],
  );
}
/**
 * One sitting agenda item. `start_time` is the start of the time slot listing the item, absent
 * when no slot lists it; procedures are the `eli/dl/proc/` entries of `inverse_was_scheduled_in`.
 */
export function normalizeAgendaItem(
  raw: RawAgendaRecord,
  startTime: string | undefined,
  language: string,
  notices: string[],
) {
  const agenda_item_id = activityId(raw);
  return {
    agenda_item_id,
    ...valueFields('activity_type', raw.had_activity_type),
    ...field('label', localized(raw.activity_label, language, notices)),
    ...field('heading', localized(raw.headingLabel, language, notices)),
    ...field('order', raw.activity_order),
    ...field('start_time', startTime),
    procedure_ids: procedureIds(raw.inverse_was_scheduled_in, agenda_item_id, notices),
    document_ids: linkedIds(raw.based_on_a_realization_of, 'document', agenda_item_id, notices),
    source_url: sourceUrl(raw.id),
  };
}
/** Public URIs of the agenda items a `MEETING_PART` time slot lists. */
export function slotAgendaItems(raw: RawAgendaRecord): string[] {
  return references(raw.consists_of).map(sourceUrl);
}
function memberPositions(
  votersByPosition: ReadonlyMap<VoterPosition, string[] | undefined>,
  memberId: string,
  intended: boolean,
) {
  const published = recordedPositions.map((position) => ({
    position,
    voters: votersByPosition.get(intended ? `intended_${position}` : position),
  }));
  const unavailable_positions = published
    .filter(({ voters }) => voters === undefined)
    .map(({ position }) => position);
  return {
    positions: published
      .filter(({ voters }) => voters?.includes(memberId))
      .map(({ position }) => position),
    unavailable_positions,
    availability:
      unavailable_positions.length === 0
        ? ('published' as const)
        : unavailable_positions.length === recordedPositions.length
          ? ('unavailable' as const)
          : ('partial' as const),
  };
}
/** Non-decomposing Latin letters folded to common ASCII spellings in name and label matching. */
export const rosterNameFolds = Object.entries({
  ł: 'l',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  þ: 'th',
  ı: 'i',
  ħ: 'h',
});

/** NFKD decomposition, combining-mark removal, lowercasing, and non-decomposing Latin folds. */
function foldLatin(value: string): string {
  let folded = value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  for (const [letter, spelling] of rosterNameFolds) folded = folded.replaceAll(letter, spelling);
  return folded;
}

/** Normalize roster name tokens, including common ASCII spellings of letters that survive NFKD. */
export function normalizeName(value: string): string {
  return foldLatin(value).replace(/[^\p{L}\p{N}\s]/gu, ' ');
}

/**
 * Literal label selection folds case, diacritics, non-decomposing Latin letters, typographic
 * apostrophes/quotes, Unicode dash punctuation and repeated whitespace while keeping punctuation
 * and digits literal.
 */
export function normalizeLabel(value: string): string {
  return foldLatin(value)
    .replace(/[\u2018-\u201B\u02BC]/g, "'")
    .replace(/[\u201C-\u201F]/g, '"')
    .replace(/[\p{Dash_Punctuation}\u2212]/gu, '-')
    .replace(/\s+/gu, ' ')
    .trim();
}
/** Results Parliament exposes to one speech, adopted-text, MEP declaration or unfiltered procedure search. */
export const searchResultWindow = 10_000;
/**
 * Acquisition bounds; MAX_SAFE_INTEGER is only the representable local page position bound.
 * `strictMaximum`, where present, is the largest limit EUPARL_CLAMP_LIMITS=false accepts for the
 * collection, normalized to `maximum` with a notice.
 */
export const pageCaps = {
  // The whole window an unfiltered listing exposes, read in one request.
  procedures: { maximum: searchResultWindow, noun: 'procedures' },
  local_procedures: { maximum: Number.MAX_SAFE_INTEGER, noun: 'process_type procedures' },
  // One cold 10000-row request stays within 60% of the operation deadline (docs/design.md).
  questions: { maximum: 10_000, noun: 'questions' },
  documents: { maximum: 10_000, noun: 'documents' },
  // A titled adopted-text page reads 12 to 20 times the bytes of a view=list page (docs/design.md);
  // strict mode still accepts limits up to the search window, the page bound before titled rows.
  adopted_documents: {
    maximum: 100,
    noun: 'adopted texts',
    strictMaximum: searchResultWindow,
  },
  keyword_documents: {
    maximum: 100,
    noun: 'keyword adopted texts',
    strictMaximum: searchResultWindow,
  },
  // Each call reads aligned 100-row pages; strict mode keeps the search window as its bound.
  declarations: { maximum: 100, noun: 'MEP declarations', strictMaximum: searchResultWindow },
  // Five aligned 100-row requests, like one 1000-row keyword read, fit 60% of the operation
  // deadline at a slow page time (docs/design.md); strict mode still accepts the search window.
  speeches: { maximum: 400, noun: 'speeches', strictMaximum: searchResultWindow },
  keyword_speeches: { maximum: 1000, noun: 'keyword speeches' },
  text_speeches: { maximum: 100, noun: 'speeches with text' },
  meps: { maximum: Number.MAX_SAFE_INTEGER, noun: 'MEPs' },
  memberships: { maximum: Number.MAX_SAFE_INTEGER, noun: 'memberships' },
  procedure_sections: { maximum: Number.MAX_SAFE_INTEGER, noun: 'procedure section entries' },
  voters: { maximum: Number.MAX_SAFE_INTEGER, noun: 'voters' },
  sittings: { maximum: 1000, noun: 'sittings' },
  decisions: { maximum: Number.MAX_SAFE_INTEGER, noun: 'decisions' },
  vote_items: { maximum: Number.MAX_SAFE_INTEGER, noun: 'vote items' },
  agenda_items: { maximum: Number.MAX_SAFE_INTEGER, noun: 'agenda items' },
  reference: { maximum: 1000, noun: 'reference entries' },
  static_reference: { maximum: Number.MAX_SAFE_INTEGER, noun: 'static reference entries' },
  organizations: { maximum: 20, noun: 'organization lookups' },
} as const;
/** A paged collection with its own cap. */
export type PagedCollection = keyof typeof pageCaps;
/** Effective whole-item position after defaults, the collection cap and any search window. */
export interface PageWindow {
  limit: number;
  offset: number;
  snapshot?: string;
}
/**
 * Requested position with the default 20 and the collection cap applied. Inside an upstream
 * result window, the limit also narrows to the results left before it; an offset at or past the
 * window is left for the caller to reject.
 */
export function pageWindow(
  input: Paging,
  collection: PagedCollection,
  resultWindow?: number,
): { offset: number; limit: number } {
  const offset = input.offset ?? 0;
  const limit = Math.min(input.limit ?? 20, pageCaps[collection].maximum);
  return {
    offset,
    limit:
      resultWindow !== undefined && offset < resultWindow
        ? Math.min(limit, resultWindow - offset)
        : limit,
  };
}
/**
 * Local snapshots include normalized scope and every returned field before slicing. A supplied
 * snapshot must match; whether continuation requires one is the caller's contract, checked before
 * the collection is acquired. Every requested item is retained regardless of rendered size.
 */
export function localPage<T>(
  items: T[],
  input: PageWindow,
  scope: unknown,
): { items: T[]; page: Page; total: number } {
  const { offset, limit } = input;
  const snapshot = createHash('sha256').update(JSON.stringify({ scope, items })).digest('hex');
  if (input.snapshot !== undefined && input.snapshot !== snapshot)
    throw conflict('The complete collection changed. Restart at offset 0 without snapshot.', {
      reason: 'snapshot_changed',
    });
  const selected = items.slice(offset, offset + limit);
  return {
    items: selected,
    total: items.length,
    page: { ...upstreamPage(selected.length, input, items.length), snapshot },
  };
}
/** Preserve uncertain totals and omit inaccessible continuation at an upstream result window. */
export function upstreamPage(
  returned: number,
  input: PageWindow,
  total?: number,
  resultWindow?: number,
): Page {
  const { offset, limit } = input;
  const exactTotal =
    resultWindow !== undefined && total !== undefined && total >= resultWindow ? undefined : total;
  const atWindow =
    resultWindow !== undefined && offset + returned >= resultWindow && exactTotal === undefined;
  const has_more =
    atWindow || (exactTotal === undefined ? returned === limit : offset + returned < exactTotal);
  return {
    offset,
    limit,
    returned,
    has_more,
    ...(has_more && !atWindow && { next_offset: offset + returned }),
  };
}
