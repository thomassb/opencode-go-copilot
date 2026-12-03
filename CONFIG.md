# Configuration

Available in `settings.json`:

```json
{
  "piiaiproxy.commitLanguage": "auto",
  "piiaiproxy.commitModel": "deepseek-v4-flash",
  "piiaiproxy.commitMessagePrompt": "",
  "piiaiproxy.requestTimeout": 600000,
  "piiaiproxy.recentCommitsCount": 10,
  "piiaiproxy.commitIncludeCommitDiff": false,
  "piiaiproxy.commitAttachContextFiles": true
}
```

| Setting | Default | Description |
|---------|---------|-------------|
| `piiaiproxy.requestTimeout` | `600000` | Maximum time (ms) for a single API request. Increase if long responses time out. |
| `piiaiproxy.delay` | `0` | Delay (ms) between consecutive API requests to avoid rate limiting. |
| `piiaiproxy.retry.enabled` | `true` | Retry failed API requests with exponential backoff. |
| `piiaiproxy.retry.max_attempts` | `3` | Maximum number of retry attempts. |
| `piiaiproxy.retry.interval_ms` | `1000` | Initial delay (ms) before the first retry; grows exponentially. |
| `piiaiproxy.retry.status_codes` | `[]` | Additional HTTP status codes that trigger a retry, on top of 429/500/502/503/504. |
| `piiaiproxy.modelPreset` | `default` | Active temperature preset ID. `default` sends no temperature/top_p; set to `custom` to use the manual `temperature` / `top_p` values. |
| `piiaiproxy.temperature` | `null` | Temperature (0.0 - 2.0) used when `modelPreset` is `custom`. |
| `piiaiproxy.top_p` | `null` | top_p (0.0 - 1.0) used when `modelPreset` is `custom`. |
| `piiaiproxy.modelPresets` | built-in presets | Preset definitions (`id`, `label`, optional `temperature` / `top_p`; omit temperature to send no parameter). |
| `piiaiproxy.enableAutoModelDiscovery` | `true` | Filter the model picker to models available on the API, and add chat models served by the API but not yet in the models.dev catalog (using the API's own protocol/limit/reasoning metadata). |
| `piiaiproxy.showDeprecatedModels` | `false` | Show models marked as deprecated in the models.dev catalog. |
| `piiaiproxy.extraModels` | `[]` | Extra model IDs to always show in the picker, even when the API `/models` response and the models.dev catalog omit them (e.g. externally enabled models). Metadata still resolves from the catalog when available. |
| `piiaiproxy.modelsDevUpdateInterval` | `60000` | Cache TTL (ms) for checking model updates. Minimum 30000. |
| `piiaiproxy.enableThirdPartyTokenIndicator` | `true` | Show the advanced token indicator in the status bar tooltip. |
| `piiaiproxy.showUsageInTooltip` | `true` | Show the OpenCode Go plan usage section in the status bar tooltip. |
| `piiaiproxy.usageRefreshInterval` | `5` | Background plan-usage refresh interval (minutes, 1-60). |
| `piiaiproxy.enableCommitGeneration` | `true` | Show the generate commit message button in the SCM panel. |
| `piiaiproxy.commitLanguage` | `auto` | Language for Git commit messages; `auto` detects it from recent commits (defaults to English). |
| `piiaiproxy.commitModel` | `deepseek-v4-flash` | Model ID used for commit message generation. |
| `piiaiproxy.commitMessagePrompt` | `""` | Custom system prompt for commit message generation. |
| `piiaiproxy.recentCommitsCount` | `10` | Number of recent commits used as style reference. Set to 0 to disable. |
| `piiaiproxy.commitIncludeCommitDiff` | `false` | Include the actual diffs of recent commits in the style reference. |
| `piiaiproxy.commitAttachContextFiles` | `true` | Attach AGENTS.md and README.md from the repository root as extra context. |
| `piiaiproxy.visionProxyModel` | `deepseek-v4.1-flash` | Vision model used by the `ask_image` tool. |
| `piiaiproxy.visionProxyThinking` | `false` | Enable thinking/reasoning in the vision proxy model. |
| `piiaiproxy.visionMaxRounds` | `5` | Maximum number of vision proxy follow-up rounds per request. |
| `piiaiproxy.readFileLines` | `0` | Automatically adjust `read_file` tool calls to read this many lines. 0 disables. |
| `piiaiproxy.inferenceBaseUrl` | `""` | Advanced: route inference requests through a self-hosted proxy/gateway. Prefer the `OpenCodeGo: Set Proxy Base URL` command. Machine scope; usage and model list requests always use the official endpoint. |
| `piiaiproxy.enablePiiRedaction` | `true` | Remove PII and secret-like values from outbound AI requests. |
| `piiaiproxy.enablePiiTokenization` | `true` | Replace each redacted value with a unique token such as `PII_EMAIL_7f3a91c2`, so the model sees the token and the original value can be restored in its response. Disable to use the fixed replacement text. |
| `piiaiproxy.piiTokenRestoreScope` | `"textAndTools"` | Where tokens in model output are restored: `text` (chat text only), `textAndEditTools` (chat text plus file-edit tool arguments) or `textAndTools` (chat text plus every tool-call argument). Thinking parts are never restored. |
| `piiaiproxy.piiRedactionReplacement` | `<REDACTED>` | Replacement text used for redacted request values when tokenization is disabled. |
| `piiaiproxy.piiRedactionCustomPatterns` | `[]` | Additional JavaScript regular expressions to redact from outbound request content. |
| `piiaiproxy.piiRedactionSecretFiles` | `[".env", ".env.*"]` | Files whose values must never leave the machine. Entries are used as written: a name or glob (`.env`, `config/*.json`) goes to VS Code's file search, while a path (`config/secrets.php` workspace-relative, or an absolute path) is read directly; patterns are not widened to `**/` so scans stay cheap. Values from `.env`-style lines, PHP assignments and JSON leaves are redacted wherever they appear in outbound requests. Set to `[]` to disable. |

> **Note**: Models with switchable thinking (e.g. DeepSeek, Qwen) provide reasoning effort levels such as `Disabled`/`High`/`Maximum`.

