# Features

Basic setup lives in [README.md](README.md); all settings are documented in [CONFIG.md](CONFIG.md).

### Status Bar: Plan Usage & Token Indicator

The status bar shows your OpenCode Go plan usage for the current 5-hour window (e.g. `Go 5H 65%`, or `Go --` before the first fetch). Hover the status bar item to see:

- **Plan usage**: 5-hour / weekly / monthly utilisation and the 5-hour window reset countdown.
- **Token usage**: cumulative input/output token counts, plus the cumulative cache hit count and cache hit rate for models that return cache metrics in an OpenAI-compatible format.
- **Throughput**: output tokens per second for the last request, reported both for pure generation (first output part to completion) and end-to-end (request start to completion).

Click the status bar item or run `OpenCodeGo: Check OpenCode Go Usage` to refresh immediately. The tooltip usage section and the background refresh interval are controlled by `piiaiproxy.showUsageInTooltip` (default `true`) and `piiaiproxy.usageRefreshInterval` (default 5 minutes). The advanced token indicator can be disabled with `piiaiproxy.enableThirdPartyTokenIndicator` (default `true`); the native Copilot token indicator always stays visible.

![status bar usage and token tooltip](/assets/screenshots/status_bar_usage.png)

> **Note**: Whether a model displays cache data depends on whether its API returns cache metrics in an OpenAI-compatible format. This does not indicate whether the model supports caching — caching support depends on OpenCode Go.

### Git Commit Messages

Click the **magic wand** button in the Source Control (SCM) panel to auto-generate a commit message.

You can configure the model, language, number of recent commits to reference, and whether to attach context files. The button can be hidden with `piiaiproxy.enableCommitGeneration` (default `true`).

### Model Temperature Presets

Quickly switch temperature presets via `Ctrl+Shift+P` → `OpenCodeGo: Set Model Temperature Preset`.

Built-in presets (the default is `default`):

| Preset | Temperature |
|--------|-------------|
| Default | _not sent_ (model default) |
| Precise | 0.0 |
| Balanced | 1.0 |
| Creative | 1.2 |
| Extra Creative | 1.7 |

The `default` preset sends neither `temperature` nor `top_p`, so every model keeps its own provider default — matching OpenCode, which no longer sends a temperature. Pick another preset only when you want to override it.

You can also configure `piiaiproxy.temperature` and `piiaiproxy.top_p` directly in `settings.json` (requires `piiaiproxy.modelPreset` set to `"custom"`).

### Extended Vision Understanding

This extension adds **extended vision understanding** capability to **text-only models** that do not natively support vision. When you send a message with an image to these models, they can call a vision-capable model to describe the image, and then answer based on that description.

You can configure the vision model and whether to enable thinking when describing images. The default vision model is `deepseek-v4.1-flash`.

### Model Catalogue & Auto Discovery

The model list is driven by the [models.dev](https://models.dev) catalogue. Protocol, context length, vision, reasoning options and endpoints are resolved automatically from adapter metadata, so new models appear without an extension update. When auto discovery is enabled, chat models served by the API but not yet published in the catalogue — including externally enabled models — are added automatically using the API's own metadata (protocol endpoint, limits, reasoning capabilities); catalogue entries still win for the same model ID.

- `piiaiproxy.enableAutoModelDiscovery` (default `true`) filters the picker to models actually available on the API and adds API-served models missing from the catalogue; disable it to list every catalogue model only.
- The picker groups paid models first, then free models. Each row shows a `Paid`/`Free` badge; VS Code builds that support model categories may also render the groups as sections. The stable provider API does not expose custom separator rows.
- `piiaiproxy.extraModels` (default `[]`) forces extra model IDs into the picker even when neither the API `/models` response nor the models.dev catalogue lists them. Use the exact upstream ID, e.g. `gpt-6.1-sol`. This does not make an unavailable model work — the API must still accept the request.
- `piiaiproxy.showDeprecatedModels` (default `false`) reveals models marked as deprecated in the catalogue.
- `piiaiproxy.modelsDevUpdateInterval` (default `60000` ms) sets how often model updates are checked.
- Run `OpenCodeGo: Update OpenCode Go Model List (forced)` to refresh the list manually.

### Proxy / Gateway (Advanced)

Advanced users can route inference requests (chat and Git commit message generation) through a self-hosted proxy/gateway for observability, key routing or compression. Run `OpenCodeGo: Set Proxy Base URL` and acknowledge the compatibility notice; the proxy must be fully compatible with the official endpoint (same protocols, paths, model IDs and headers, and unmodified streaming responses). Usage and model list requests always use the official endpoint. Leave the value empty to disable.

