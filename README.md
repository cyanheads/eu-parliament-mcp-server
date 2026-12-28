<div align="center">
  <h1>@cyanheads/eu-parliament-mcp-server</h1>
  <p><b>Track European Parliament procedures, MEPs, votes, documents, speeches, and questions via MCP. STDIO or Streamable HTTP.</b>
  <div>9 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.3.3-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/eu-parliament-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/eu-parliament-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/eu-parliament-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.5.0-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/eu-parliament-mcp-server/releases/latest/download/eu-parliament-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22eu-parliament-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Feu-parliament-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://eu-parliament.caseyjhand.com/mcp](https://eu-parliament.caseyjhand.com/mcp)

</div>

---

## Overview

European Parliament records from the [Open Data API](https://data.europarl.europa.eu/): discover legislative procedures, follow their evidence, find MEPs, inspect plenary decisions and voters, and retrieve document, speech, and question metadata. Runs as a stdio process, a local Streamable HTTP server, or the public hosted endpoint above. No API key is required.

### Tools

| Tool | Description |
|:---|:---|
| `euparl_list_reference` | Discover filter codes, identifier formats, coverage, committees, and political groups; resolve organization IDs |
| `euparl_list_procedures` | List procedure references by type |
| `euparl_get_procedure` | Read procedure identity, stage, events, participants, and document references |
| `euparl_search_documents` | Search adopted texts, list committee/plenary documents and MEP conflict-of-interest declarations, or retrieve any canonical document |
| `euparl_search_speeches` | Search ninth- or tenth-term speech activities and retrieve metadata, recording-document links, and on request the published text |
| `euparl_search_meps` | Find MEPs across a complete current, dated, or selected-term roster, by name or person ID |
| `euparl_get_mep` | Read member identity and published membership history |
| `euparl_get_plenary_votes` | Discover sittings, list a sitting's agenda items or vote items, inspect decisions with an optional tally by political group and country, and page recorded or intended voters |
| `euparl_list_questions` | List questions by year/type or retrieve a question and answer references |

### Agent skill

[`skills/eu-parliament-guide`](skills/eu-parliament-guide/SKILL.md) is served over MCP as `skill://eu-parliament-guide/SKILL.md` and ships in the npm package, Docker image, and `.mcpb` bundle. It covers identifier chains from procedure to vote and debate, the term calendar, choosing a file's final vote, reading MEP conflict-of-interest declarations on a file, a vote's tally by group and country and a voter's country and group on the vote date, and conclusions missing data cannot support.

## Capability reference

### `euparl_list_reference` <sub>tool</sub>

- Required `topic`: `committees`, `political_groups`, `organizations`, `procedure_types`, `document_types`, `question_types`, `activity_types`, `mep_filters`, `identifiers`, or `coverage`
- `committees` and `political_groups` page Parliament's corporate-body records, historical bodies included; their organization IDs are not filter codes. Published full names and dates are included when available
- `organizations` requires `organization_ids`: decimal IDs or the case-sensitive codes other tools return (`IMCO`, `S-D`, `ep-9`, `EU_PARLIAMENT`), bare, with an `org/` prefix, or as exact public organization URIs. A code in the wrong case is a `found: false` miss; labels such as `S&D` and EU authority URIs are rejected, and a question's `addressee_ids` do not resolve here (`COM` is the Communist and Allies Group; `EU_COMMISSION`, `EU_COUNCIL` and `HRVP` return no name). Results retain input order and duplicates with per-item `found`; repeat the same IDs with `page.next_offset` for continuation. At most 20 IDs are looked up per call; reference pages need no snapshot

---

### `euparl_list_procedures` <sub>tool</sub>

- Optional `process_type` from `euparl_list_reference`; no keyword, year, committee, or stage filter
- With `process_type`, every procedure of that type is read in one request and paged in `procedure_id` order; follow `page.next_offset`, optionally passing `page.snapshot` back to detect a changed set
- Without `process_type`, Parliament serves pages from two orderings, so pages can repeat or omit procedures; each page says so. One call with `limit` 10000 at offset 0 reads the 10,000-result window from one ordering
- Sparse rows carry `procedure_id`, source URL, and available reference/type; retrieve titles, stages, and participants with `euparl_get_procedure`

---

### `euparl_get_procedure` <sub>tool</sub>

- Required `procedure_id` accepts `YYYY-NNNN`, `YYYY/NNNN(TYPE)`, an optional letter suffix, the known path prefix, or the exact public procedure URI
- `section: "overview"` returns scalar metadata, collection counts and the latest dated event when published. `stage` is the reading reached and can persist after signature or publication. The sections `events`, `participants`, `documents`, and `agenda_items` page one collection using snapshots. Events and participants come in date order (undated last), documents in ID order. Use `agenda_items` to find a procedure’s scheduled plenary dates, debate or vote points, and agenda document IDs.
- Historical participant groups stay historical. A participation that publishes several roles carries them sorted in `role_values`, with `role` omitted. Follow document IDs with `euparl_search_documents` in get mode

---

### `euparl_search_documents` <sub>tool</sub>

- `mode: "search"` defaults to `source: "adopted_texts"`, the only family with `text` and sitting-date filters; `title` and `related_process_id` serve adopted texts and `mep_declarations`. With adopted texts, Parliament's `related_process_id` index can leave out texts a procedure links, or return none for a procedure that has some, and the result says so; `euparl_get_procedure` with `section: "documents"` is the complete `TA-` list. Adopted texts take `year` and `term`, `committee` takes `term`, `plenary` takes `year`, `mep_declarations` takes `year` and `term`. `work_type` codes are family-specific
- Adopted-text rows carry `title` (in the requested language only), `date`, `procedure_ids`, and any published `corrigenda` with document IDs and dates when available. A page holds at most 100 rows. Committee and plenary rows carry identity only
- `source: "mep_declarations"` lists MEP declarations on awareness of conflicts of interest. `person_id` (the forms `euparl_get_mep` takes) selects one declarant, and `awareness_of_conflict` keeps declarations of an awareness of a conflict (`true`) or those declaring none (`false`). `current_only: true` keeps the versions Parliament marks current, which can still include declarations a later one replaces (a notice counts them; they carry `superseded_by_ids`); the default keeps every version, and it is not combined with `awareness_of_conflict`. `title` matches the member, capacity, committee, and procedure a declaration title names; `text` and sitting dates are rejected, since Parliament's declaration text search misses most declarations its title search finds. `term` with `person_id` is rejected too, since Parliament matches no declaration for a member within a parliamentary term: narrow a member's declarations by `year`. Use `committee` (e.g. `IMCO` or `org/IMCO`) and `capacity_role` (e.g. `RAPPORTEUR` or `def/ep-roles/RAPPORTEUR`) separately or together. These filters, `person_id`, `awareness_of_conflict`, and `current_only` apply only to declarations
- Declaration rows carry `title` (in the requested language only), `date`, `procedure_ids`, `awareness_of_conflict`, the member's `conflict_description` verbatim when published, `capacities`, and `previous_version_ids` / `superseded_by_ids` when published. Each capacity is one published participation: `person_ids`, `role`, `organization_id`, `procedure_id`, `activity_label`, and `political_group_id`, with codes verbatim (`def/ep-roles/RAPPORTEUR_SHADOW_REPORT`, `org/IMCO`, `org/ECR`). Person and procedure IDs chain into `euparl_get_mep` and `euparl_get_procedure`; a capacity whose activity is not a procedure has no `procedure_id`. An empty result means Parliament publishes no declaration under that filter, not that no one involved had a conflict
- A `title` is `{value, language}`; `value` is the first published title, and `values` lists every one when the language publishes several
- `mode: "get"` takes a `document_id` from any tool (procedures, speeches, votes, questions, answers) in any letter case, or a citation such as `T9-0138/2024`, `P9_TA(2024)0138`, `A9-0188/2023`, `RC-B9-0163/2024`, `B9-0163/2024`, or `P9_OJQ(2024)03-13`, and rejects search filters and paging
- Detail returns metadata, procedure and `parent_document_ids` references, published `adopted_document_ids` and `based_on_document_ids`, optional `public_register_ref`, and every source-file link in the selected language; bodies are linked, not extracted. A link carries `issued` and `size_bytes` when its language and format publish one value; when they publish several, those scalars are absent and every link of that language and format carries the whole list as `issued_values` and `size_bytes_values`, since Parliament ties no value to a file. A published relation does not guarantee its target is available upstream
- Adopted texts, plenary documents (reports, motions) and committee documents publish their procedure only on their family record, so their get makes one extra request for `procedure_ids`. If that read fails, the rest of the record is returned with a notice that `procedure_ids` may be incomplete. Adopted-text detail uses that same read for `corrigenda`. Open each correction by its `document_id` and follow `corrected_document_ids` back to the corrected text.
- A get of a declaration (`DCI-…`) adds `awareness_of_conflict` and `conflict_description`, and reads `capacities` and the version links from its declaration record with one more request. If that read fails, the generic fields are returned with a notice that the capacities and version links could not be read and that repeating the get retries

---

### `euparl_search_speeches` <sub>tool</sub>

- Search by `text`, `title`, `person_id`, `activity_type`, `original_language`, or sitting-date range; optional `term` selects 9 or 10, defaulting to 10. Term-9 records start in July 2021. `original_language` selects the language spoken. `language` selects the keyword or requested text language.
- `mode: "get"` requires `speech_id` and rejects search filters and nondefault paging
- Returns activity metadata, participants (several roles go to `role_values`), and `original_languages` for every row. Rows carry `parent_event_ids` (they match `euparl_get_procedure` events) and `parent_document_ids` (transcript items); follow `document_ids` through document get, and `parent_document_ids` through document get and then its parent, to the sitting-day source files
- `include_text: true` (search and get) adds each speech's published `text`, `speaker`, and `language_tags` in the selected language, with no fallback: a speech unpublished in that language omits its title or text, with a notice. Search returns at most 100 rows per call
- Without `text` or `title`, a search returns at most 400 rows per call and continues with `page.next_offset`; keyword searches return up to 1,000 in relevance order or 400 with `order: "sorted"`. `include_text` limits either order to 100

---

### `euparl_search_meps` <sub>tool</sub>

- Omitting `term` and `mandate_date` selects members in office today; `term` selects a published roster from terms 0–10; `mandate_date` (`YYYY-MM-DD`, not after today, exclusive with `term`) selects members seated on that date. The current and dated rosters leave out a member on the first day of their mandate and members whose record publishes no `MEMBER_PARLIAMENT` membership for the date; `euparl_get_mep` with `section: "memberships"` and `active_on` reads them. Optional country, political-group, and gender codes come from `mep_filters`. Country accepts English names and codes in any case. Czech Republic, Holland and Great Britain resolve to CZ, NL and GB. Use a historical roster for United Kingdom members.
- On a `mandate_date` roster, country and group are matched and returned as published on that date, so `political_group` matches only the code in force then, as it does on the current roster; for earlier groups pass `mandate_date`, or omit `political_group` and read each member's published group. A term's first sitting day can return an incomplete roster or an upstream error; use the following day
- `political_group` takes the 46 published group codes, current and historical (`PPE-DE`, `ALDE`, `GUE-NGL`, listed with labels and periods by `euparl_list_reference` topic `mep_filters`), their published labels in any case, and the aliases `EPP`, `Greens`, `Greens/EFA`, and `Patriots`. `GUE/NGL` names two codes: it selects `GUE-NGL` on terms 0–8 and dates through 2020-12-18, `THE-LEFT` otherwise, and the notice names the other and how to reach it. On a term roster a code matches members holding a membership in it that had not ended when the term began, not who sat in the group during the term
- Country `UK` → `GB`, the code Parliament publishes for United Kingdom members on historical rosters; published historical group identities remain intact. A roster row that publishes a null group or country reads as having none
- `name_contains` matches every normalized token across the complete roster before paging, ignoring case, diacritics, and punctuation. ASCII spellings such as `Brylka` and `Lokkegaard` match `Bryłka` and `Løkkegaard`; a value with no letter or digit is rejected
- `mep_ids` keeps the listed person IDs (decimal, `person/…`, or the public URI) from the selected roster, narrowing with every other filter; `unmatched_mep_ids` lists the requested IDs the roster does not hold, whether the member sat outside it or is one of those roster omissions. Pick the roster the IDs belong to: `mandate_date` set to the vote or sitting date for country and group as published that day, `term` for names only
- Results use snapshot continuation. Country/group describe the selected roster context, never inferred for another date

---

### `euparl_get_mep` <sub>tool</sub>

- `mep_id` accepts a decimal person ID, `person/` prefix, or exact public person URI
- Default `section: "overview"` returns identity, `membership_count`, and `membership_classifications` (a count per classification code); `section: "memberships"` pages published history with snapshots, latest `start_date` first; `MEMBER_PARLIAMENT` rows carry `represents`, the country authority URIs of the mandate, distinct from citizenship
- `classification` (a code such as `COMMITTEE_PARLIAMENTARY_STANDING`, bare or as published, case-insensitive) and `active_on` (`YYYY-MM-DD`, not after today) select memberships before paging and apply to `section: "memberships"` only. Memberships without a classification never match `classification`
- Missing membership end dates do not establish current membership
- Resolve membership organization IDs, decimal or term codes such as `org/ep-9`, through `euparl_list_reference` with `topic: "organizations"`

---

### `euparl_get_plenary_votes` <sub>tool</sub>

- `mode: "sittings"` takes `year` (sittings data starts in 2014; earlier years return no sittings); `mode: "agenda_items"` takes `sitting_id` and lists what the sitting will debate and vote on (below); `mode: "vote_items"` takes `sitting_id` (a `YYYY-MM-DD` date or `MTG-PL-` ID) and lists what the sitting voted on in published order, each item with its title, based-on documents, procedures, recording documents, and `decision_count`; default `decisions` takes `sitting_id` and pages summaries with labels, tallies, distinct decided-on, recording and part-of document IDs, and vote item IDs. Decision records start with the 2019-01-14 sitting: earlier sittings list but return no decisions, and not every later sitting has them. Vote items publish decision links from 2024-01-15, the first sitting of 2024; on earlier sittings `decision_count` is absent and `vote_item_id` selects none of their decisions. Optional `document_id` (a canonical ID or citation, in any letter case) filters any document relation by exact ID or hyphen-boundary descendant before paging; optional `vote_item_id` (a procedure's `PLENARY_VOTE_RESULTS` event or a `vote_items` row, in any letter case) selects every decision of one vote item, the route to a report's final vote; a decision ID passed as `vote_item_id` fails `invalid_filter` naming `decision_id`. A procedure event's vote date can select the sitting. Where decisions carry no report relations, the report citation appears only in decision labels, and some labels carry none: words of the vote item's title, with `language` set to the title's language (French through 2023), are the alternative
- `agenda_items` returns Parliament's published agenda for the sitting in agenda order, one row per debate, vote or urgency-vote item with `agenda_item_id`, `activity_type` (or `activity_type_values`, sorted, when an item publishes several), `label`, `heading` (the group heading of items such as Rule 150 debates and Rule 170 urgency votes), `order`, `start_time` (the earliest start of the time slots listing the item), `procedure_ids` and `document_ids`; time slots are not rows. It forbids `year`, `decision_id`, `position`, `document_id`, `vote_item_id`, `mep_id`, `label_contains`, `resolve_names`, `roster_term` and `breakdown`, and pages locally with the returned `snapshot`. Agendas are published from the 2024-12-16 sitting on, plus the weeks of 2023-07-10 and 2024-04-22; other earlier sittings and upcoming sittings whose agenda is unpublished return an empty page with a notice, as does a date with no sitting. Agendas change until the sitting, and a moved item changes ID. An `agenda_item_id` is not a `vote_item_id`; follow `procedure_ids` with `euparl_get_procedure` and `document_ids` with `euparl_search_documents` in get mode
- Optional `label_contains`, in `decisions` or `vote_items`, selects a literal substring of the selected-language decision label or vote item title, ignoring case, diacritics, typographic quotes/apostrophes, repeated whitespace and dash style. Use a report citation on sittings without document relations: a `document_ids` entry is cited with its prefix and term joined and the year after the number (`A-9-2022-0116` is `A9-0116/2022`, the joint motion `RC-9-2022-0257` is `RC-B9-0257/2022`); matching text does not establish a final vote. In `decisions` it combines with document and vote-item filters before paging
- `decision` adds `decision_id` (any letter case) and returns one rich record with commentary (a vote item ID passed as `decision_id` fails `invalid_filter` naming `vote_item_id`; a `decision_id` dated for another sitting fails `invalid_filter` before any request, naming the sitting to retry with; any other ID absent from the sitting fails `decision_not_found`). Optional `breakdown: true` (decision mode only) adds `breakdown`: the recorded favor, against and abstention voters tallied by the political group and country the roster for the sitting date publishes (S&D, Verts/ALE, The Left; alpha-2 countries, GB for United Kingdom members), one extra roster request, plus any uncached member or group reads for voters the roster lacks. Add `group_countries: true` to the breakdown to compare national delegations within each group. Its rows carry both dimensions when published, with the same three position counts. Group and country values go back to `euparl_search_meps` with the same `mandate_date`. Marginal rows sort by total voters, then value, with the row without a value last. Joint rows sort by total voters, then group and country, with missing values last at each tie-break. A missing dimension means the dated roster or member record publishes no single value for it. Voters the roster leaves out are counted from their member records and listed in `member_record_mep_ids`; `unmatched_mep_ids` keeps only those whose member or group record could not be read or who were cut off by the deadline, counted in no row, so per position each table plus those voters equals `voter_counts`. Intended corrections are left out. A decision that does not publish all three recorded voter arrays (hand votes), whose arrays name no person (early-2019 roll calls), or whose roster cannot be read returns without `breakdown` and with a notice; an array that is published empty is fine. Optional `mep_id` in `decisions` or `decision` returns separate recorded/intended positions and publication availability without a roster lookup; an empty match does not prove absence from the vote
- `mode: "voters"` adds `position`: `favor`, `against`, `abstention`, or the `intended_*` corrections, which never replace recorded votes. `available: false` means the array was not published; a published empty array has `available: true`. Some decisions (for example on the 2019-01-14, 2019-03-27 and 2019-04-04 sittings) publish voter entries that name no person; those entries are left out of `voters`, `voter_counts` and `mep_position`, the tallies stay as published, and a notice says so. Voters still without a name after `resolve_names` are named by one `euparl_search_meps` call with `mep_ids`, `mandate_date` set to the sitting date and `limit` at least their count
- `resolve_names: true` requires `roster_term` (0–10) and joins names from that term's roster only; unresolved IDs stay in the output

---

### `euparl_list_questions` <sub>tool</sub>

- Default `mode: "list"` accepts `year` and `work_type`; no keyword, author, or addressee search
- `mode: "get"` requires `question_id`: a canonical work ID, known document prefix/public URI, or human citation such as `E-000001/2025` (also P, O, and the G/K interpellation prefixes). Optional `term` resolves a citation directly; omission checks the corresponding mandate, including both candidates in election years, and requires one exact match
- Get rejects list filters and nondefault paging. Detail returns metadata, `title` and `alternative_title` (each `{value, language}` with `values` when the language publishes several), `addressee_ids` (the organizations published with the `ADDRESSEE` role, verbatim; they do not resolve through `euparl_list_reference`), `original_languages`, source files, and published answer references; empty `answers` does not prove the question is unanswered
- Question prefixes E/P/O/G/K are case-insensitive and sequences of one to six digits are padded to six: `e-3/2025` and `E-10-2025-3` resolve as `E-10-2025-000003`

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

European Parliament-specific:

- Keyless access to Parliament's public JSON-LD records, with canonical identifiers linking discovery, detail, and source evidence
- Shared request pacing, bounded retries, and one 40-second deadline per call covering every upstream request and queue wait
- Shared paging on every list tool: `offset`, `limit` (default 20), and `language` (default `en`, any of the 24 EU languages). Rosters, procedure sections, memberships, agenda items, vote items, decisions, and voters are acquired whole, then paged locally with a `page.snapshot` that continuation must pass back; `snapshot_changed` means restart at offset 0. Procedure listings with `process_type` are acquired whole too, and passing their snapshot back is optional
- Whole-acquired local collections return the requested count or remaining rows without an output-size cap or character budget. Complete relation arrays are preserved. Upstream request bounds are separate from caller page sizes:

  | Collection | Acquisition / caller limit |
  |:---|:---|
  | Process-type procedures, MEP rosters, memberships, procedure sections, agenda items, vote items, decisions, voters, static references | Requested count or remaining rows |
  | Sorted adopted texts and speeches (including non-keyword searches), and MEP declarations | Fixed aligned 100-row upstream pages; caller pages span requests within one deadline |
  | Adopted texts, keyword adopted texts, MEP declarations, speeches with `include_text` | 100 per call |
  | Sorted speeches without text fragments | 400 per call (at most five aligned requests) |
  | Unfiltered procedures, questions, committee/plenary documents | 10,000 per request |
  | Relevance-ordered keyword speeches, live reference bodies, sittings | 1,000 per request |
  | Organization lookups (one paced request each) | 20 per call |

  Larger bounded-mode limits normalize with a notice. `EUPARL_CLAMP_LIMITS=false` rejects limits above the largest bound only for tools whose modes are all bounded; smaller mode bounds still normalize. Adopted texts, speeches and MEP declarations count their 10000-result search window as that bound, so `euparl_search_documents` and `euparl_search_speeches` reject only above 10000 and still return 100-row adopted-text and declaration pages and 400-row speech pages. Very large finite limits normalize to the safe-integer range. Non-keyword adopted texts sort by document ID; speeches by sitting date and numbering. Parliament ignores `sort-by` on declarations and orders a set of more than 100 differently with each request geometry, so each declaration call reads aligned 100-row pages sorted locally by document ID, and when more than 100 declarations match, a notice says pages can repeat and omit declarations and names the filters that narrow the set; a set of 100 or fewer arrives whole. Keyword speech and adopted-text searches default to relevance and can repeat or omit records. Use `order: "sorted"` to walk an unchanged result set in aligned pages within the 10,000-result window. Past-end pages of nonempty local collections disclose the offset, exact total and restart guidance after snapshot validation. An aligned page that ends inside Parliament’s reported total or a sorted keyword call that encounters a repeated identity fails with `upstream_paging_stalled`.

- Speech, adopted-text and MEP declaration searches, and procedure listings without `process_type`, expose a 10,000-result window. A page reaching past it narrows to the results left, with a notice; an offset of 10,000 or more is rejected. Narrow supported filters when the window ends; a capped upstream total is disclosed as a lower bound, and `has_more` can remain true without a reachable `next_offset`

Agent-friendly output:

- Provenance on every response: source URLs, the actual language of each text (fallback disclosed, never translated), normalized filter echo, and continuation guidance
- Missing data stays distinguishable: detail misses return `found: false`, empty lists succeed with guidance, and published zeros, unpublished arrays, and historical affiliations are never conflated
- Typed error reasons with recovery hints, and the same data on `content[]` and `structuredContent`. A rejected filter names the parameter, quotes the value, lists the accepted codes or forms, and carries its own recovery hint; a rate-limit failure reports Parliament's `retryAfter` in whole seconds

Data source: [European Parliament Open Data](https://data.europarl.europa.eu/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This server normalizes identifiers and record structure.

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http eu-parliament-mcp-server https://eu-parliament.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add eu-parliament-mcp-server -- npx -y @cyanheads/eu-parliament-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "eu-parliament-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/eu-parliament-mcp-server"]
    }
  }
}
```

For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_HOST` | HTTP listen host. | `127.0.0.1` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<app-root>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | Set to `true` to send usage summaries. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | Unset (off) |
| `EUPARL_CLAMP_LIMITS` | Normalize bounded-mode limits with a notice; `false` rejects limits above a fully bounded tool's largest bound, adopted texts, speeches and MEP declarations counting their 10000-result search window. Whole-acquired local modes have no output-size cap. | `true` |

