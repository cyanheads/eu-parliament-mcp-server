/**
 * @fileoverview Edge schemas for verified Parliament JSON-LD nouns.
 * @module services/eu-parliament/eu-parliament-schemas
 */
import { z } from 'zod';

/** Published language maps are source text, never translated. */
const localizedSchema = z.record(z.string(), z.string());
/**
 * A literal Parliament publishes as a string or as an array of several values, an RDF set whose
 * order carries no meaning: a document's file date and size, its same-language titles, the
 * activity types of some minutes items, and the roles of a participation holding two nominations.
 */
const multiValuedLiteralSchema = z.union([z.string(), z.tuple([z.string()], z.string())]);
/** A document title map whose languages may each publish several titles. */
export const multiValuedLocalizedSchema = z.record(z.string(), multiValuedLiteralSchema);
/**
 * `had_activity_type`: one type, or on 2022–2024 minutes items several (`PLENARY_VOTE` and
 * `PLENARY_ACTIVITY` on a vote item), which a procedure and the sitting's minutes route list in
 * opposite orders. Every reader accepts both forms.
 */
const activityTypeSchema = multiValuedLiteralSchema.optional();
const referenceSchema = z.union([z.string(), z.object({ id: z.string() })]);
const referencesSchema = z.union([referenceSchema, z.array(referenceSchema)]).optional();
/**
 * An activity date that is not a plain xsd:date compacts to the prefixed key as a typed literal:
 * 2014–2019 sittings publish xsd:dateTime local midnight (`2019-07-02T00:00:00+02:00`).
 */
const activityDateFields = {
  activity_date: z.string().optional(),
  'eli-dl:activity_date': z.object({ '@value': z.string().regex(/^\d{4}-\d{2}-\d{2}/) }).optional(),
};
type ActivityDated = z.infer<z.ZodObject<typeof activityDateFields>>;
/**
 * Folds the typed literal into `activity_date` as its calendar day as written (never the UTC
 * day), the form later years publish, so readers see one key.
 */
function foldActivityDate<T extends ActivityDated>(raw: T): Omit<T, 'eli-dl:activity_date'> {
  const { 'eli-dl:activity_date': typed, ...rest } = raw;
  const date = raw.activity_date ?? typed?.['@value'].slice(0, 10);
  return date === undefined ? rest : { ...rest, activity_date: date };
}
/**
 * Participation may be a singleton object on speech records. A role is one string or several: a
 * shadow-rapporteur participation ID names no committee, so two nominations of one member on one
 * date publish as one participation with both roles (2025-0210-NMSR-58766-2025-01-16).
 */
const participationSchema = z
  .object({
    id: z.string(),
    had_participant_person: referencesSchema,
    had_participant_organization: referencesSchema,
    participation_role: multiValuedLiteralSchema.optional(),
    ...activityDateFields,
    occured_at_stage: z.string().optional(),
    politicalGroup: z.string().optional(),
    participation_in_name_of: z.string().optional(),
    parliamentary_term: z.string().optional(),
  })
  .transform(foldActivityDate);
const participationsSchema = z
  .union([participationSchema, z.array(participationSchema)])
  .optional();
/**
 * Source files are linked rather than fetched. A manifestation exemplified by two files, or one
 * file reissued, publishes several issue dates and sizes that name no file.
 */
const manifestationSchema = z.object({
  id: z.string(),
  is_exemplified_by: referencesSchema,
  media_type: z.string().optional(),
  issued: multiValuedLiteralSchema.optional(),
  byteSize: multiValuedLiteralSchema.optional(),
});
/** Every manifestation in the selected published language is preserved. */
const expressionSchema = z.object({
  id: z.string(),
  language: z.string().optional(),
  title: multiValuedLocalizedSchema.optional(),
  title_alternative: multiValuedLocalizedSchema.optional(),
  is_embodied_by: z.array(manifestationSchema).optional(),
});
const documentFields = {
  id: z.string(),
  identifier: z.string().optional(),
  label: z.string().optional(),
  work_type: z.string().optional(),
  title_dcterms: multiValuedLocalizedSchema.optional(),
  document_date: z.string().optional(),
  parliamentary_term: z.string().optional(),
  creator: referencesSchema,
  is_part_of: referencesSchema,
  is_realized_by: z.array(expressionSchema).optional(),
  refers_to: referencesSchema,
  is_about: referencesSchema,
  adopts: referencesSchema,
  based_on: referencesSchema,
  // A malformed correction link must not make the primary work unreadable.
  corrects: z.unknown().optional(),
  notation_publicRegister: z.string().optional(),
};
/** What an MEP declaration on awareness of conflicts of interest declares, on every route that serves it. */
const declarationFields = {
  awarenessOfConflict: z.boolean().optional(),
  conflictDescription: z.string().optional(),
};
/** Generic works include sparse speech subdivisions and embedded answers. */
export const documentSchema = z.object({ ...documentFields, ...declarationFields });
/**
 * Family record (`/adopted-texts|committee-documents|plenary-documents/{id}`) read only for the
 * relations the generic record lacks: procedures mixed with sitting events, and corrigenda.
 */
