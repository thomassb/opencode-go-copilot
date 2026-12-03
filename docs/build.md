# Compilation and Builds

> For development guidelines, see [AGENTS.md](../AGENTS.md); for the architecture, see [architecture.md](architecture.md); for the file index and function definitions, see [reference.md](reference.md).

## 0. Local debugging (F5)

After `npm install`, press `F5` in VS Code to launch the Extension Development Host with the source code from the workspace:

- `npm: compile` runs automatically before launch (triggered by the `preLaunchTask` in `.vscode/launch.json`)
- The second configuration, `Run Extension (Watch)`, uses `npm: watch`; reload the window after changing code for the changes to take effect
- The debug instance opens a VS Code extension host window. You can confirm the model source and version through the `extension.activate` log in the `Output → OpenCode Go PII AI Proxy` channel

> `.vscode/` is ignored by `.gitignore`; `launch.json` only takes effect locally.

## 1. Build commands

```bash
# TypeScript compilation
npm run compile
# equivalent to: npx tsc -p ./

# ESLint checks
npm run lint

# Type checking only (no output)
npx tsc --noEmit

# Continuous watch mode
npm run watch

# Manually refresh the hardcoded catalogue snapshot (run automatically by release builds)
node scripts/update-hardcoded-catalog.mjs

# Package the VSIX
npm run build
# equivalent to: npx @vscode/vsce package -o extension.vsix
```

> The packaged contents are controlled by `.vscodeignore`: source code, test scripts, development configuration, documentation and local artefacts (such as `*.log` and `.pi-subagents/`) are excluded, leaving only the `out/`, `resources/`, `assets/` and `node_modules/` directories and the extension metadata files required at runtime.

## 2. Compilation configuration (tsconfig.json)

| Option | Value |
| --- | --- |
| `module` | `Node16` |
| `target` | `ES2024` |
| `lib` | `["ES2024", "dom"]` |
| `strict` | `true` |
| `outDir` | `out` |
| `rootDir` | `src` |

## 3. Dependencies

| Dependency | Version | Purpose |
| --- | --- | --- |
| `@microsoft/tiktokenizer` | ^1.0.10 | o200k_base tokeniser |
| `@eslint/js` | 9.39.4 | ESLint recommended JavaScript rules |
| `@types/node` | ^22 | Node.js type definitions |
| `@types/vscode` | ^1.116.0 | VS Code type definitions |
| `eslint` | 9.39.4 | Linting tool |
| `typescript` | ^5.9.2 | TypeScript compiler |
| `typescript-eslint` | 8.60.1 | TypeScript ESLint configuration and parser |

## 4. Test scripts

| Script | Description |
| --- | --- |
| `scripts/test-vision-history.mjs` | Vision tool history encode/decode and ordered end-to-end tests for the OpenAI Chat / Responses / Anthropic / Google API converters (including a DeepSeek empty `reasoning_content` regression case) |
| `scripts/test-responses-api.mjs` | OpenAI Responses message, request body, SSE, tool call, usage, encrypted reasoning replay, missing MIME and tool-mode compatibility tests |
| `scripts/test-api-mode.mjs` | Mapping from models.dev adapters to the four API protocols (including `@ai-sdk/google` and gemini/gemma family fallbacks) and legacy catalogue compatibility tests |
| `scripts/test-google-api.mjs` | Google Gemini protocol adapter tests: model-level `provider.api` resolution, contents/systemInstruction/inlineData conversion, `parametersJsonSchema`, thinkingConfig, SSE thought/text/functionCall/usage, ask_image interception and commit message streaming |
| `scripts/test-control-plane-base.mjs` | Regression tests ensuring that usage and model list requests always use the official control-plane base and never fall into `/inference` (issue #144) |
| `scripts/test-anthropic-tool-result-merge.mjs` | Verification of Anthropic multiple tool result merging behaviour (issue #87) |
| `scripts/test-base-url.mjs` | Verification of inference Base URL override reading and HTTP security checks (localhost/private-network http, remote https, invalid input) |
| `scripts/test-thinking-param.mjs` | Regression tests for `supportsThinkingParam=false` (glm-5.3/glm-5.3-flash): OpenAI/Anthropic request bodies omit the `thinking` field while retaining `reasoning_effort`, and the model picker does not offer a "disable thinking" level (issue #129); also covers the Anthropic adaptive-thinking model (claude-haiku-5-5) sending `thinking: { type: "adaptive" }` + `output_config.effort` and no longer sending the legacy `enabled`/`budget_tokens` (issue #137) |
| `scripts/test-anthropic-thinking-signature.mjs` | Anthropic signed thinking block DataPart encode/decode and `convertMessages()` replay loop: signed blocks are rebuilt first, unsigned thinking text is not sent, and `includeReasoningInRequest=false` drops signed blocks (follow-up to issue #137) |
| `scripts/test-model-context-window.mjs` | Regression tests for the context window declaration above the model picker: `maxContextWindowTokens` must equal the catalogue `limit.context` and must not equal `maxInputTokens + maxOutputTokens` (issue #149) |
| `scripts/test-provider-model-contract.mjs` | Contract regression tests before model information is handed to the VS Code provider: id, optionality, capabilities (tool calling/image input), token limit fields, and the free/paid picker tier badge + category metadata are all present |
| `scripts/test-api-model-catalog.mjs` | Supplemental catalogue regression tests: `/models` parsing, non-chat filtering, API-entry conversion, registration, protocol/limit/reasoning/vision resolution and the GPT-6.1 Sol temperature override |
| `scripts/test-extra-models.mjs` | `piiaiproxy.extraModels` regression tests: an API-absent model is still selectable, its metadata resolves from the global catalogue entry, the temperature override applies, and models absent everywhere stay hidden |
| `scripts/test-all-models-live.mjs` | **Live** integration test: enumerates the offered models (catalogue plus API-served models missing from the catalogue, filtered by the API model list), sends one minimal streamed request through the real OpenAI Chat / Responses / Anthropic / Google adapter for every model, and fails when a model returns no text. Requires `OPENCODE_API_KEY` (or `--api-key`); run `npm run test:models-live`. Supports `--only`, `--filter`, `--include-deprecated`, `--concurrency`, `--timeout-ms`, `--max-tokens`, `--base-url` and `--dry-run` (build every request without sending it). Not part of `npm test` because it calls the live API |
| `scripts/update-hardcoded-catalog.mjs` | Refresh the hardcoded catalogue snapshot (run automatically by release builds; failures keep the old snapshot without blocking) |
| `scripts/check-new-models.mjs` | Check for new models in the models.dev catalogue |