No variables are required; `EUPARL_CLAMP_LIMITS` is the one optional server-specific variable. See [`.env.example`](./.env.example) for common framework overrides.

### Usage reports

Usage reports are off by default. Set `MCP_USAGE_REPORTING=true` to opt in. Setting `DO_NOT_TRACK` to any value other than `0`, `false`, `no`, or `off` keeps reports off.

The server sends tool-call counts, failure types, latency buckets, server and runtime versions, OS, and CPU architecture to `https://telemetry.cyanheads.com/v1/reports` daily and at shutdown. A keyed hash of a random ID identifies the install. Reports exclude argument values, results, error messages, environment values, and hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports)

## Running the server

Requires [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+). No API key or upstream account is required.

```sh
git clone https://github.com/cyanheads/eu-parliament-mcp-server.git
cd eu-parliament-mcp-server && bun install
cp .env.example .env
```

### Local development

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests**:
  ```sh
  bun run devcheck  # Lints, formats, type-checks, and more
  bun run test      # Runs the test suite
  ```

### Docker

```sh
docker run --rm -p 3010:3010 ghcr.io/cyanheads/eu-parliament-mcp-server:latest
```

The image defaults to HTTP transport, stateless sessions, and logs to `/var/log/eu-parliament-mcp-server`. For stdio clients, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "ghcr.io/cyanheads/eu-parliament-mcp-server:latest"]`. Build locally with `docker build -t eu-parliament-mcp-server .`; OpenTelemetry peers install by default, or use `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/mcp-server/tools/definitions` | Nine read-only tool definitions (`*.tool.ts`). |
| `src/mcp-server/tools/utils` | Shared schemas, lossless rendering, and enrichment. |
| `src/config` | Server environment: the `limit` clamp switch. |
| `src/services/eu-parliament` | JSON-LD client, edge schemas, reference codes, normalization, and domain workflows. |
| `tests/` | Unit and integration tests, mirroring the `src/` structure. |
| `docs/` | Design contracts and generated project tree. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging, `ctx.state` for storage
- Register new tools and resources in the `createApp()` arrays in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

This project is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file for details.
