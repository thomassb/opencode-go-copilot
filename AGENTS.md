# AGENTS.md — Development Guidelines

> This file contains development guidelines and code conventions only. For the architecture, see [docs/architecture.md](docs/architecture.md); for the file index and function definitions, see [docs/reference.md](docs/reference.md); for compilation and builds, see [docs/build.md](docs/build.md).

## 1. Non-negotiable Rules

### 1.1 Compilation checks

> **Every code change must pass the following compilation checks with no errors:**
>
> ```bash
> npm run compile
> # or
> npx tsc --noEmit
> ```
>
> Any compilation error (including type errors) must be fixed before committing.

### 1.2 Documentation synchronisation

> **After every code change, the corresponding documentation must be updated in sync:**
>
> - Adding/modifying/removing functions, classes or interfaces → update `docs/reference.md` (function definitions)
> - Adding/removing/renaming files → update `docs/reference.md` (file index)
> - Adding/modifying/removing model definitions → update `docs/architecture.md` (model list)
> - Changing core logic flows → update `docs/architecture.md` (logical architecture)
> - Changing compilation configuration, dependencies or build commands → update `docs/build.md`
>
> Any commit that contains code changes without the corresponding documentation updates is non-compliant.

## 2. Code style

- Use TypeScript strict mode (`strict: true`)
- Follow the ES2024 standard
- Use the ESModule module system (`import`/`export`)
- All new API functions require JSDoc comments
- Exported functions and classes must have explicit type annotations
- Use the `satisfies` operator to ensure type safety

## 3. Naming conventions

| Category | Convention | Example |
| --- | --- | --- |
| Classes | PascalCase | `OpenCodeGoChatModelProvider` |
| Interfaces | PascalCase | `BuiltInModelDef`, `OpenCodeGoModelItem` |
| Types | PascalCase | `OpenAIChatRole`, `ParsedModelId` |
| Functions | camelCase | `getCatalogModelConfig`, `countMessageTokens` |
| Variables | camelCase | `requestTimeoutMs`, `apiKey` |
| Constants | UPPER_SNAKE_CASE | `BASE_TOKENS_PER_MESSAGE`, `DEFAULT_CONTEXT_LENGTH` |
| Private properties | `_` prefix | `_lastRequestTime`, `_toolCallBuffers` |
| Files | camelCase | `provider.ts`, `commitMessageGenerator.ts` |

### 3.1 Compatibility guarantees

- Treat the runtime `LanguageModelDataPart.mimeType` as an unknown type at the MIME boundary; missing values must not be passed to string methods or crash token counting
- Tool selection should prefer the official `ProvideLanguageModelChatResponseOptions.toolMode` while retaining `modelOptions.toolMode` as a legacy compatibility fallback

## 4. VS Code API constraints

- `LanguageModelChatProvider` — must implement `provideLanguageModelChatResponse()` and `provideLanguageModelChatInformation()`
- `LanguageModelResponsePart` — use `LanguageModelTextPart`, `LanguageModelThinkingPart`, `LanguageModelToolCallPart` and `LanguageModelDataPart`
- `LanguageModelChatInformation.maxOutputTokens` — must contain the model's real output limit and must not be 0; VS Code's native Token/Context Usage indicator is hidden when `maxOutputTokens <= 0`
- `SecretStorage` — used to store API keys securely
- `LogOutputChannel` — used for structured log output
- `Progress<LanguageModelResponsePart>` — used to stream response parts

### No dependence on VS Code Proposed APIs

- This extension does not use any `enabledApiProposals`; every VS Code API it uses is a stable version (VS Code 1.116+)
- Types such as `LanguageModelChatProvider`, `LanguageModelDataPart` and `LanguageModelThinkingPart` are all stable VS Code APIs
- Type declaration files such as `languageModelDataPart.d.ts`, `chatProvider.d.ts` and `languageModelThinkingPart.d.ts` are used only for compile-time type completion and do not affect runtime behaviour

## 5. Error handling strategy

- Network requests use `executeWithRetry()` (3 retries by default, exponential backoff)
- API authentication failure → show an input box prompting the user to enter a key
- Request timeout → a friendly localised error message
- Streaming parse error → log it and continue processing (do not interrupt the stream)
- All uncaught errors are handled centrally by the `catch` block in `provider.ts`

## 6. Logging conventions

All logs use the `logger` singleton with tag format `category.subcategory`:

- `request.start/end` — request start/end (start includes modelId/apiMode/baseUrl/sessionId/project/projectPath/workspaceFolders/openingMessage)
- `request.error/timeout/delay` — request error/timeout/delay
- `request.piiScan` — outbound request redaction attempt (debug, including project/openingMessage/modelId/apiMode/enabled/tokenize/redactionCount/tokenizedCount/tokenVaultSize/findings; findings' `sample` is a masked example, `contexts` are context excerpts and `messageExcerpt` is the redacted full text around the hit)
- `request.piiTokenized` — outbound request used restore tokens (debug, including modelId/apiMode/tokenizedCount/tokenVaultSize)
- `request.piiRestored` — tokens in tool-call arguments restored to their original values (info, including modelId/toolName/restoredCount; never the values themselves)
- `request.piiRedacted` — outbound request redaction hit (info, including project/openingMessage/modelId/apiMode/redactionCount/findings)
- `request.piiPrivateKey` — a PEM private-key header was found in an outbound request (error, including modelId/apiMode/project/openingMessage; the key material itself is never logged). Logged on every occurrence; the VS Code error notification is throttled to one per minute
- `request.sessionRotated` — session ID rotation after an upstream provider error (warn, including modelId/previousSessionId/newSessionId; vision proxy rounds additionally include visionRound)
- `sessionRouting.init` — session routing registry restored from globalState (info, including restored/expired)
- `sessionRouting.reset` — session routing registry cleared (command-triggered, info, including cleared)
- `extension.activate` — extension activation (including version number)
- `models.loaded` — models loaded
- `modelsDev.fetch.*` — catalogue fetch details: `fetch.official`/`fetch.mirror` (success, including durationMs/bytes), `fetch.officialFailed`/`fetch.mirrorFailed`/`fetch.timeout`/`fetch.hardcoded` (failure or fallback reason)
- `modelsDev.load` — catalogue load summary (source/durationMs/providers/goModels; the official source is info, while mirror/hardcoded/failure are warn)
- `goUsage.fetch.ok` — usage fetch succeeded (info, including url/durationMs/rolling/weekly/monthly/useBalance)
- `goUsage.fetch.timeout` — usage fetch timed out (warn)
- `goUsage.fetch.unauthorized` — usage fetch returned 401, no valid Go plan (warn)
- `goUsage.fetch.failed` — other usage fetch failure (warn, including status/error)
- `goUsage.fetch.parseError` — usage response JSON parse failure (error)
- `goUsage.poll.start/stop/skip` — status bar usage polling start/stop/skip (debug)
- `commit.start/end/error` — commit message generation
- `openai.stream.*` / `anthropic.stream.*` — streaming handling
- `apiKey.missing` — API key missing

## 7. PR content guidelines

> When asked to generate PR (Pull Request) content, follow the template style below.

### PR title format

Use the Conventional Commit style:

```
<type>: <brief description>
```

`type` values: `feat` | `fix` | `refactor` | `docs` | `chore` | `improve`, etc.

### PR body template

```markdown
### Changes

**1. <feature/change title>**
- <specific change 1>
- <specific change 2>
- <...>

**2. <next feature/change title>**
- <specific change>
- <...>

### Files Changed

| File          | Change                                   |
| ------------- | ---------------------------------------- |
| `<file path>` | <one sentence describing what changed>   |
| `<file path>` | <one sentence describing what changed>   |
```

### Writing guidelines

- Titles start with a lowercase letter and are written in English
- Bodies are written in English, using **bold headings** to organise major change areas
- The Changes section lists the specific changes for each feature as bullet points, each ending with a full stop
- The Files Changed table lists only key files, with concise descriptions (no line counts or full paths)
- Do not include operational content such as "how to test" or "how to roll back" unless the user specifically asks for it
- Keep the tone concise and direct, focusing on "what changed" rather than "why it changed"
- **Review the change as a whole**: organise content by feature/module rather than listing commits. Merge changes from multiple commits that belong to the same feature into one description instead of listing commit titles one by one

## 8. Changelog content guidelines

> When asked to generate a changelog based on Git tags, follow the format style below.

### Format template

```markdown
### <feature/change category title>

- **<specific feature/change title>**: <detailed description covering what changed, why, and the scope of impact>
- **<next specific feature/change title>**: <detailed description>
- <untitled simple change points can be described in a single sentence>

### <next feature/change category title>

- **<specific feature/change title>**: <detailed description>
- <simple change>

### <English category title>

- **<change title>**: <description>
- <simple change>

### <next English category title>

- **<change title>**: <description>
- <simple change>
```

### Writing guidelines

- Changelogs are bilingual (Chinese and English): **write the complete Chinese section first, leave one blank line, then continue with the English section**. Do not add a separator (`---`) between the two sections, and do not add overall headings such as "中文" or "English"
- The Chinese and English sections use the same `###` heading structure, with categories and entries corresponding one-to-one
- Each change area lists its specific changes using `-` bullets
- Highlight important changes using the `**<title>**: <description>` format (in both Chinese and English); simple changes that need no emphasis can be described in a single sentence
- Descriptions should explain what changed, why it changed (if necessary) and its impact on users, focusing on "what changed" rather than listing commit titles
- Keep both Chinese and English professional and concise
- Do not include a `Files Changed` table or technical implementation details
- **Organise by feature category rather than commit timeline**: review the PR as a whole and merge changes from multiple commits that belong to the same feature area instead of listing commit titles one by one

#### Example

The example below shows the English section; the Chinese section above it uses the same structure and entries.

```markdown
### Commit Message Generation Enhancements

- **Automatic language detection**: `piiaiproxy.commitLanguage` gains an `auto` mode (default). The model infers the language style from the last 10 commits instead of requiring an explicit target language.
- **Historical diff reference**: new `piiaiproxy.commitIncludeCommitDiff` setting (off by default). When enabled, the model sees the actual diffs of recent commits as a style reference.
- **Project context injection**: new `piiaiproxy.commitAttachContextFiles` setting (on by default). AGENTS.md and README.md are attached to the prompt when generating commit messages.

### Diff Generation Optimization

- **Fewer context lines**: diff context is reduced from 3 to 1 line (`-U1`), keeping unrelated code out of the prompt.
```