export const documentFamilySchema = z.object({
  id: z.string(),
  inverse_created_a_realization_of: referencesSchema,
  inverse_corrects: z.unknown().optional(),
});
/**
 * Adopted-text list row under `language={code}`: the summary identity plus title, date and the
 * family relation that view adds. Its expressions are never parsed: list rows can embed them as bare
 * expression IDs, a shape detail does not accept, and one such row would fail the whole page.
 */
export const adoptedTextRowSchema = z.object({
  id: z.string(),
  identifier: z.string().optional(),
  label: z.string().optional(),
  work_type: z.string().optional(),
  title_dcterms: multiValuedLocalizedSchema.optional(),
  document_date: z.string().optional(),
  inverse_created_a_realization_of: referencesSchema,
  inverse_corrects: z.unknown().optional(),
});
/**
 * The capacity a member declared in (`ForeseenCapacity`): a role, and the committee, procedure and
 * political group it was held in, each published only when it applies.
 */
const capacitySchema = z.object({
  capacityRole: z.string().optional(),
  capacityOrganization: z.string().optional(),
  capacityActivity: z.string().optional(),
  capacityActivityLabel: z.string().optional(),
  politicalGroup: z.string().optional(),
});
/** The declarant and the capacity of one participation, as the declaration routes publish it. */
const declarationParticipationSchema = z.object({
  had_participant_person: referencesSchema,
  inCapacityOf: capacitySchema.optional(),
});
/**
 * Participation, version links (`previousVersion` names the record a declaration replaces,
 * `inverse_previousVersion` the one replacing it), which the generic record lacks or publishes as
 * a bare participation ID.
 */
const declarationRelationFields = {
  workHadParticipation: z
    .union([declarationParticipationSchema, z.array(declarationParticipationSchema)])
    .optional(),
  previousVersion: referencesSchema,
  inverse_previousVersion: referencesSchema,
};
/**
 * `/meps-declarations` list row under `language={code}`: identity, the title in that language, the
 * declaration and its relations. Expressions are never parsed: a member files in one language, so
 * the row embeds that expression as a bare ID under any other.
 */
export const declarationRowSchema = z.object({
  id: z.string(),
  identifier: z.string().optional(),
  label: z.string().optional(),
  work_type: z.string().optional(),
  title_dcterms: multiValuedLocalizedSchema.optional(),
  document_date: z.string().optional(),
  refers_to: referencesSchema,
  ...declarationFields,
  ...declarationRelationFields,
});
/** `/meps-declarations/{id}`, read on document get only for the relations the generic record lacks. */
export const declarationFamilySchema = z.object({ id: z.string(), ...declarationRelationFields });
/** Language authority URIs (`…/authority/language/ITA`), singleton or array. */
const languagesSchema = z.union([z.string(), z.array(z.string())]).optional();
/** Only organization participants are read; a role is a string or, on term-8 records, an array. */
const questionParticipationSchema = z.object({
  had_participant_organization: referencesSchema,
  participation_role: z.union([z.string(), z.array(z.string())]).optional(),
});
/** Question detail embeds answer work records. */
export const questionSchema = z.object({
  ...documentFields,
  inverse_answers_to: z.array(z.union([z.string(), documentSchema])).optional(),
  workHadParticipation: z
    .union([questionParticipationSchema, z.array(questionParticipationSchema)])
    .optional(),
  originalLanguage: languagesSchema,
});
/** Event relationships vary by activity type. */
const eventSchema = z
  .object({
    id: z.string(),
    activity_id: z.string().optional(),
    ...activityDateFields,
    had_activity_type: activityTypeSchema,
    occured_at_stage: z.string().optional(),
    decided_on_a_realization_of: referencesSchema,
    based_on_a_realization_of: referencesSchema,
    recorded_in_a_realization_of: referencesSchema,
    created_a_realization_of: referencesSchema,
    documented_by_a_realization_of: referencesSchema,
    was_scheduled_in: referencesSchema,
  })
  .transform(foldActivityDate);
