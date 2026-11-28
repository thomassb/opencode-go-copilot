<div align="center">

<img src="/assets/banner-transparent.png" alt="OpenCode Go PII AI Proxy Provider" width="550">

An extension that brings the models provided by [OpenCode Go](https://opencode.ai/go) into VS Code's integrated agent (e.g. Copilot Chat).

> Fork build: this extension uses its own ID `pii-protect.pii-ai-proxy-copilot`, so it installs alongside the upstream `OnesoftQwQ.opencode-go-copilot-provider` extension.

![Screenshot](/assets/screenshots/language_models.png)

</div>

## Disclaimer

This is not affiliated with, officially maintained by, or endorsed by OpenCode or Anomaly.

## Installation

Build and install this fork locally:

```bash
npm install
npm run build
code --install-extension extension.vsix
```

The packaged extension ID is `pii-protect.pii-ai-proxy-copilot`, so it can coexist with the upstream Marketplace extension.

## Usage

<ol>
  <li>Set API Key: <code>Ctrl+Shift+P</code> → <code>OpenCodeGo: Set OpenCode Go API Key</code></li>
  <li>Show Models: Click the settings icon in the model picker → Language Models panel → set your desired models to Visible</li>
  <li>Select Model: In the Copilot Chat bottom model picker, choose a model under "OpenCode Go PII AI Proxy"</li>
  <li>Start chatting</li>
</ol>

## Features

Once the extension is installed and configured, the status bar shows your plan usage and the token usage of the current request.

You can click the magic wand icon in the Source Control panel to generate commit messages for the current workspace changes. The default model is `deepseek-v4-flash`.

More features:

<ul>
  <li>Switchable model temperature presets</li>
  <li>Extended vision understanding for text-only models</li>
  <li>Model catalog from models.dev with auto discovery</li>
  <li>Proxy/gateway support for inference requests (advanced)</li>
</ul>

See [ADVANCED_FEATURES.md](/ADVANCED_FEATURES.md) for an introduction and usage guide to these features.

## PII protection

Outbound requests are redacted before they leave your machine. This is enabled by default (`piiaiproxy.enablePiiRedaction`) and covers:

- Email addresses on real domains, phone numbers, SSNs, payment cards (Luhn-checked) and private IP addresses.
- Bearer, JWTs, private keys and common API-key formats (`sk-…`, `ghp_…`, `AKIA…`).
- Credential assignments such as `DB_PASSWORD=…`, `apiKey: "<value>"` or `Authorization: Bearer <token>`, while leaving type annotations (`apiKey: string,`) and references (`process.env.API_KEY`) untouched so source code is not rewritten.

Redacted values are replaced with a unique per-value token such as `PII_EMAIL_7f3a91c2` (`piiaiproxy.enablePiiTokenization`, on by default). The model only ever sees the token, and its response is restored locally before it reaches VS Code, so file edits and commands still receive the real value. Tokens are stable within a session, carry a category hint but never resemble real data, and are kept in memory only. Restore covers chat text and tool-call arguments; use `piiaiproxy.piiTokenRestoreScope` (`text`, `textAndEditTools`, or the default `textAndTools`) to narrow it. Thinking output is never restored. Tokenization can only protect values the rules above actually detect — free-text PII such as names or street addresses is not matched.

Every scan is logged (`request.piiScan` at debug level, `request.piiRedacted` at info) and hits appear in the **PII Redaction Dashboard** — the shield icon in the status bar, or `OpenCodeGo: Open PII Redaction Dashboard`. Hovering the shield shows the redaction summary and how many secret files and values are being monitored. Requests are grouped per call; expanding one shows where each hit sat inside its message (highlighted), the masked match and the redacted request body. History is stored per workspace, and no original value is ever saved.

Private keys get a louder treatment: any PEM header (`PRIVATE KEY`, `RSA`, `EC`, `OPENSSH`, `DSA`, `ENCRYPTED` or `PGP PRIVATE KEY BLOCK`) is redacted — including a truncated block with no footer — logged at error level and raised as an error notification, and the shield turns red until you clear the history. Redaction-off does not silence the alarm.

### Secret files

List the files that hold your real secrets in `piiaiproxy.piiRedactionSecretFiles` (defaults to `.env` and `.env.*`). Entries are used as written: a name or glob such as `.env`, `.env.*` or `config/*.json` goes to VS Code's file search, while a path such as `config/secrets.php` (workspace-relative) or `C:\app\.env` (absolute) is read directly — pick files with **Add files…** to avoid typing paths. Patterns are deliberately not widened to `**/` so the startup and periodic scans stay cheap. Values are read from env-style lines, PHP assignments (`$key = '…'`, `define()`, `const`, `'key' => '…'`) and JSON leaves, then redacted **wherever they appear** in a request — so a token from `.env` is caught even when it turns up in unrelated prose or a tool result.

Click the shield icon in the status bar to open the **PII Redaction Dashboard**, then use **Secret files…** to see monitored files, value counts and the last refresh. **Add files…** opens a file picker (a picked file inside the workspace is stored workspace-relative), **Add pattern…** accepts globs, and the panel lists every entry with the resolved search and its match count so you can see exactly where it looked (the same panel is available as `OpenCodeGo: Open Secret File Monitor`). The monitor, logs and dashboard show only file names and counts — never values. Monitor your real `.env` rather than `.env.example`: example files contain placeholders, which give the matcher nothing to find.

### What's new in 1.17.0

- **Private-key alarm** — a PEM private key in an outbound request is redacted, logged at error level and surfaced as an error notification, a red shield and a dashboard banner. Truncated blocks and keys already matched by a secret file trigger it too, and turning redaction off does not silence it.
- **Pick secret files directly** — **Add files…** now opens a file picker and stores workspace-relative paths, so nested files are reachable without widening the scan; **Add pattern…** keeps the glob route for `.env.*`-style entries.
- **“Where we look” diagnostics** — the monitor lists every entry, what it resolved to and how many files it matched, and a configured path that does not exist is reported as `not found` instead of disappearing.
- **Shield tooltip** — the hover now reports monitored secret-file and value counts next to the redaction summary.

## Configuration

All available settings are documented in [CONFIG.md](CONFIG.md).

## Build

```bash
npm install
npm run compile
npm test           # runs the test scripts
npm run build      # packages extension.vsix
```

## Licence

MIT License. This project references code from [oai-compatible-copilot](https://github.com/JohnnyZ93/oai-compatible-copilot).
