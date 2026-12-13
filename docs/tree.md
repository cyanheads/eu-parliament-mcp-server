# eu-parliament-mcp-server - Directory Structure

Generated on: 2026-12-13 19:58:54

```text
eu-parliament-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   ├── 0.3.x/
│   └── template.md
├── docs/
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── prune-musl-packages.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── eu-parliament-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── prompts/
│   │   │   └── definitions/
│   │   ├── resources/
│   │   │   └── definitions/
│   │   └── tools/
│   │       ├── definitions/
│   │       │   ├── get-mep.tool.ts
│   │       │   ├── get-plenary-votes.tool.ts
│   │       │   ├── get-procedure.tool.ts
│   │       │   ├── list-procedures.tool.ts
│   │       │   ├── list-questions.tool.ts
│   │       │   ├── list-reference.tool.ts
│   │       │   ├── search-documents.tool.ts
│   │       │   ├── search-meps.tool.ts
│   │       │   └── search-speeches.tool.ts
│   │       └── utils/
│   │           └── eu-parliament-tool.ts
│   ├── services/
│   │   └── eu-parliament/
│   │       ├── breakdown-cache.ts
│   │       ├── eu-parliament-client.ts
│   │       ├── eu-parliament-normalization.ts
│   │       ├── eu-parliament-reference.ts
│   │       ├── eu-parliament-rendering.ts
│   │       ├── eu-parliament-schemas.ts
│   │       └── eu-parliament-service.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── fuzz/
│   ├── helpers/
│   │   ├── cpu-growth.ts
│   │   ├── eu-parliament-contract.ts
│   │   └── eu-parliament-fixtures.ts
│   ├── integration/
│   ├── prompts/
│   ├── resources/
│   ├── scripts/
│   │   └── clean-mcpb.test.ts
│   ├── services/
│   │   └── eu-parliament/
│   │       ├── breakdown-cache.test.ts
│   │       ├── eu-parliament-client.test.ts
│   │       ├── eu-parliament-normalization.test.ts
│   │       ├── eu-parliament-reference.test.ts
│   │       ├── eu-parliament-rendering.test.ts
│   │       ├── eu-parliament-schemas.test.ts
│   │       └── eu-parliament-service.test.ts
│   ├── smoke/
│   └── tools/
│       ├── utils/
│       │   ├── description-budget.test.ts
│       │   └── eu-parliament-tool.test.ts
│       ├── get-mep.tool.test.ts
│       ├── get-plenary-votes.tool.test.ts
│       ├── get-procedure.tool.test.ts
│       ├── list-procedures.tool.test.ts
│       ├── list-questions.tool.test.ts
│       ├── list-reference.tool.test.ts
│       ├── malformed-references.test.ts
│       ├── search-documents.tool.test.ts
│       ├── search-meps.tool.test.ts
│       └── search-speeches.tool.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CITATION.cff
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