/** Procedure detail and sparse catalogue entries share one validated noun. */
export const procedureSchema = z.object({
  id: z.string(),
  process_id: z.string().optional(),
  label: z.string().optional(),
  process_type: z.string().optional(),
  process_title: localizedSchema.optional(),
  current_stage: z.string().optional(),
  consists_of: z.array(eventSchema).optional(),
  had_participation: participationsSchema,
  created_a_realization_of: referencesSchema,
});
/** Detail retains the agenda relation for the selected section to interpret. */
export const procedureDetailSchema = procedureSchema.extend({
  was_scheduled_in: z.unknown().optional(),
});
const procedureAgendaRecordSchema = z
  .object({
    id: z.string(),
    activity_id: z.string().optional(),
    ...activityDateFields,
    had_activity_type: activityTypeSchema,
    occured_at_stage: z.string().optional(),
    notation_agendaPoint: z.string().optional(),
    documented_by_a_realization_of: referencesSchema,
  })
  .transform(foldActivityDate);
const procedureAgendaEntrySchema = z
  .union([z.string(), procedureAgendaRecordSchema])
  .transform(
    (row): z.infer<typeof procedureAgendaRecordSchema> =>
      typeof row === 'string' ? { id: row } : row,
  );
/** Accepts a bare reference, an embedded row, or a list of either. */
export const procedureAgendaSchema = z
  .union([
    z.array(procedureAgendaEntrySchema),
    procedureAgendaEntrySchema.transform((row) => [row]),
  ])
  .optional();
/** The overview counts raw entries without interpreting any embedded metadata. */
export function procedureAgendaCount(relation: unknown): number {
  if (Array.isArray(relation)) return relation.length;
  return referenceSchema.safeParse(relation).success ? 1 : 0;
}
export type RawProcedureAgenda = NonNullable<z.infer<typeof procedureAgendaSchema>>;
/**
 * Memberships deliberately omit contact details. `represents` (MEMBER_PARLIAMENT rows only) names
 * the country authority URI the mandate represents, published as a one-element array.
 */
const membershipSchema = z.object({
  id: z.string(),
  organization: z.string().optional(),
  membershipClassification: z.string().optional(),
  role: z.string().optional(),
  memberDuring: z
    .object({ startDate: z.string().optional(), endDate: z.string().optional() })
    .optional(),
  represents: referencesSchema,
});
/**
 * Dated roster rows can publish their context as JSON null (no group on 2020-01-29 and
 * 2020-02-12 for one member); null reads as absent, like an omitted field.
 */
const rosterContextSchema = z
  .string()
  .nullish()
  .transform((value) => value ?? undefined);
/** Roster context is optional on historical term records. */
export const mepSchema = z.object({
  id: z.string(),
  identifier: z.string().optional(),
  label: z.string().optional(),
  givenName: z.string().optional(),
  familyName: z.string().optional(),
  sortLabel: z.string().optional(),
  'api:country-of-representation': rosterContextSchema,
  'api:political-group': rosterContextSchema,
  citizenship: z.string().optional(),
  placeOfBirth: z.string().optional(),
  hasMembership: z.array(membershipSchema).optional(),
});
const activityFields = {
  id: z.string(),
  activity_id: z.string().optional(),
  ...activityDateFields,
  activity_start_date: z.string().optional(),
  activity_end_date: z.string().optional(),
  activity_label: localizedSchema.optional(),
  had_activity_type: activityTypeSchema,
};
/**
 * A recording document names its original languages and the transcript item it is part of; with
 * `include-output=xml_fragment` it also embeds the spoken text as XML keyed by language.
 */
const recordingSchema = z.union([
  z.string(),
  z.object({
    id: z.string(),
    originalLanguage: languagesSchema,
    'api:xmlFragment': localizedSchema.optional(),
    is_part_of: referencesSchema,
  }),
]);
/**
 * Speech labels are not transcripts; spoken text arrives only in requested fragments.
 * `inverse_consists_of` names the parent minutes items, and on chair rows the sitting.
 */
export const speechSchema = z
  .object({
    ...activityFields,
    had_participation: participationsSchema,
    recorded_in_a_realization_of: z.union([recordingSchema, z.array(recordingSchema)]).optional(),
    inverse_consists_of: referencesSchema,
  })
  .transform(foldActivityDate);
/** Sitting discovery uses the source activity identity. */
export const sittingSchema = z.object(activityFields).transform(foldActivityDate);
/** Recorded and intended arrays remain separately optional. */
export const decisionSchema = z
  .object({
    ...activityFields,
    activity_order: z.string().optional(),
    decision_method: z.string().optional(),
    decision_outcome: z.string().optional(),
    number_of_attendees: z.number().optional(),
    number_of_votes_favor: z.number().optional(),
    number_of_votes_against: z.number().optional(),
    number_of_votes_abstention: z.number().optional(),
    had_voter_favor: z.array(z.string()).optional(),
    had_voter_against: z.array(z.string()).optional(),
    had_voter_abstention: z.array(z.string()).optional(),
    had_voter_intended_favor: z.array(z.string()).optional(),
    had_voter_intended_against: z.array(z.string()).optional(),
    had_voter_intended_abstention: z.array(z.string()).optional(),
    decided_on_a_realization_of: referencesSchema,
    decided_on_a_part_of_a_realization_of: referencesSchema,
    recorded_in_a_realization_of: referencesSchema,
    /** The vote item (a procedure's PLENARY_VOTE_RESULTS event) this decision belongs to. */
    inverse_consists_of: referencesSchema,
    referenceText: localizedSchema.optional(),
    comment: localizedSchema.optional(),
  })
  .transform(foldActivityDate);
/** The sitting or procedure a vote item belongs to, embedding its own vote-item list. */
const voteItemParentSchema = z.union([
  z.string(),
  z.object({ id: z.string(), consists_of: referencesSchema }),
]);
/**
 * One `/meetings/{id}/vote-results` record: a `PLENARY_VOTE_RESULTS` vote item, or one of the
 * roll-call, split and separate-vote requests published beside them. `consists_of` links an
 * item's decisions and is absent before 2024.
 */
export const voteItemSchema = z.object({
  id: z.string(),
  activity_id: z.string().optional(),
  activity_label: localizedSchema.optional(),
  had_activity_type: activityTypeSchema,
  based_on_a_realization_of: referencesSchema,
  recorded_in_a_realization_of: referencesSchema,
  consists_of: referencesSchema,
  inverse_consists_of: z.union([voteItemParentSchema, z.array(voteItemParentSchema)]).optional(),
});
/**
 * One `/meetings/{id}/foreseen-activities` record: an agenda item (`PLENARY_DEBATE`,
 * `PLENARY_VOTE`, `REQUEST_VOTE_URGENCY`) or a `MEETING_PART` time slot whose `consists_of` lists
 * its items. Not built on `activityFields`: some slots publish `activity_end_date` as an array of
 * times, which its string field would reject, failing the whole read; no end time is read.
 */
export const agendaRecordSchema = z.object({
  id: z.string(),
  activity_id: z.string().optional(),
  had_activity_type: activityTypeSchema,
  activity_label: localizedSchema.optional(),
  /** The heading of grouped items, such as Rule 150 debates and Rule 170 urgent-procedure votes. */
  headingLabel: localizedSchema.optional(),
  activity_order: z.string().optional(),
  activity_start_date: z.string().optional(),
  consists_of: referencesSchema,
  inverse_was_scheduled_in: referencesSchema,
  based_on_a_realization_of: referencesSchema,
});
/** Live reference bodies carry classification rather than filter-code guesses. */
export const bodySchema = z.object({
  id: z.string(),
  identifier: z.string().optional(),
  label: z.union([z.string(), localizedSchema]).optional(),
  classification: z.string().optional(),
  prefLabel: localizedSchema.optional(),
  temporal: z
    .object({ startDate: z.string().optional(), endDate: z.string().optional() })
    .optional(),
});

/** Parsed upstream record types. */
export type MultiValuedLocalized = z.infer<typeof multiValuedLocalizedSchema>;
export type RawDocument = z.infer<typeof documentSchema>;
export type RawAdoptedTextRow = z.infer<typeof adoptedTextRowSchema>;
export type RawDeclarationRow = z.infer<typeof declarationRowSchema>;
export type RawDeclarationFamily = z.infer<typeof declarationFamilySchema>;
export type RawDeclarationParticipation = z.infer<typeof declarationParticipationSchema>;
export type RawQuestion = z.infer<typeof questionSchema>;
export type RawProcedure = z.infer<typeof procedureSchema>;
export type RawMep = z.infer<typeof mepSchema>;
export type RawSpeech = z.infer<typeof speechSchema>;
export type RawDecision = z.infer<typeof decisionSchema>;
export type RawVoteItem = z.infer<typeof voteItemSchema>;
export type RawAgendaRecord = z.infer<typeof agendaRecordSchema>;
export type RawParticipation = z.infer<typeof participationSchema>;
export type RawBody = z.infer<typeof bodySchema>;
