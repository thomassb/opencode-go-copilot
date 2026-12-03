# 文件索引与函数定义

> 本文档为代码库参考手册：目录结构、文件职责与全部函数/类/接口定义。开发规范见 [AGENTS.md](../AGENTS.md)，架构说明见 [architecture.md](architecture.md)。

## 1. 程序文件索引

### 1.1 目录结构

```
src/
├── apiModelList.ts                       # API 模型列表获取
├── goUsage.ts                            # Go 套餐用量拉取与缓存
├── commonApi.ts                          # API 抽象基类
├── endpoints.ts                          # 官方控制面端点常量（用量/模型列表）
├── extension.ts                          # 扩展入口 (activate/deactivate)
├── localize.ts                           # 国际化/本地化
├── logger.ts                             # 日志系统
├── modelOverrides.ts                     # 模型覆盖表（models.dev 无法表达的内容）
├── catalogModels.ts                      # 统一模型解析/构建层 (OpenCode Go)
├── hardcodedModelList.ts                 # 硬编码兜底目录快照（官方目录与镜像均不可达时的最后防线）
├── modelsDev.ts                          # models.dev 目录拉取与查询
├── provideModel.ts                       # 模型信息提供函数（目录驱动）
├── provider.ts                           # Chat 模型提供商 (核心主文件)
├── piiSanitizer.ts                       # 出站请求 PII 与密钥脱敏
├── piiDashboard.ts                       # PII 脱敏事件存储、状态栏与仪表板 Webview
├── piiRedaction.ts                       # 出站请求脱敏入口（配置读取、日志与仪表板记录）
├── piiTokens.ts                          # 每值唯一脱敏 token 的会话仓库、文本/参数还原与流式还原缓冲
├── piiRestore.ts                         # 响应进度边界上的 token→原值还原（文本 / 工具参数范围）
├── secretFiles.ts                        # 密钥文件（.env/JSON/PHP 等）取值与已知值匹配
├── secretFilesView.ts                    # 密钥文件监控状态栏与 Webview（添加文件/刷新）
├── requestOrigin.ts                      # 请求来源（工作区项目、路径与开场消息）提取
├── sessionRouting.ts                     # x-opencode-session 会话 ID 登记/轮换
├── provideToken.ts                       # Token 计数函数
├── requestUsageLog.ts                    # 每次请求的 token 用量日志字段构建
├── statusBar.ts                          # 状态栏管理
├── temperaturePreset.ts                  # 温度预设解析（默认档位不发送 temperature/top_p）
├── types.ts                              # TypeScript 类型定义
├── utils.ts                              # 通用工具函数
├── versionManager.ts                     # 版本信息管理
├── openai/
│   ├── openaiApi.ts                      # OpenAI 兼容 API 实现
│   ├── openaiTypes.ts                    # OpenAI 类型定义
│   ├── responsesApi.ts                   # OpenAI Responses API 实现
│   ├── responsesState.ts                 # Responses 加密推理状态 DataPart 编解码
│   └── responsesTypes.ts                 # OpenAI Responses 类型定义
├── anthropic/
│   ├── anthropicApi.ts                   # Anthropic API 实现
│   ├── anthropicTypes.ts                 # Anthropic 类型定义
│   └── thinkingSignature.ts              # Anthropic 签名 thinking 块的 DataPart 编解码
├── google/
│   ├── googleApi.ts                      # Google Gemini generateContent API 实现
│   └── googleTypes.ts                    # Google Gemini 协议类型定义
├── gitCommit/
│   ├── commitMessageGenerator.ts         # Git 提交消息生成
│   └── gitUtils.ts                       # Git 工具函数
├── tokenizer/
│   ├── tokenizerManager.ts               # Tokenizer 管理 (o200k_base)
│   └── imageUtils.ts                     # 图片尺寸解析
└── vision/
    ├── types.ts                          # Vision proxy 类型定义
    ├── historyCodec.ts                   # 视觉工具历史序列化、校验和标准 API 消息重建
    ├── historyPart.ts                    # VS Code vision history DataPart 创建与解析
    └── imageProxy.ts                     # 图片代理核心 (ask_image)
```

`scripts/test-provider-model-contract.mjs` 用于校验模型信息在交给 VS Code provider 之前的字段契约。

### 1.2 文件详细说明

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `extension.ts` | ~350 | 扩展激活/停用，注册 Provider 和 10 条命令，首次安装欢迎页引导 |
| `provider.ts` | ~1150 | 实现 `LanguageModelChatProvider`，处理聊天请求全流程及图片代理多轮循环处理 |
| `catalogModels.ts` | ~240 | 统一模型解析/构建层：`ModelMeta` 合并链（`MODEL_OVERRIDES` > 目录条目 > 默认值）、`buildCatalogModelInfo()`（含 Free/Paid 档位徽标与 `category` 分组元数据）、`getModelTier()`、`MODEL_TIER_ORDER`、`getCatalogModelConfig()`，`ProviderId` 当前仅 `opencode-go` |
| `hardcodedModelList.ts` | ~1540 | 硬编码兜底目录快照：opencode-go（32 个）模型的完整元数据（2026-10-18），官方目录与镜像均不可达时作为最后防线，与运行时 JSON 相同方式断言为 `HardcodedCatalogData` |
| `modelOverrides.ts` | ~65 | 每模型覆盖表 `MODEL_OVERRIDES`（全部可选字段）+ `ModelMetaOverride` 类型；仅维护 models.dev 无法表达或表达错误的内容（Anthropic/Google apiMode、adaptive、`reasoning_split`、Gemini 思考常开、GPT Luna 不支持 temperature、GLM-5.3 与 Beam Free 不支持 thinking 字段等） |
| `temperaturePreset.ts` | ~55 | `applyTemperaturePreset()`：按当前预设决定发送的 temperature/top_p；`default` 档位两者都不发送，`supportsTemperature=false` 的模型一律不发送；由 `scripts/test-temperature-preset.mjs` 验证 |
| `types.ts` | ~95 | `OpenCodeGoModelItem`, `ModelPreset`, `ModelsResponse`, `RetryConfig` 等类型 |
| `apiModelList.ts` | ~300 | API 模型列表获取与目录适配：固定访问官方控制面 `https://opencode.ai/zen/go/v1/models` 拉取完整模型条目，1 分钟缓存、静默降级；`apiModelToCatalogEntry()` 把 API 元数据（协议端点、limit、reasoning、modalities）转换为目录条目，供目录未收录的外部模型使用；不再复用目录的推理 base（#144） |
| `goUsage.ts` | ~240 | Go 套餐用量拉取：固定访问官方控制面 `GET https://opencode.ai/zen/go/v1/usage` 拉取 5h/周/月窗口用量与 `useBalance`，5 分钟 TTL 缓存、失败保留旧值，宽容解析字段名（percent/usagePercent、resetsAt/resetInSec），格式化重置倒计时/摘要；不再复用目录的推理 base（#144） |
| `modelsDev.ts` | ~440 | models.dev 目录拉取与查询：三级回退链（官方 → 镜像 → 硬编码列表），从 `catalog.json` 下载并索引全局模型与服务商，支持短 ID 匹配、provider 查询、`reasoning_options`/思考模式/视觉/预算推断，1 分钟缓存 |
| `commonApi.ts` | ~477 | `CommonApi<TMessage,TRequestBody>` 抽象基类（图片存储、工具调用拦截、User-Agent 配置读取） |
| `endpoints.ts` | ~20 | 官方控制面端点常量 `OFFICIAL_CONTROL_PLANE_BASE_URL`；用量与模型列表请求固定使用该地址，不跟随目录推理 base 或推理代理覆盖 |
| `provideModel.ts` | ~150 | 模型信息提供函数：以 catalog 的 `opencode-go` provider 构建列表，自动发现开启时把 API `/models` 中目录未收录的聊天模型注册为补充条目，再按 API 列表过滤；1 分钟间隔缓存与并发去重 |
| `provideToken.ts` | ~100 | Token 用量计算 |
| `requestUsageLog.ts` | ~115 | 每次请求的 token 用量与吞吐日志字段：`computeCacheHitRate()` / `formatCacheHitRate()` / `computeTokensPerSecond()` / `formatTokensPerSecond()` / `buildRequestUsageLog()`，供 `request.end` 日志使用（由 `scripts/test-request-usage-log.mjs` 验证） |
| `utils.ts` | ~570 | 工具函数（重试、角色映射、Base URL 覆盖/校验、OpenAI Chat/Responses 工具格式转换等） |
| `statusBar.ts` | ~350 | 状态栏创建、更新、累计计数器、最近请求吞吐（tok/s）与 Go 用量轮询、tooltip 区块渲染 |
| `logger.ts` | ~55 | 日志输出 (LogOutputChannel) |
| `piiSanitizer.ts` | ~240 | 出站请求脱敏纯函数：递归遍历载荷，替换私钥/JWT/Bearer/API Key/认证字段/邮箱/电话/SSN/信用卡/私网 IP 与自定义正则；返回脱敏结果、次数与发现明细（含掩码样例 `sample` 与上下文片段 `contexts`） |
| `piiDashboard.ts` | ~280 | PII 脱敏事件存储（`workspaceState`，按工作区隔离，上限 100 条 / 1 MB，含脱敏后请求体快照与占位符）、状态栏计数与 `piiaiproxy.openPiiDashboard` Webview；按请求分组、可展开查看每处脱敏与高亮的完整脱敏消息，展开状态在新事件到达后保持，不保存原始值 |
| `piiRedaction.ts` | ~100 | 出站请求脱敏唯一入口：读取配置、调用 `piiSanitizer`（默认启用 token 化）、记录 `request.piiScan`（debug）、`request.piiTokenized`（debug）与 `request.piiRedacted`（info）日志，并把发现、占位符、开场消息与脱敏后请求体快照写入仪表板 |
| `piiTokens.ts` | ~200 | 纯 Node 模块（不依赖 VS Code）：`PiiTokenVault` 维护 token↔原值的会话内内存映射（同值稳定复用、最多 10000 条、FIFO 淘汰），`PiiStreamRestorer` 在流式文本中按 `PII_<类别>_<8位hex>` 形状回退保留可能未完成的 token 后再还原 |
| `piiRestore.ts` | ~110 | 响应进度包装器：在 provider 输出边界把文本 part 与（按配置）工具调用参数中的 token 还原为原值；思考 part 永不还原，请求载荷永不还原 |
| `requestOrigin.ts` | ~90 | 请求来源提取：`getRequestOrigin()` 读取工作区名/路径/多根目录，`deriveOpeningMessage()` 以首条 user 消息作为开场消息并先经 PII 脱敏、折叠空白、截断 80 字符 |
| `secretFiles.ts` | ~290 | 密钥文件支持：按 `piiaiproxy.piiRedactionSecretFiles`（默认 `.env`、`.env.*`）读取工作区文件，解析 env 风格行、PHP 赋值与 JSON 叶子值，过滤短值与常见非密钥值，维护已知密钥值快照供出站脱敏使用；激活/保存/配置变更时刷新，60 秒 TTL 兜底 |
| `secretFilesView.ts` | ~170 | 密钥文件监控：`piiaiproxy.openSecretFiles` 命令与 PII 仪表板 **Secret files…** 按钮打开的 Webview，列出已加载文件、值数量与刷新时间，支持“Add files…”“Refresh now”“Open settings” |
| `localize.ts` | ~140 | 中英文国际化（含 `low/medium/high/xhigh/max` 思考强度标签、Base URL 代理设置文案） |
| `versionManager.ts` | ~35 | 扩展版本信息（使用正确扩展 ID `pii-protect.pii-ai-proxy-copilot`） |
| `openai/openaiApi.ts` | ~613 | OpenAI 格式 API 实现 (消息转换/请求构建/流式处理/图片代理) |
| `openai/openaiTypes.ts` | ~75 | OpenAI 类型定义 |
| `openai/responsesApi.ts` | ~410 | OpenAI Responses 格式 API 实现：typed input Items、扁平工具定义、请求参数映射、Responses SSE 文本/推理/工具/usage 解析 |
| `openai/responsesState.ts` | ~70 | 校验并编解码 `reasoning.encrypted_content` 私有 DataPart，使 `store:false` 的 Responses 推理模型可在后续请求中无状态续传 |
| `openai/responsesTypes.ts` | ~125 | OpenAI Responses 请求、输入 Item、工具、usage 与流事件类型定义 |
| `anthropic/anthropicApi.ts` | ~555 | Anthropic 格式 API 实现 (消息转换/请求构建/流式处理/图片代理/签名 thinking 块回放) |
| `anthropic/anthropicTypes.ts` | ~138 | Anthropic 类型定义 |
| `anthropic/thinkingSignature.ts` | ~62 | Anthropic 签名 thinking 块 DataPart（`application/vnd.piiaiproxy.anthropic-thinking+json`）的 MIME、校验与编解码；由 `scripts/test-anthropic-thinking-signature.mjs` 验证 |
| `google/googleApi.ts` | ~560 | Google Gemini generateContent 格式 API 实现：contents/systemInstruction 转换、inlineData 图片、functionCall/functionResponse 工具、thinkingConfig 思考档位、SSE 解析（thought/functionCall/usageMetadata）与 Git 提交文本流 |
| `google/googleTypes.ts` | ~160 | Google Gemini generateContent 协议类型（GoogleContent/GooglePart/GoogleRequestBody/GoogleUsageMetadata 等）与 `skip_thought_signature_validator` 常量 |
| `gitCommit/commitMessageGenerator.ts` | ~320 | Git 提交消息生成逻辑 |
| `gitCommit/gitUtils.ts` | ~260 | Git 命令封装 |
| `tokenizer/tokenizerManager.ts` | ~115 | o200k_base 分词器管理 (含 LRU 缓存) |
| `tokenizer/imageUtils.ts` | ~130 | 图片尺寸解析 (PNG/GIF/JPEG/WebP) |
| `vision/types.ts` | ~53 | Vision proxy 类型定义（`StoredImage`, `InterceptedToolCall`, `ASK_IMAGE_TOOL_DEF`, `ASK_IMAGE_TOOL_NAME`, `ASK_WITH_MULTI_IMAGE_TOOL_DEF`, `ASK_WITH_MULTI_IMAGE_TOOL_NAME`, `DEFAULT_VISION_PROMPT`） |
| `vision/historyCodec.ts` | ~200 | 视觉工具历史 DataPart 的 MIME、数据校验/编解码，以及 OpenAI Chat、OpenAI Responses、Anthropic、Google 标准工具调用/结果重建；由 `scripts/test-vision-history.mjs` 做编解码和三 API 转换器顺序闭环测试（含无推理工具调用回合必须回传空 `reasoning_content` 的 DeepSeek 回归用例） |
| `vision/historyPart.ts` | ~28 | 创建和解析 `application/vnd.piiaiproxy.vision-tool-history+json` DataPart；测试脚本使用 VS Code 最小运行时桩验证下一轮消息转换 |
| `vision/imageProxy.ts` | ~95 | 图片代理核心：调用视觉模型描述图片（`callVisionModel`/`callVisionModelMulti`），支持 thinking 模式配置和文本流式转发 |

---

## 2. 函数定义大全

### 2.1 `src/extension.ts`

#### `activate(context: vscode.ExtensionContext): void`

扩展激活入口。初始化日志、分词器、状态栏；注册 `LanguageModelChatProvider`；注册十条命令（设置 API Key、获取 API Key 网址、打开扩展设置、更新模型列表、重置会话路由、生成 Git 提交消息、中止生成、设置模型预设、查询/刷新 Go 套餐用量、设置代理 Base URL）；激活时非阻塞预热模型发现（fire-and-forget 调用 `prepareLanguageModelChatInformation()`，每次激活刷新模型列表，先拉取 models.dev 目录再拉取模型列表，失败仅记录日志）；首次安装时调用 `showWelcomeIfNeeded()` 显示欢迎页引导。

#### `piiaiproxy.setInferenceBaseUrl` 命令流程（代理 Base URL 覆盖）

将推理请求（聊天与 Git 提交消息生成）的 Base URL 覆盖为本地代理地址。先以 QuickPick（命令框）显示兼容性要求（本功能仅用于接入本地代理、并非接入第三方提供商；协议、路径、模型 ID、请求头必须与官方端点一致；若使用代理后遇到问题，提 Issue 前请先排除代理因素）和「我已知晓」/「取消」选项，选择「我已知晓」后才显示输入框（Esc/取消则直接返回）。输入框实时调用 `validateBaseUrl()` 校验；留空表示清除覆盖。设置写入 `piiaiproxy.inferenceBaseUrl`（machine 作用域，不随设置同步），仅影响推理请求，用量查询与模型列表仍访问官方地址。

#### `showWelcomeIfNeeded(context: vscode.ExtensionContext): Promise<void>`

检查是否已显示过欢迎页（通过 `globalState` 的 `WELCOME_SHOWN_KEY` 标记）。如果已标记或已有 API Key，直接返回；否则通过 `workbench.action.openWalkthrough` 命令打开 Walkthrough 页面并标记为已显示。静默处理异常，不阻塞扩展激活。

#### `deactivate(): void`

扩展停用。清理资源（日志 dispose）。

---

### 2.2 `src/provider.ts`

#### `class OpenCodeGoChatModelProvider implements LanguageModelChatProvider`

核心 Provider 类。

| 属性 | 类型 | 说明 |
| --- | --- | --- |
| `_lastRequestTime` | `number \| null` | 上次请求完成时间，用于延迟计算 |

#### `constructor(secrets: vscode.SecretStorage, statusBarItem: vscode.StatusBarItem)`

构造函数，接收密钥存储和状态栏条目。

#### `private _createFetchWithTimeout(requestTimeoutMs: number): typeof fetch`

创建 undici fetch 实例，设置自定义 `bodyTimeout` 防止流式响应中 TCP 空闲连接被提前关闭。回退到全局 `fetch`。

#### `private async _sendWithSessionFallback(send, rotateSession): Promise<Response>`

发送请求，当失败为上游提供方错误（`isUpstreamProviderFailureError()` 判定，#123：会话亲和路由可能把会话钉死在故障后端）时轮换 `x-opencode-session` 并用新会话 ID 重试一次；轮换后的 ID 由 `rotateSessionId()` 持久化，后续轮次自动使用。非上游错误原样抛出。主请求（三种 apiMode）与图片代理的每一轮 fetch 均经此包装。

#### 会话 ID 生命周期（由 `src/sessionRouting.ts` 提供）

`provideLanguageModelChatResponse()` 中：请求前 `resolveSessionId()` 解析会话 ID（已登记会话复用，否则新随机 UUID，**不立即登记**——登记键需包含 assistant 输出，请求前尚不存在）；响应成功结束后，若本轮使用的是未登记 ID，调用 `registerSessionId()` 按下一轮查表键登记；上游错误时经 `_sendWithSessionFallback()` 轮换。视觉代理轮次复用同一请求头对象，轮换自动生效。

#### `provideLanguageModelChatInformation(options, _token): Promise<LanguageModelChatInformation[]>`

获取可用的语言模型列表。参数类型为 `PrepareLanguageModelChatModelOptions`，委托给 `prepareLanguageModelChatInformation()`。

#### `provideTokenCount(_model, text, _token): Promise<number>`

计算文本或消息的 Token 数量。委托给 `countMessageTokens()`。

#### `provideLanguageModelChatResponse(model, messages, options, progress, token): Promise<void>`

核心方法：处理聊天请求，流式返回响应。包括模型配置获取（统一 `getCatalogModelConfig`）、API Key 验证、推理力度应用、temperature/top_p 注入（委托 `applyTemperaturePreset()`：默认 `default` 预设不发送任何温度参数，各模型沿用上游默认值；`supportsTemperature=false` 的模型如 gpt-6-luna 也一律不发送）、延迟控制、超时管理，以及按 `apiMode` 精确路由到 `/chat/completions`、`/responses`、`/v1/messages` 或 Gemini 的 `/models/{model}:streamGenerateContent?alt=sse`。

请求结束时会记录一条 `request.end` 日志，字段为本次请求的 token 用量与吞吐：`inputTokens`（prompt/input token）、`cachedTokens`（缓存命中 token）、`cacheMissTokens`（缓存未命中 token，provider 未提供时为 `null`）、`outputTokens`、`cacheHitRate`（`cachedTokens / inputTokens` 的百分比数值，保留一位小数，无法计算时为 `null`）、`cacheHitRateText`（同值的可读文本，如 `"83.4%"`，无法计算时为 `"n/a"`）、`timeToFirstTokenMs`（请求开始到首个输出 part 的毫秒数，无输出时为 `null`）、`generationDurationMs`（首个输出 part 到请求结束的毫秒数，无输出时为 `null`）、`outputTokensPerSecond`（`outputTokens / durationMs`，端到端吞吐，保留一位小数）、`generationTokensPerSecond`（`outputTokens / generationDurationMs`，纯生成吞吐，无首 token 时间时为 `null`）、`usageSource`（`stream` = 上游流式 usage、`estimated` = 客户端估算回退、`none` = 无数据）。四种 apiMode 的 `onUsage` 回调与回退分支都会写入本次请求的最终 usage，日志中不会出现 `NaN`/`Infinity`。Base URL 解析优先级为 `piiaiproxy.inferenceBaseUrl` 用户覆盖（代理）> 模型级 `provider.api` > 服务商级 `api` > 官方默认。四种协议分别由 `OpenaiApi`、`ResponsesApi`、`AnthropicApi`、`GoogleApi` 转换请求和解析流，之后统一处理图片代理拦截与错误。错误处理区分三种情况：用户取消（直接重新抛出原始错误）、超时（友好超时提示）、连接被终止（友好终止提示）。模型配置通过 `{ ...um }` 浅拷贝后再修改 thinking/temperature，防止并发会话间互相泄漏设置。

输出进度统一经过 `createPiiRestoreProgress()` 包装：文本 part 先经流式还原器处理，工具调用参数按 `piiaiproxy.piiTokenRestoreScope` 决定是否还原，`finally` 中 `flush()` 释放缓冲；`reportNativeUsage()` 仍使用原始 `progress` 报告 usage DataPart，不经过还原。

#### `private async _handleInterceptedToolCall(params): Promise<void>`

处理图片代理拦截。循环处理最多 `piiaiproxy.visionMaxRounds` 轮（默认 5）。每轮检测 API 实例的 `interceptedToolCall`，发出 thinking 块显示"正在根据图片提问：[问题]"，关闭 thinking 块后视觉模型输出以普通文本流式显示，并立即输出一个 `application/vnd.piiaiproxy.vision-tool-history+json` DataPart 保存调用 ID、参数、视觉结果和 OpenAI Chat 模式所需的 `reasoning_content`。单图调用 `callVisionModel()`，多图调用 `callVisionModelMulti()`，按当前协议追加工具调用与结果（Google 模式使用 `functionCall` + `functionResponse`，并注入 `skip_thought_signature_validator` 签名），注入 VS Code 原生工具 + ask_image（+ ask_with_multi_image 当 >=2 图时）供模型继续使用，保留 temperature/reasoning_effort 等原始参数；Responses 模式额外续传本轮捕获的 encrypted reasoning item。模型不再调用 ask_image/ask_with_multi_image 时退出循环。

- 视觉模型调用期间用户取消则跳过本轮。
- 每轮创建独立 AbortController，带独立超时。
- 每轮注入 VS Code 原生工具 + ask_image + ask_with_multi_image，确保模型可以混合使用。
- Anthropic 模式额外恢复 `system` 内容（`_systemContent`）和 `thinking`/`output_config` 参数（委托 `buildAnthropicThinkingConfig()`）。
- 第二轮及后续轮次请求体中显式设置 `tool_choice` 为 `"auto"`（OpenAI）或 `{ type: "auto" }`（Anthropic），确保模型可继续调用工具。
- Responses 模式的第二轮及后续请求继续使用 `store:false`、`/responses` 与扁平工具定义，并在 function call 前放回上一轮 encrypted reasoning item。
- 使用 `_resetStreamState()` 重置流状态，避免 `_completedToolCallIndices` 等状态在轮次间残留导致工具调用被跳过。
- `thinking`/`output_config` 由 `buildAnthropicThinkingConfig()` 统一构建：旧版模型发送 `{ type: "enabled" }` / `{ type: "disabled" }`，自适应模型（如 claude-haiku-5-5）发送 `{ type: "adaptive" }` 并把强度写入 `output_config.effort`；`supportsThinkingParam=false` 的模型（如 glm-5.3/glm-5.3-flash）在视觉轮次中同样省略该字段。

#### `private async ensureApiKey(): Promise<string | undefined>`

确保 API Key 存在于 SecretStorage 中，缺失时弹出输入框提示用户输入。

#### Base URL HTTP 安全检查

在发送请求前调用 `utils.ts` 的 `validateBaseUrl()` 验证 base URL：拒绝无法解析或非 HTTP(S) 协议的 URL；针对 `http:` 协议仅允许 localhost、127.0.0.1、::1、192.168.*、10.*、0.0.0.0 等本地/私有网络地址，远程端点强制使用 HTTPS。Provider 与 Git 提交生成共用同一校验逻辑，`piiaiproxy.setInferenceBaseUrl` 命令的输入框也使用该函数实时校验。

---

### 2.3 `src/catalogModels.ts`

#### `interface ModelMeta`

解析后的模型元数据。models.dev 可提供的字段全部为**必选**（含保守默认值）：`displayName`、`vision`、`reasoning`、`supportsDisablingReasoning`、`thinkingMode`、`supportedReasoningEfforts`、`defaultReasoningEffort`、`contextLength`、`maxOutputTokens`、`apiMode`、`supportsTemperature`、`supportsThinkingParam`、`toolCalling`、`baseUrl`、`cost`；可选字段：`thinkingBudget`、`status`。

#### `resolveModelMeta(providerId, modelId): ModelMeta`

统一合并链：`resolveFromCatalog()`（provider 条目 → 全局条目 → 保守默认值，逐字段兜底）后 `applyOverride()`（`MODEL_OVERRIDES[modelId]` 逐字段覆盖，写了的覆盖、没写的沿用）。若合并后的输出上限不小于上下文窗口，将有效输出上限降为 `min(65_536, floor(contextLength / 2))`，供模型声明和请求配置共用（#163）。

#### `buildCatalogModelInfo(providerId, modelId): LanguageModelChatInformation`

构建模型选择器条目。同时声明三个窗口相关字段：`maxInputTokens`（解析后的上下文长度）、`maxOutputTokens`（`resolveModelMeta()` 得出的有效输出上限）与 `maxContextWindowTokens`（同样取解析后的上下文长度，表示「输入 + 输出」的总窗口）。VS Code 1.139 起模型卡片的「Max context」优先使用 `maxContextWindowTokens`，缺失时才退回 `maxInputTokens + maxOutputTokens`；不声明该字段会把 1M 窗口模型（1M 输入 + 384K 输出）显示成 1.3M（issue #149）。旧版 VS Code 忽略该字段，行为不变。模型名为目录显示名（deprecated 模型额外前缀 `[Depr]`）；`detail` 显示 `Free`/`Paid` 档位徽标，tooltip 为「服务商 detail — 档位」。同时声明 `category`（`Free models`/`Paid models` + `MODEL_TIER_ORDER`）作为分区标题的尽力而为字段：支持该字段的 VS Code 版本会按档位分组，稳定版本忽略它但仍显示 `detail` 徽标并按 `provideModel.ts` 的 paid-first 顺序排列。推理强度枚举由 `buildReasoningEnum()` 生成：`disabled` 档在前、`none`/`disabled` effort 值归一为 `禁用思考` 档（已由 `resolveFromCatalog` 过滤，避免重复档）；`defaultReasoningEffort` 不在枚举内时回退到最高档（如 adaptive 模型的 `enabled` → `adaptive`）。当模型为 Responses 原生协议且未声明关闭档位（`supportsDisablingReasoning=false`）时不注入 `disabled` 档；当请求体不支持 `thinking` 字段（`supportsThinkingParam=false`，如 glm-5.3/glm-5.3-flash）时同样不注入 `disabled` 档，避免用户选择无效的禁用项。

#### `getModelTier(modelId): "free" | "paid"`

按 OpenCode Go 的命名约定划分选择器档位：ID 命中 `-free`（含 `-free` 后缀，如 `beam-free`、`hy4-flash-free`）返回 `"free"`，其余返回 `"paid"`。由 `scripts/test-provider-model-contract.mjs` 验证。

#### `MODEL_TIER_ORDER: Record<ModelTier, number>`

选择器档位顺序：`paid` 为 0、`free` 为 1，数值越小越靠前；`provideModel.ts` 用它把付费模型排在免费模型之前（同档内保持目录/API 顺序）。

#### `getCatalogModelConfig(modelId): OpenCodeGoModelItem`

构建请求配置（provider.ts 与 Git 提交生成共用）。含 `max_completion_tokens`（与模型声明共用 `resolveModelMeta()` 得出的有效输出上限）、`baseUrl`（模型级 `provider.api` 优先，缺失时回退服务商 `api`；Google 模型因此拿到 `/inference/go/google/v1beta`）、`supportsThinkingParam`（false 时 OpenAI 请求体省略 `thinking` 字段）、`thinking_budget`（`budget_tokens` 的 max）、`reasoning_effort`（仅真实强度档，`enabled`/`adaptive` 不发送）、`extra`（仅覆盖表）。

### 2.4 `src/modelOverrides.ts`

#### `interface ModelMetaOverride`

每模型覆盖项，**全部字段可选**（写什么覆盖什么）。在 `ModelMeta` 基础上额外提供 models.dev 无法表达的字段：`extra`（请求体参数，如 `reasoning_split`）、`thinkingBudget`、`includeReasoningInRequest`、`supportsThinkingParam`（false 时请求体不发送 `thinking` 字段）。

#### `const MODEL_OVERRIDES: Record<string, ModelMetaOverride>`

覆盖表（当前 12 条）：`minimax-m3`（adaptive + anthropic + `reasoning_split`）、`minimax-m2.7`（anthropic + `reasoning_split`）、`minimax-m2.5`（anthropic）、`claude-haiku-5-5`（adaptive + anthropic，仅支持自适应思考，强度经 `output_config.effort` 下发）、`qwen3.7-max`/`qwen3.7-plus`/`qwen3.6-plus`/`qwen3.5-plus`（anthropic）、`glm-5.2`（默认 effort=high）、`glm-5.3`/`glm-5.3-flash`（思考常开且上游拒绝 `thinking` 字段，仅发送 `reasoning_effort`）、`gemini-4-argon-contributor`（google 协议 + 思考常开低/中/高三档，默认 medium，不提供禁用思考）。

---

### 2.5 `src/types.ts`

#### `interface OpenCodeGoModelItem`

完整模型配置接口。

| 属性 | 类型 | 说明 |
| --- | --- | --- |
| `id` | `string` | 模型 ID |
| `owned_by` | `string` | 提供商 |
| `configId` | `string` (可选) | 配置 ID（保留兼容） |
| `displayName` | `string` (可选) | 显示名称 |
| `baseUrl` | `string` (可选) | 自定义 Base URL |
| `context_length` | `number` (可选) | 上下文长度 |
| `vision` | `boolean` (可选) | 是否支持视觉 |
| `max_completion_tokens` | `number` (可选) | 最大输出 Token (新标准) |
| `reasoning_effort` | `string` (可选) | 推理力度 |
| `enable_thinking` | `boolean` (可选) | 是否启用 thinking |
| `thinking_budget` | `number` (可选) | Thinking 预算 Token |
| `temperature` | `number \| null` (可选) | 温度参数；`undefined`/未设置表示请求不携带该字段（默认档位的行为） |
| `top_p` | `number \| null` (可选) | Top-p 采样 |
| `top_k` | `number` (可选) | Top-k 采样 |
| `min_p` | `number` (可选) | Min-p 采样 |
| `frequency_penalty` | `number` (可选) | 频率惩罚 |
| `presence_penalty` | `number` (可选) | 存在惩罚 |
| `repetition_penalty` | `number` (可选) | 重复惩罚 |
| `reasoning` | `object` (可选) | OpenRouter 推理配置 |
| `extra` | `Record<string, unknown>` (可选) | 额外请求体参数 |
| `family` | `string` (可选) | 模型系列 |
| `include_reasoning_in_request` | `boolean` (可选) | 是否在请求中包含推理内容 |
| `thinkingMode` | `"switchable" \| "always" \| "adaptive"` (可选) | 思考模式类型 |
| `supportsTemperature` | `boolean` (可选) | 是否支持设置 temperature/top_p，默认 true |
| `supportsThinkingParam` | `boolean` (可选) | 请求体是否允许携带 `thinking` 字段，默认 true；false 时省略（如 glm-5.3/glm-5.3-flash） |
| `useForCommitGeneration` | `boolean` (可选) | 是否用于提交消息生成 |
| `delay` | `number` (可选) | 模型专属请求延迟 |
| `apiMode` | `ApiMode` (可选) | API 模式：OpenAI Chat、Responses、Anthropic 或 Google Gemini |
| `supportsDisablingReasoning` | `boolean` (可选) | 目录是否声明 `none`/`disabled` effort 档；Responses 适配器据此决定能否发送 `reasoning.effort="none"` |
| `headers` | `Record<string, string>` (可选) | 自定义 HTTP 头 |

#### `type ApiMode`

`"openai" | "openai-responses" | "anthropic" | "google"` — 请求协议。`google` 对应 Gemini 原生 generateContent/streamGenerateContent 协议（#143）。

#### `interface ModelsResponse`

`{ object: string; data: ModelItem[] }` — 模型列表 API 响应。

#### `interface ModelItem`

`{ id, object?, created?, owned_by? }` — 单个模型条目。

#### `interface ModelPreset`

`{ id, label, temperature?, top_p? }` — 模型预设配置。`temperature` 省略或为 `null` 表示不发送该参数（内置 `default` 档位即如此），只有在需要覆盖上游默认值时才提供具体数值。

#### `interface RetryConfig`

`{ enabled, maxAttempts, intervalMs, backoffFactor, maxIntervalMs, statusCodes }` — 重试配置。

---

### 2.5b `src/temperaturePreset.ts`

#### `DEFAULT_PRESET_ID` / `CUSTOM_PRESET_ID`

`"default"` 是内置默认档位 ID（不发送 temperature/top_p）；`"custom"` 表示使用手动的 `piiaiproxy.temperature` / `piiaiproxy.top_p`。

#### `applyTemperaturePreset(um, presetId, presets, userTemperature, userTopP): void`

按当前预设就地写入 `um.temperature` / `um.top_p`。`supportsTemperature === false` 的模型一律置空（覆盖表优先于目录，如 gpt-6-luna，#152）；`default` 档位两者都不发送，模型沿用上游默认值（#151）；其他预设只发送预设温度、不发送 `top_p`；`custom` 模式使用手动设置，`top_p` 未配置时保持省略。由 `scripts/test-temperature-preset.mjs` 验证。

---

### 2.6 `src/commonApi.ts`

#### `interface StreamUsage`

`{ promptTokens, completionTokens, cacheHitTokens?, cacheMissTokens? }` — 流式用量信息。

#### `abstract class CommonApi<TMessage, TRequestBody>`

API 实现的抽象基类。

| 属性 | 类型 | 说明 |
| --- | --- | --- |
| `_toolCallBuffers` | `Map<number, {id?, name?, args}>` | 工具调用参数缓冲区 |
| `_completedToolCallIndices` | `Set<number>` | 已完成发射的工具调用索引 |
| `_hasEmittedAssistantText` | `boolean` | 是否已发射过助手文本 |
| `_hasEmittedText` | `boolean` | 是否已发射过文本 |
| `_hasEmittedThinking` | `boolean` | 是否已发射过推理内容 |
| `_emittedBeginToolCallsHint` | `boolean` | 是否已发射工具调用前导空格 |
| `_xmlThinkActive` | `boolean` | XML think 块解析中 |
| `_xmlThinkDetectionAttempted` | `boolean` | 是否尝试过 XML think 检测 |
| `_currentThinkingId` | `string \| null` | 当前推理内容 ID |
| `_systemContent` | `string \| undefined` | 系统提示内容 |
| `_modelId` | `string` | 模型 ID |
| `_onUsage` | `((usage: StreamUsage) => void) \| undefined` | 用量回调 |
| `interceptedToolCall` | `InterceptedToolCall \| null` | 被拦截的 ask_image 工具调用 |
| `_localImages` | `StoredImage[]` | 实例局部图片数据，请求结束随 GC 回收 |
| `_originalApiMessages` | `any[] \| null` | 转换后的原始 API 消息，用于构建多轮请求 |

#### `abstract convertMessages(messages, modelConfig): Promise<TMessage[]>`

将 VS Code 聊天消息转换为特定 API 格式的消息数组（**异步**，支持 MCP resource-link 图片解析）。modelConfig 新增 `vision` 字段，非视觉模型时自动替换图片为文本引用并存储图片数据。

#### `abstract prepareRequestBody(rb, um, options?): TRequestBody`

构建特定 API 的请求体。非视觉模型且存在图片时自动注入 `ask_image` 工具定义。

#### `abstract processStreamingResponse(responseBody, progress, token): Promise<void>`

处理特定 API 的流式响应。

#### `protected tryEmitBufferedToolCall(index, progress): Promise<void>`

当工具调用的名称和 JSON 参数都可用时，尝试发射缓冲的工具调用。跳过 `ask_image` 和 `ask_with_multi_image` 工具（由 provider 处理）。

#### `protected flushToolCallBuffers(progress, throwOnInvalid): Promise<void>`

清空所有工具调用缓冲区，发射剩余的工具调用。拦截 `ask_image` 和 `ask_with_multi_image` 存入 `interceptedToolCall`。

#### `public getStoredImage(imageIndex): StoredImage | undefined`

从实例的 `_localImages` 数组中按索引获取存储的图片数据。

#### `protected adjustReadFileParameters(toolName, parameters): Record<string, unknown>`

调整 `read_file` 工具的参数，根据配置自动扩增读取行数。

#### `protected _resetStreamState(): void`

重置可变流状态。必须在每次 `processStreamingResponse` 调用开始时调用，防止状态在轮次间残留（例如第一轮 → 视觉代理 → 第二轮）。清理内容包括：工具调用缓冲区、已发射索引、文本/推理发射标记、XML think 解析状态、被拦截工具调用。

#### `protected reportEndThinking(progress): void`

结束当前推理序列，向 VS Code 报告推理结束。

#### `protected generateThinkingId(): string`

生成唯一的推理内容 ID。

#### `protected reportThinkingDelta(text, progress): void`

立即将单个推理增量发射为 `LanguageModelThinkingPart`，不做缓冲或定时合并。与 VS Code 自带语言模型提供方一致：每个流式增量一次报告，推理内容随产生即时显示。

#### `protected processXmlThinkBlocks(content, progress): { emittedAny: boolean }`

解析 XML think 块 (`꽁...꽁`)，将推理内容与文本内容分离。

#### `protected processTextContent(content, progress): { emittedAny: boolean }`

处理普通文本内容，发射到进度报告器。

#### `static prepareHeaders(apiKey, apiMode, customHeaders?, sessionId?): Record<string, string>`

准备 HTTP 请求头。读取 `PIIAIPROXY_USER_AGENT` 环境变量覆盖 User-Agent（回退到 `VersionManager.getUserAgent()`；内部测试/应急用，非用户设置项）。Anthropic 模式使用 `x-api-key`，OpenAI 模式使用 `Bearer` 令牌。始终注入 `x-opencode-session`：传入 `sessionId` 时使用之，否则生成随机 UUID，确保所有推理请求都携带 OpenCode Go 要求的会话标识。

---

### 2.6b `src/sessionRouting.ts`

`x-opencode-session` 会话 ID 登记表（OpenCode Go 自 2026-09-05 起强制要求该头部，服务端用于会话亲和路由与 prompt 缓存优化）。核心思路：VS Code 不向 Language Model Provider 暴露会话标识，且会话首轮请求中没有任何足以无碰撞派生 ID 的信息——因此首轮请求使用随机 UUID，输出完成后以 `hash(模型 ID + 首条用户文本 + 本轮 assistant 输出)` 为键登记；后续轮次 Copilot Chat 会原样重发完整历史，从历史中提取相同键即可查回同一 UUID（跨轮次稳定、同开场白的不同会话自然分流）。登记表持久化于 `globalState`（键 `piiaiproxy.sessionRouting.v1`，激活时经 `initSessionRouting()` 恢复），条目按最后使用时间做 3 天滑动 TTL（活跃会话持续续期，超 3 天未用的条目在加载或查表时失效），插入序 LRU，上限 512 条。

#### `interface SessionResolution { sessionId: string; registered: boolean }`

会话 ID 解析结果：`sessionId` 为本次请求应携带的 ID；`registered` 为 true 时表示来自登记表（无需在本轮结束后重新登记）。

#### `initSessionRouting(storage): void`

激活时从 `globalState` 恢复登记表（须在任何请求解析会话 ID 之前调用），超过 3 天 TTL 的条目在加载时丢弃，记录 `sessionRouting.init` 日志（含 restored/expired 数量）。之后的每次写入（登记/查表 touch/轮换/清空）自动异步持久化。

#### `resolveSessionId(modelId, messages): SessionResolution`

解析本次请求的会话 ID。历史中已有首条用户文本 + 首条 assistant 文本（即第二轮及以后）时按锚点查表复用；否则（首轮、无用户文本）返回新随机 UUID 且 `registered: false`。

#### `registerSessionId(modelId, messages, turnOutput, sessionId): void`

将本轮使用的会话 ID 登记到**下一轮查表将提取的同一键**下（`hash(模型 ID + 首条用户文本 + 首条 assistant 文本)`）：本轮历史中已有 assistant 消息时（重启/LRU 逐出后的未命中重建）用历史首条 assistant 文本，真第一轮时用本轮输出（它即下一轮历史的首条 assistant）。仅在 `resolveSessionId()` 未命中（`registered === false`）的本轮成功结束后调用。

#### `rotateSessionId(modelId, messages): string`

生成新随机 UUID 并（当历史已可识别会话时）重新登记，用于上游提供方错误后的轮换重试——会话亲和可能把会话钉死在故障后端（#123），换 ID 即换后端。首轮（历史中尚无 assistant 输出）无法预先登记，由本轮结束后的 `registerSessionId()` 兜底。

#### `resetSessionRouting(): number`

清空全部登记（返回清除条数），由 `piiaiproxy.resetSessionRouting` 命令触发，作为用户逃离劣化后端的手动逃生口。

#### `isUpstreamProviderFailureError(err): boolean`

从请求派发抛出的错误中判定上游提供方故障：HTTP 5xx，或 400 且响应体含 `api_error` 且含 `upstream`/`error from provider`（#123 观测到的签名）。401（鉴权）、429（限流）、内容审核拒绝等不匹配，维持既有处理路径。

---

### 2.7 `src/apiModelList.ts`

#### `getApiModelEntries(apiKey): Promise<ApiModelEntry[]>`

从固定控制面 `https://opencode.ai/zen/go/v1/models` 拉取完整模型条目（`id`、`type`、`name`、`limit`、`capabilities`、`modalities`、`api`、`recommended_api` 等）并缓存 1 分钟（不再使用目录的推理 base，修复 #144）。API 不可用时返回上次缓存，无缓存时返回空数组。内部 `fetchApiModelList()` 使用 10 秒 `AbortSignal.timeout(10000)`，超时后记录警告并抛出普通 `Error`（非 AbortError）以保留调用方缓存；无 `id` 的条目被丢弃。

#### `getApiModelIds(apiKey): Promise<Set<string>>`

基于 `getApiModelEntries()` 返回可用模型 ID 的 Set，保留原有调用约定。

#### `isChatApiModel(model): boolean`

判断 API 条目是否为聊天模型：`type` 缺失或为 `"chat"` 时返回 true；`embedding`、`decision` 等非聊天类型返回 false。

#### `apiModelToCatalogEntry(model): ModelsDevEntry | undefined`

把 `/models` 条目转换为 models.dev 形状的目录条目，供 `modelsDev.registerProviderModelEntries()` 注册。非聊天或无效条目返回 `undefined`。转换规则：

- `recommended_api` 命中聊天协议端点时使用该端点，否则按 `chat-completions` → `responses` → `messages` → `generate-content` → `interactions` 顺序回退；端点 `sdk.aisdk` 写入 `provider.npm`（缺失时按端点推断 `@ai-sdk/openai-compatible` / `@ai-sdk/openai` / `@ai-sdk/anthropic` / `@ai-sdk/google`），`base_url` 写入 `provider.api`，从而让 `deduceApiModeFromCatalog()` 选择正确协议。
- `limit`、`modalities`（含 `image/`/`video/` MIME → `attachment`）、`capabilities.tools.supported`、`capabilities.temperature`、`capabilities.structured_output`、`cost.text` 直接映射。
- `capabilities.reasoning`：`toggle` 生成 `{"type":"toggle"}`（排在 effort 前，确保可关闭思考）、`effort` 生成 `{"type":"effort","values":[...]}`、`budget.max` 生成 `{"type":"budget_tokens","max":N}`；`default.value` 写入 `default_reasoning_effort`。

由 `scripts/test-api-model-catalog.mjs` 验证 `/models` 解析、非聊天条目过滤、转换/注册以及 `resolveModelMeta()` / `buildCatalogModelInfo()` 的协议、limit、reasoning、vision 与温度覆盖。

#### `isApiFetchSuccessful(): boolean`

返回最近一次 API 模型列表拉取是否成功。模型提供者据此决定是否应用 API 过滤，以及在成功但返回空列表时清空陈旧的补充条目。

#### `clearApiModelCache(): void`

清除缓存的 API 模型条目和 `lastFetchSuccess` 状态。由 `resetAutoDiscoveryState()` 在强制刷新时调用，确保后续调用重新拉取最新模型列表。

---

### 2.8 `src/modelsDev.ts`

#### `interface ModelsDevEntry`

`{ id, name?, family?, reasoning?, reasoning_options?, default_reasoning_effort?, tool_call?, structured_output?, temperature?, attachment?, modalities?, limit?, provider?, cost? }` — models.dev 数据库中单个模型条目的接口。`default_reasoning_effort` 仅由 API 派生的补充条目使用（models.dev 通过 effort 顺序表达默认值）。

#### `ensureModelsDevLoaded(): Promise<void>`

从 `https://models.dev/catalog.json` 下载完整模型目录并构建内存索引（完整 ID → 条目 + 短 ID → 条目 + provider → 条目）。内部 `fetchCatalog()` 采用三级回退链：官方源（10 秒超时）→ 镜像（`piiaiproxy.modelsDevMirrorUrl`，30 秒超时，携带 `platform: pii-ai-proxy-copilot` 与可选 `x-mirror-token` 请求头）→ 硬编码兜底目录快照（`HARDCODED_CATALOG`，含完整模型元数据与真实 provider `api`）。1 分钟缓存 TTL（短 TTL 兼作 VS Code 启动时多个并发 `activate()` 调用的去重窗口，同时保证每次激活/刷新均重新拉取目录）。镜像/兜底命中时 `lastLoadFailed=true`，按 1 分钟间隔持续重试官方源，官方恢复后自动切回；兜底命中且内存已有旧目录数据时保留旧数据（比硬编码列表更新），仅更新重试时机。失败时静默保留旧缓存，首次无缓存时初始化为空 Map。

#### `getMirrorConfig(): { url?: string; token?: string }`

读取 `piiaiproxy.modelsDevMirrorUrl` / `piiaiproxy.modelsDevMirrorToken` 设置，规范化镜像 URL（以 `/` 结尾时自动补 `catalog.json`），未配置时返回空对象。

#### `fetchJson(url, timeoutMs, headers?): Promise<{ data: CatalogData; bytes: number }>`

带超时的 JSON 拉取：`AbortSignal.timeout` 超时后记录 `modelsDev.fetch.timeout` 警告并抛出普通 `Error`（非 AbortError）以保留调用方缓存。返回解析后的目录及原始字节数（供日志统计）。

#### `logLoadSummary(source, start, data)`

目录加载汇总日志 `modelsDev.load`：记录最终来源（official/mirror/hardcoded/failed）、整条回退链耗时、providers 数与 Go 模型数；官方源命中为 info，回退源与失败为 warn 以便在输出面板中一眼定位。

#### `lookupModelDevEntry(apiModelId): ModelsDevEntry | undefined`

按 API 模型 ID 查找 models.dev 全局目录元数据。匹配策略：1) 完整 models.dev ID 精确匹配，2) 短 ID（斜杠后最后一段）匹配，3) 后缀匹配。

#### `getCatalogProvider(providerId): CatalogProvider | undefined`

按服务商 ID 获取目录条目（含 `api` URL、`env`、`npm`、`models`）。

#### `getCatalogProviderBaseUrl(providerId, fallbackUrl): string`

获取服务商级 API 基础 URL（来自目录 `api` 字段，规范化去尾部斜杠并补 `/`）。目录未加载或服务商缺失时返回传入的 fallback。注意该字段目前指向协议专属推理 base（`/inference/go/openai/v1`），不能用于控制面端点。

#### `getCatalogModelBaseUrl(providerId, modelId, fallbackUrl): string`

获取单个模型的推理 Base URL：模型条目的 `provider.api`（如 `/inference/go/google/v1beta`）优先于服务商级 `api`，两者都缺失时回退到 fallback。目录把不同协议拆到不同 base 后，这是让 Gemini 走 Google 原生路由、Claude 走 Anthropic base 的关键（#143）；`catalogModels.resolveFromCatalog()` 使用该函数填充 `ModelMeta.baseUrl`。

#### `getCatalogProviderModelEntry(providerId, modelId): ModelsDevEntry | undefined`

获取服务商专属的模型条目（provider 条目优先于全局条目，含 `reasoning_options`、`interleaved`、`cost` 等）。真实目录条目优先；目录未收录时回退到 `registerProviderModelEntries()` 注册的 API 补充条目。

#### `getCatalogProviderModelIds(providerId): string[]`

获取服务商提供的全部模型 ID 列表：先返回目录条目，再追加 API 补充条目中目录未收录的 ID；均未加载时返回空数组。

#### `registerProviderModelEntries(providerId, entries): void`

注册从服务商实时 API 发现、但 models.dev 目录尚未收录的模型（通常是外部启用的模型）。整批替换该服务商上一次的补充条目；相同 ID 的真实目录条目始终优先。

#### `clearProviderModelEntries(providerId?): void`

清除 API 补充条目；省略 `providerId` 时清除全部。由 `resetAutoDiscoveryState()` 在强制刷新时调用。

#### `inferThinkingMode(entry) / inferSupportsDisablingReasoning(entry) / inferReasoningEfforts(entry) / inferDefaultReasoningEffort(entry) / inferVision(entry) / inferThinkingBudget(entry)`

从目录条目推断：思考模式（`reasoning_options` 非空 → switchable，空但 `reasoning=true` → always；与 Chat/Anthropic 协议关闭思考的方式 `thinking` 标志解耦）、思考强度列表（`effort` 类型 values）、默认强度（`default_reasoning_effort` 优先，否则最高档）、视觉能力（`attachment`/`modalities`）、思考预算（`budget_tokens` 的 min/max）。`inferSupportsDisablingReasoning()` 判断目录是否声明 `none`/`disabled` effort 档（或 toggle 型开关），**仅**由 Responses 协议适配器用于决定是否发送 `reasoning.effort="none"`：未声明关闭档位的 Responses 模型不发该值，避免端点拒绝；Chat/Anthropic 协议不受影响。

#### `clearModelsDevCache(): void`

清除缓存的 models.dev 目录数据（重置 `metadataMap`、`shortIdMap`、`providersMap`、`cacheTimestamp` 和 `lastLoadFailed`）。由 `resetAutoDiscoveryState()` 在强制刷新时调用，确保下次查询重新拉取最新目录。

#### `deduceApiModeFromCatalog(modelId, adapterNpm?, entry?)`

根据 `models.dev` 适配器包解析 API 格式：`@ai-sdk/openai` → `"openai-responses"`、`@ai-sdk/openai-compatible` → `"openai"`、`@ai-sdk/anthropic` → `"anthropic"`、`@ai-sdk/google` / `@ai-sdk/google-vertex` → `"google"`。调用方先选择模型级 `provider.npm`，缺失时继承服务商 `npm`；未识别或旧目录缺失适配器信息时才使用 family 启发式兜底（`gemini`/`gemma` → google，`claude` → anthropic，`qwen` 按版本区分）。由 `scripts/test-api-mode.mjs` 验证四协议映射和旧目录兼容行为。

---

### 2.9 `src/provideModel.ts`

#### `prepareLanguageModelChatInformation(options, _token, _secrets): Promise<LanguageModelChatInformation[]>`

获取模型信息列表。模型列表以 `models.dev` 目录为主：`runCatalogPass()` 以 catalog 的 `opencode-go` provider 全量模型构建列表。自动发现开启时，先拉取 API `/models` 完整条目并把目录未收录的聊天模型注册为补充条目（使用 API 声明的协议、limit、reasoning、modalities 等元数据），再按 API 列表过滤可用性；目录条目与 API 补充条目中同一 ID 以目录为准。`piiaiproxy.extraModels` 中的 ID 在此过滤之后并入，因此不受 API 可用性影响。API 不可用时显示目录全量。刷新频率由 `piiaiproxy.modelsDevUpdateInterval` 控制（默认 1 分钟）：该值充当限速器，去重 VS Code 启动时多个并发 `activate()` 调用产生的刷新，同时保证每次激活与超过间隔的模型选择器打开都会刷新。目录不可用（加载失败且无缓存）时返回空列表，待下次拉取恢复。扩展每次激活时由 `extension.ts` 非阻塞调用本函数预热刷新。

#### `runCatalogPass(secrets): Promise<LanguageModelChatInformation[] | null>`

目录加载失败时返回 null（保持旧缓存）；否则注册 API 补充模型、合并 `piiaiproxy.extraModels` 中用户强制加入的模型 ID（绕过目录与 API 可用性过滤，元数据仍走目录解析链）、按付费优先/免费在后排序（`MODEL_TIER_ORDER`，同档保持目录/API 顺序）、构建 Go 模型列表并记录 `models.discovery` 日志（含 `catalogCount` / `apiCount` / `extraCount` / `availableCount`）。`extraModels` 用于 API 可用但未在 `/models` 响应当中列出的模型（例如在 OpenCode 侧外部启用的 `gpt-6.1-sol`）。

#### `resetAutoDiscoveryState(): void`

重置所有缓存状态：清除 `cachedDiscoveredInfos`、`isUpdatingModelsDev` 等内部状态，并调用 `clearApiModelCache()`、`clearModelsDevCache()` 和 `clearProviderModelEntries()` 一并清空 API 模型列表、models.dev 目录缓存和 API 补充条目。由 `piiaiproxy.updateModelList` 命令在强制刷新时调用。

---

### 2.10 `src/provideToken.ts`

#### `const BaseTokensPerMessage = 3`

每条消息的基础 Token 数。

#### `const BaseTokensPerName = 1`

每个名称的基础 Token 数。

#### `countMessageTokens(text, modelConfig): Promise<number>`

计算消息的总 Token 数。支持 `LanguageModelTextPart`、`LanguageModelDataPart`（图片/二进制）、`LanguageModelToolCallPart`、`LanguageModelToolResultPart`、`LanguageModelThinkingPart`；视觉历史和 Responses encrypted reasoning 两种私有 DataPart 只承担协议回放状态，不按普通二进制重复估算。

#### `textTokenLength(text): Promise<number>`

使用 tiktoken 分词器计算文本的 Token 数。

#### `countToolTokens(tools): Promise<number>`

计算工具定义的总 Token 数。

#### `calculateImageTokenCost(dataUrl): number`

基于图片尺寸计算 Token 成本。使用 512px 磁贴算法：基础 85 Token + 每磁贴 170 Token。

#### `calculateNonImageBinaryTokens(byteLength): number`

计算非图片二进制数据的 Token 成本（约 0.75 Token/字节）。

---

### 2.11 `src/utils.ts`

#### `interface ParsedModelId`

`{ baseId: string; configId?: string }` — 解析后的模型 ID。

#### `getModelProviderId(model): string`

从模型对象中提取提供商 ID，依次检查 `owned_by`、`provide`、`provider`、`ownedBy`、`owner`、`vendor` 字段。

#### `normalizeUserModels(models): OpenCodeGoModelItem[]`

规范化用户自定义模型列表，为每个模型设置 `owned_by` 字段。

#### `parseModelId(modelId): ParsedModelId`

解析模型 ID，按 `::` 分隔为 `baseId` 和 `configId`。

#### `mapRole(message): "user" | "assistant" | "system"`

将 VS Code 消息角色映射为字符串角色。

#### `resolveToolMode(options?): string | undefined`

优先读取官方 `ProvideLanguageModelChatResponseOptions.toolMode`，并在缺失时回退到旧版 `modelOptions.toolMode`。

#### `convertToolsToOpenAI(options?): { tools?, tool_choice? }`

将 VS Code 工具定义转换为 OpenAI 函数工具定义，并按 `resolveToolMode()` 结果映射 `tool_choice`。

#### `convertToolsToResponses(options?): { tools?, tool_choice? }`

将 VS Code 工具定义转换为 OpenAI Responses 扁平函数工具定义，并沿用相同的工具选择逻辑。

#### `createRetryConfig(): RetryConfig`

从 VS Code 设置中读取重试配置。

#### `getInferenceBaseUrlOverride(): string`

读取 `piiaiproxy.inferenceBaseUrl`（trim 后），返回空字符串表示未配置。Provider 与 Git 提交生成在解析 base URL 时以此优先于模型目录 baseUrl。

#### `validateBaseUrl(baseUrl): string | undefined`

校验 base URL 的 HTTP 安全性（被 Provider、Git 提交生成与设置命令共用）：URL 无法解析或协议非 HTTP(S) 时返回「无效的 Base URL 配置」错误消息；`http:` 协议仅允许 localhost、127.0.0.1、::1/[::1]、192.168.*、10.*、172.16-31.*、0.0.0.0 等本地/私有地址，远程端点返回「请使用 HTTPS」错误消息；合法时返回 `undefined`。由 `scripts/test-base-url.mjs` 验证。

#### `executeWithRetry<T>(fn, retryConfig): Promise<T>`

使用指数退避策略执行可重试的异步操作。

#### `isRetryableError(error, retryableStatusCodes): boolean`

判断错误是否可重试（网络错误 + 指定 HTTP 状态码）。

#### `isImageMimeType(mimeType: unknown): boolean`

安全判断未知 MIME 类型是否为图片；缺失或非字符串值返回 `false`。

#### `RESOURCE_LINK_MIME` / `isResourceLinkMimeType(mimeType): boolean`

MCP 工具结果 resource-link 的 MIME 类型常量 `application/vnd.code.resource-link` 及判断函数。MCP 服务器返回 `resource`/`resource_link` 类型（无内联 blob）的图片时，VS Code 以该 MIME 的 `LanguageModelDataPart`（内容为 JSON `{ uri, underlyingMimeType? }`）传入工具结果。

#### `parseResourceLinkData(data): ParsedResourceLink | null`

解析 MCP resource-link data part 的 JSON 载荷，返回 `{ uri, underlyingMimeType? }`，非法载荷返回 null。

#### `guessImageMimeTypeFromUri(uri): string | undefined`

从 resource URI 路径扩展名（`.png`/`.jpg`/`.gif`/`.webp`/`.bmp`）推断图片 MIME 类型。

#### `resolveResourceLinkToImage(data): Promise<{ data, mimeType } | null>`

解析 MCP resource-link data part 并尝试读取实际图片字节（通过 `vscode.workspace.fs.readFile` 读取 `vscode-chat-response-resource://` 等 URI，VS Code 为其注册了文件系统提供者，会话存活期间可读）。非图片或读取失败返回 null。

#### `createDataUrl(part): string`

从 `LanguageModelDataPart` 创建 Base64 Data URL。

#### `arrayBufferToBase64(buffer): string`

将 Uint8Array 转换为 Base64 字符串。

#### `isToolResultPart(part): boolean`

判断是否为 `LanguageModelToolResultPart`。

#### `collectToolResultText(part): string`

收集工具结果中的文本内容。

#### `tryParseJSONObject(text): { ok: true, value } | { ok: false }`

安全尝试解析 JSON 对象字符串。

---

### 2.12 `src/vision/types.ts`

#### `interface StoredImage`

`{ data: Uint8Array; mimeType: string }` — 存储的图片数据，用于 ask_image 工具。

#### `interface InterceptedToolCall`

`{ id: string; name: string; args: { imageIndex?: number; imageIndices?: number[]; query: string } }` — 被拦截的 ask_image 或 ask_with_multi_image 工具调用信息。`query` 是模型对图片的具体提问。`imageIndex` 用于单图，`imageIndices` 用于多图对比。

#### `const ASK_IMAGE_TOOL_DEF`

ask_image 工具定义的 OpenAI 格式（`type: "function"`），包含 `imageIndex` 和 `query` 参数签名。

#### `const ASK_IMAGE_TOOL_NAME`

`"ask_image"` — ask_image 工具名称常量。

#### `const ASK_WITH_MULTI_IMAGE_TOOL_DEF`

`ask_with_multi_image` 工具的 OpenAI 格式工具定义（`type: "function"`），包含 `imageIndices`（number[]）和 `query` 参数签名。支持多张图片的同时传入，模型可用此工具进行对比、差异分析等需要同时看多图的场景。

#### `const ASK_WITH_MULTI_IMAGE_TOOL_NAME`

`"ask_with_multi_image"` — ask_with_multi_image 工具名称常量。仅在 `_localImages.length >= 2` 时注入。

#### `const DEFAULT_VISION_PROMPT`

默认的图片分析提示词（未设置自定义查询时使用）。

---

### 2.13 `src/vision/imageProxy.ts`

#### `callVisionModel(imageData, mimeType, visionModelId, query, token, progress?): Promise<string>`

调用视觉模型回答关于图片的查询。先通过 `vscode.lm.selectChatModels()` 按完整模型 ID（`vendor/id`，如 `piiaiproxy/qwen3.8-plus`）精确匹配视觉代理模型，失败时按裸 ID 后缀回退匹配（兼容 `piiaiproxy.visionProxyModel` 配置的裸 ID，如 `qwen3.8-plus`），多提供者同名时优先本扩展的 `piiaiproxy` 模型。发送图片+查询文本，收集流式回答返回，并可通过 `progress` 实时转发 `LanguageModelTextPart`。与旧版 `describe_image` 不同，`query` 参数来自模型的 `ask_image` 工具调用，允许针对性提问（如"按钮是什么颜色？"）。支持 thinking 模式配置，通过 `piiaiproxy.visionProxyThinking` 设置控制，开启时发送 `reasoning_effort="high"`，关闭时发送 `reasoning_effort="disabled"`。

#### `callVisionModelMulti(images, visionModelId, query, token, progress?): Promise<string>`

多图版本的视觉模型调用。将多张图片的 `LanguageModelDataPart` 和 query 文本放在同一条消息中发送给视觉模型，使其可以同时看到所有图片进行比较分析。支持流式输出转发。

---

### 2.14 `src/vision/historyCodec.ts`

#### `serializeVisionToolHistory(entry): Uint8Array` / `deserializeVisionToolHistory(data): VisionToolHistoryEntry | null`

将一个已完成的 `ask_image`/`ask_with_multi_image` 调用及视觉结果编码为可持久化 JSON，并在读取时严格校验版本、工具名、参数和结果字段。

#### `toOpenAIVisionToolMessages(entry): OpenAIChatMessage[]`

重建 OpenAI 标准 `assistant.tool_calls` + `tool` 消息，保留 DeepSeek 需要的 `reasoning_content`。

#### `toResponsesVisionToolItems(entry): ResponsesInputItem[]`

重建 OpenAI Responses 标准 `function_call` + `function_call_output` input items。

#### `toAnthropicVisionToolMessages(entry): AnthropicMessage[]`

重建 Anthropic 标准 `assistant.tool_use` + `user.tool_result` 消息。

#### `toGoogleVisionToolMessages(entry): GoogleContent[]`

重建 Google Gemini 标准 `model.functionCall` + `user.functionResponse` 内容块；回放的 `functionCall` 附带 `skip_thought_signature_validator`，满足 Gemini 3+ 对签名回放的要求。

---

### 2.15 `src/vision/historyPart.ts`

#### `createVisionToolHistoryPart(entry): vscode.LanguageModelDataPart`

创建专用 MIME 的响应 DataPart，使 VS Code 能将视觉工具历史带入下一轮上下文。

#### `parseVisionToolHistoryPart(part): VisionToolHistoryEntry | null`

识别并解析视觉工具历史 DataPart，忽略普通图片、usage 等其它 DataPart。

---

### 2.16 `src/goUsage.ts`

#### `type UsageFetchStatus`

`"ok" | "unauthorized" | "error"` — 最近一次用量拉取的结果。401 单独标记（有效 key 但无 Go 套餐）。

#### `interface GoUsageWindow`

`{ percent: number; resetsAt?: string }` — 单个用量窗口（rolling/weekly/monthly），percent 为 0-100 使用率，resetsAt 为 ISO 重置时间。

#### `interface GoUsageResult`

`{ rolling?; weekly?; monthly?; useBalance? }` — Go 套餐用量快照，窗口缺失时字段省略。

#### `parseWindow(raw): GoUsageWindow | undefined`

宽容解析单个窗口对象：接受 `percent`/`usagePercent`/`usage_percent` 与 `resetsAt`/`resetAt`（ISO 字符串）/`reset_in_sec`/`resets_in_seconds`（秒数转 ISO）字段变体；解析失败返回 undefined。

#### `fetchGoUsage(apiKey): Promise<GoUsageResult>`

从固定控制面 `https://opencode.ai/zen/go/v1/usage` 拉取用量（Bearer 认证，10 秒 `AbortSignal.timeout` 超时；不再使用目录推理 base，修复 #144）。顶层结构宽容解包（`usage` / `windows` / 平铺字段均可）；非 2xx 时抛出带 `status` 属性的 Error（401 由调用方识别为无 Go 套餐）。日志：成功时输出 `goUsage.fetch.ok`（info，含 url/durationMs/各窗口百分比/useBalance），超时输出 `goUsage.fetch.timeout`（warn），JSON 解析失败输出 `goUsage.fetch.parseError`（error）。

#### `getGoUsageCached(apiKey, force?): Promise<GoUsageResult | null>`

获取用量：缓存新鲜（5 分钟 TTL）时直接返回；`force=true` 时绕过 TTL 强制拉取（显式刷新用）。失败时保留旧缓存并记录 `lastFetchStatus`（`ok`/`unauthorized`/`error`），静默降级。日志：每次失败恰好一条 warn——401 输出 `goUsage.fetch.unauthorized`（无 Go 套餐），其余输出 `goUsage.fetch.failed`（含 status/error）。

#### `getUsageSnapshot(): GoUsageResult | null`

同步读取缓存快照（状态栏 tooltip 渲染用，不触发拉取）。

#### `getUsageFetchStatus(): UsageFetchStatus`

最近一次拉取结果状态（供 checkUsage 命令区分 401 无套餐与一般失败）。

#### `formatResetDuration(iso): string`

将 ISO 重置时间格式化为紧凑倒计时（"2H13M"、"45M"）。

#### `formatUsageSummary(usage): string`

构建一行摘要（"5h: 65% · 7d: 30% · 30d: 12%"），供 checkUsage 命令的信息通知使用。

---

### 2.17 `src/statusBar.ts`

#### `initStatusBar(context, secrets): vscode.StatusBarItem`

创建状态栏条目（name 为 "Go Usage"），主文本初始为 "Go --"。设置条目 `command` 为 `piiaiproxy.checkUsage`（点击条目即刷新用量）；保存 SecretStorage 引用并启动 Go 用量后台轮询（`startUsagePolling`），注册配置变化监听（`piiaiproxy.showUsageInTooltip`/`piiaiproxy.usageRefreshInterval` 变化时重启轮询并重渲染状态栏文本与 tooltip）与轮询定时器 dispose。

#### `isUsageTooltipEnabled(): boolean`

读取 `piiaiproxy.showUsageInTooltip` 配置（默认 true），仅控制 tooltip 中的用量区块。

#### `getUsageRefreshIntervalMs(): number`

读取 `piiaiproxy.usageRefreshInterval`（分钟）并夹取到 1-60，换算为毫秒。

#### `updateStatusBarGoUsageText(statusBarItem): void`

更新状态栏主文本为 5H 窗口用量（`$(symbol-numeric) Go 5H 65%`），无缓存数据时显示 `$(symbol-numeric) Go --`。（模块内使用）

#### `refreshGoUsage(): Promise<void>`

后台刷新 Go 用量（fire-and-forget）：无 API Key 或已有刷新在途时直接返回（无 key 时输出 `goUsage.poll.skip` debug 日志）；从 SecretStorage 读取 key 后调用 `getGoUsageCached()`，成功后重渲染状态栏文本与 tooltip。`usageRefreshInFlight` 标志防并发。

#### `stopUsagePolling() / startUsagePolling(): void`

停止/启动轮询定时器。轮询无条件启用（状态栏主文本依赖用量数据），`startUsagePolling` 先停旧定时器，立即触发一次刷新后按配置间隔定时刷新，输出 `goUsage.poll.start`/`goUsage.poll.stop`（debug，含 intervalMs）。

#### `formatTokenCount(value): string`

格式化 Token 数为人类可读格式 (K/M/B)（tooltip 渲染用）。

#### `updateContextStatusBar(messages, tools, statusBarItem, modelConfig): Promise<void>`

更新状态栏：主文本刷新为 Go 用量，tooltip 显示累计 Token 与用量区块。新对话时重置累计计数器。返回估算输入 Token 数（供 fallback usage）。

#### `updateStatusBarWithApiPrompt(statusBarItem): void`

API 返回用量数据后重渲染状态栏（主文本 = Go 用量，tooltip = 累计 Token）。

#### `resetCumulativeCounters(): void`

重置所有累计 Token 计数器与最近请求吞吐（VS Code 启动和新对话时调用）。（模块内使用）

#### `recordUsage(usage: StreamUsage): void`

将流式用量累计到全局计数器。

#### `recordRequestThroughput(usage, timing): void`

记录刚结束请求的吞吐，供 tooltip 展示：`timing.durationMs` 为端到端耗时，`timing.generationDurationMs` 为首个输出 part 到结束的耗时（无输出时为 `null`）。端到端吞吐无法计算或输出 token 为 0 时清空指标，避免显示过期数据。

#### `appendGoUsageTooltipLines(lines): void`

将 Go 套餐用量区块追加到 tooltip 行数组：配置关闭或无缓存时直接返回；存在至少一个窗口时每个窗口一行（`5H——65%` / `周——30%` / `月——12%`，标签与百分比之间用全角破折号 `——` 连接，无标题行无空行分隔）+ 5h 窗口重置倒计时行（"五小时窗口将在 2H13M 后重置"，`resetsAt` 缺失或解析失败时跳过）。

#### `updateCumulativeTooltip(statusBarItem): void`

更新状态栏工具提示：累计输入/输出 Token 数、缓存命中率、最近一次请求的吞吐（纯生成与端到端 tok/s，无数据时省略该行），以及（启用且有缓存时）Go 套餐用量区块。

#### `refreshGoUsageNow(): Promise<GoUsageResult | null>`

强制立即刷新 Go 用量（`piiaiproxy.checkUsage` 命令与点击状态栏使用）：调用 `getGoUsageCached(apiKey, true)` 绕过 TTL 强制拉取，完成后重渲染 tooltip 并返回结果。

---

### 2.18 `src/logger.ts`

#### `class Logger`

| 方法 | 说明 |
| --- | --- |
| `init()` | 创建 VS Code `LogOutputChannel("piiaiproxy")` |
| `debug(tag, data)` | 输出 DEBUG 级别日志 |
| `info(tag, data)` | 输出 INFO 级别日志 |
| `warn(tag, data)` | 输出 WARN 级别日志 |
| `error(tag, data)` | 输出 ERROR 级别日志 |
| `sanitizeHeaders(headers)` | 脱敏敏感 HTTP 头 (Authorization, x-api-key 等) |
| `dispose()` | 清理输出通道 |

#### `export const logger = new Logger()`

单例导出。

---

### 2.19 `src/localize.ts`

#### `l10n(key): string`

获取当前语言的本地化字符串。当前支持简体中文 (`zh-cn`)，回退到英文 key。

#### `l10nFormat(template, ...args): string`

格式化本地化字符串，替换 `{0}`, `{1}` 等占位符。

新增本地化键：

- `"Plain HTTP is only allowed for localhost or private network addresses. Use HTTPS for remote endpoints."` — Base URL 安全验证错误提示

---

### 2.20 `src/versionManager.ts`

#### `class VersionManager`

| 静态方法 | 说明 |
| --- | --- |
| `getVersion(): string` | 获取扩展版本号（从 `package.json` 读取，使用正确扩展 ID `pii-protect.pii-ai-proxy-copilot` 而非旧值 `my-company.pii-ai-proxy-copilot`） |
| `getUserAgent(): string` | 构建 User-Agent 字符串（被 `CommonApi.prepareHeaders()` 用作回退 User-Agent） |
| `getClientInfo(): { name, version, author }` | 获取客户端信息 |

---

### 2.21 `src/openai/openaiTypes.ts`

#### `interface OpenAIToolCall`

`{ id, type: "function", function: { name, arguments } }` — OpenAI 工具调用。

#### `interface OpenAIFunctionToolDef`

`{ type: "function", function: { name, description?, parameters? } }` — OpenAI 函数工具定义。

#### `interface OpenAIChatMessage`

`{ role, content?, name?, tool_calls?, tool_call_id?, reasoning_content? }` — OpenAI 聊天消息。

#### `interface ChatMessageContent`

`{ type: "text" | "image_url", text?, image_url? }` — 多模态消息内容。

#### `type OpenAIChatRole`

`"system" | "user" | "assistant" | "tool"` — 聊天角色。

#### `interface ReasoningDetailCommon`

`{ id, format, index? }` — 推理详情公共接口。

#### `interface ReasoningSummaryDetail extends ReasoningDetailCommon`

`{ type: "reasoning.summary", summary }` — 推理摘要。

#### `interface ReasoningEncryptedDetail extends ReasoningDetailCommon`

`{ type: "reasoning.encrypted", data }` — 加密推理内容。

#### `interface ReasoningTextDetail extends ReasoningDetailCommon`

`{ type: "reasoning.text", text, signature? }` — 推理文本。

#### `type ReasoningDetail = ReasoningSummaryDetail | ReasoningEncryptedDetail | ReasoningTextDetail`

推理详情联合类型。

---

### 2.22 `src/openai/openaiApi.ts`

#### `class OpenaiApi extends CommonApi<OpenAIChatMessage, Record<string, unknown>>`

#### `constructor(modelId: string)`

构造函数，传入模型 ID。

#### `async convertMessages(messages, modelConfig): Promise<OpenAIChatMessage[]>`

将 VS Code 消息转换为 OpenAI 格式（**异步**）。支持文本、图片、工具调用、工具结果、推理内容的消息转换。modelConfig 新增 `vision` 字段，非视觉模型时自动替换图片为文本引用并存储图片数据；**视觉模型时保留工具结果（`LanguageModelToolResultPart`）内的图片 `LanguageModelDataPart`，转换为 `image_url` content 与文本合并为多模态 content 数组发送**（如内置 `view_image` 工具返回的图片）；**MCP 工具返回的 resource-link（`application/vnd.code.resource-link`）data part 会被解析并通过 `resolveResourceLinkToImage()` 读取为实际图片，视觉模型直接发送、非视觉模型存入 `_localImages` 供 `ask_image` 代理使用，解析失败时以文本形式提示 URI**。**`reasoning_content` 回传规则**：`includeReasoningInRequest` 为 true 时，assistant 消息只要携带推理内容**或工具调用**就设置 `reasoning_content`（无推理时为空字符串）——DeepSeek 思考模式要求携带 `tools` 参数的请求中，工具调用回合的 assistant 消息必须回传该字段（即使为空），缺失会在后续请求触发 400（`The reasoning_content in the thinking mode must be passed back to the API`）。

#### `prepareRequestBody(rb, um?, options?): Record<string, unknown>`

构建 OpenAI 请求体。设置 temperature、top_p、max_tokens、reasoning_effort（adaptive 模式时跳过）、thinking 模式（支持 `{ type: "enabled" }`、`{ type: "adaptive" }` 和关闭用 `{ type: "disabled" }`；`supportsThinkingParam=false` 的模型省略该字段，思考强度仅由 `reasoning_effort` 控制）、stop、tools、tool_choice 以及各种惩罚参数和 extra 参数。非视觉模型且存在图片时自动注入 `ask_image` 工具定义。Extra 参数合并前过滤保留键（`model`, `messages`, `stream`, `temperature`, `top_p`, `max_tokens`, `max_completion_tokens`, `tools`, `tool_choice`, `stop`, `reasoning_effort`, `thinking`, `top_k`, `min_p`, `frequency_penalty`, `presence_penalty`, `repetition_penalty`, `stream_options`, `reasoning` 等），冲突时 `logger.warn()` 记录。

#### `processStreamingResponse(responseBody, progress, token): Promise<void>`

处理 OpenAI SSE 流式响应。逐行解析 `data:` 前缀的 SSE 事件，处理 `[DONE]` 标记，解析 usage 用量信息，委托 `processDelta()`。注册取消回调：`token.onCancellationRequested` 时调用 `reader.cancel()` 立即中断流式读取。在 `finally` 块中 dispose 该回调，防止多次调用 `processStreamingResponse` 时回调累积。

#### `private processDelta(delta, progress): Promise<boolean>`

处理单个 stream delta。按序处理：推理内容 → XML think 块 → 文本内容 → 工具调用。支持 `reasoning_details` 数组（OpenRouter 格式）。

#### `async *createMessage(model, systemPrompt, messages, baseUrl, apiKey, signal?): AsyncGenerator<{ type: "text"; text: string }>`

非流式聊天消息生成器（用于 Git 提交生成）。发送 HTTP 请求后 yield 文本块。注册取消回调：`signal.addEventListener("abort")` 时调用 `reader.cancel()` 立即中断流。

---

### 2.22b `src/openai/responsesApi.ts`

#### `class ResponsesApi extends CommonApi<ResponsesInputItem, ResponsesRequestBody>`

独立的 OpenAI Responses 协议适配器。`convertMessages()` 将 VS Code 文本、图片、工具调用与工具结果转换为 typed input Items；工具结果图片使用 `function_call_output.output` 的 `input_text`/`input_image` 数组，并还原视觉历史及 encrypted reasoning 私有 DataPart。`prepareRequestBody()` 映射 `max_output_tokens`、`reasoning`、`include`、扁平 function tools（`strict:false`）及协议专属 extra 保留键；仅当模型声明支持（`supportsDisablingReasoning=true`）时才在禁用思考时发送 `reasoning.effort="none"`，否则省略 reasoning 控制并记录日志（模型按自身默认行为思考）。

#### `processStreamingResponse(responseBody, progress, token): Promise<void>`

解析 Responses SSE 类型事件：文本 delta、推理 delta、function call item/arguments、completed/incomplete/failed/error 与 usage。工具以 `output_index` 复用 `CommonApi` 缓冲和 `LanguageModelToolCallPart` 发射逻辑；完整 reasoning item 会被捕获并输出为 `application/vnd.piiaiproxy.responses-reasoning+json` DataPart，供当前图片代理下一轮和未来会话轮次无状态续传；terminal failure 直接抛错而不是吞掉。由 `scripts/test-responses-api.mjs` 验证消息/图片/工具转换、请求体、跨 chunk SSE、工具单次发射、usage 映射与 encrypted reasoning 回放。

#### `takeCapturedReasoningItems(): ResponsesInputItem[]`

取出并清空最近一轮 Responses 流中捕获的 encrypted reasoning items，供 provider 在同一次图片代理循环的下一轮请求中放回。

#### `async *createMessage(model, systemPrompt, messages, baseUrl, apiKey, signal?): AsyncGenerator<{ type: "text"; text: string }>`

为 Git 提交消息生成发送 `store:false` 的 `/responses` 流式请求，使用顶层 `instructions` 和 typed input Items，并从 `response.output_text.delta` 逐块返回文本；失败事件直接抛错，取消时同步中止 reader。

### 2.22c `src/openai/responsesState.ts`

校验 Responses reasoning output item 的 `id`、`summary` 与 `encrypted_content`，并用专用 VS Code DataPart MIME 编解码，使 `store:false` 请求不依赖服务端保存响应状态。

### 2.22d `src/openai/responsesTypes.ts`

声明 Responses 的输入文本/图片、助手输出、reasoning、`function_call`、`function_call_output`、扁平工具、请求体、usage 与流事件类型。

---

### 2.23 `src/anthropic/anthropicTypes.ts`

#### `type AnthropicRole`

`"user" | "assistant"`

#### `interface AnthropicTextBlock`

`{ type: "text", text }` — 文本块。

#### `interface AnthropicImageBlock`

`{ type: "image", source: { type: "base64", media_type, data } }` — 图片块。

#### `interface AnthropicThinkingBlock`

`{ type: "thinking", thinking, signature? }` — 推理块。

#### `interface AnthropicToolUseBlock`

`{ type: "tool_use", id, name, input }` — 工具使用块。

#### `interface AnthropicToolResultBlock`

`{ type: "tool_result", tool_use_id, content, is_error? }` — 工具结果块。`content` 为字符串或 `(AnthropicTextBlock | AnthropicImageBlock)[]` 块数组（支持工具结果内嵌图片）。

#### `type AnthropicContentBlock`

文本 | 图片 | 推理 | 工具使用 | 工具结果的联合类型。

#### `interface AnthropicMessage`

`{ role, content: string | AnthropicContentBlock[] }` — Anthropic 消息。

#### `interface AnthropicRequestBody`

Anthropic 请求体。包含 `model`, `messages`, `max_tokens`, `system`, `stream`, `temperature`, `top_p`, `top_k`, `thinking`, `output_config`, `tools`, `tool_choice` 等字段。`output_config.effort`（low/medium/high/xhigh/max）用于 Claude 5.x 自适应思考模型控制思考深度。

#### `interface AnthropicToolDefinition`

`{ name, description?, input_schema? }` — Anthropic 工具定义。

#### `type AnthropicToolChoice`

`{ type: "auto" } | { type: "any" } | { type: "tool"; name } | { type: "none" }`

#### `interface AnthropicStreamChunk`

流式响应块的完整定义。包含 `type`（8 种事件类型）、`message`、`content_block`、`delta`、`usage`、`error` 等字段。

---

### 2.24 `src/anthropic/anthropicApi.ts`

#### `class AnthropicApi extends CommonApi<AnthropicMessage, AnthropicRequestBody>`

#### `constructor(modelId: string)`

构造函数，传入模型 ID。

#### `async convertMessages(messages, modelConfig): Promise<AnthropicMessage[]>`

将 VS Code 消息转换为 Anthropic 格式（**异步**）。系统消息提取到 `_systemContent`。支持文本、图片、工具使用、工具结果、推理内容。使用 `content` 块数组格式。modelConfig 新增 `vision` 字段，非视觉模型时自动替换图片为文本引用并存储图片数据；**视觉模型时保留工具结果内的图片 `LanguageModelDataPart`，转换为 `image` block（base64 source）与文本合并为 `tool_result` 块数组发送**（如内置 `view_image` 工具返回的图片）；**MCP 工具返回的 resource-link（`application/vnd.code.resource-link`）data part 会被解析并通过 `resolveResourceLinkToImage()` 读取为实际图片，视觉模型直接发送、非视觉模型存入 `_localImages` 供 `ask_image` 代理使用，解析失败时以文本形式提示 URI**。**签名 thinking 块回放**：Claude 5.x 要求回放的 `thinking` 块必须带有效 `signature`（否则 400 `messages.N.content.M.thinking.signature: Field required`），而 VS Code 的 `LanguageModelThinkingPart` 只携带文本。转换器只重建由 `parseThinkingSignaturePart()` 从隐藏 DataPart 读出的带签名块（置于内容块最前），普通 thinking 文本一律丢弃、不再伪造 `"Next step."`（`includeReasoningInRequest=false` 时连签名块也丢弃）。**多条工具结果合并**：Anthropic 协议要求一条 assistant `tool_use` 消息对应的所有 `tool_result` 必须放在紧随的同一条 user 消息中；VS Code 可能将每个工具结果作为独立消息传入（每条含一个 `LanguageModelToolResultPart`），转换器将连续出现的纯工具结果消息（无文本/图片/vision history）缓冲暂存，在遇到其他消息或消息列表末尾时合并为单条 user 消息（含全部 `tool_result` 块），避免 400 "tool_use ids were found without tool_result blocks immediately after" 错误（修复 issue #87）。由 `scripts/test-anthropic-tool-result-merge.mjs` 验证合并行为，`scripts/test-anthropic-thinking-signature.mjs` 验证签名回放。

#### `buildAnthropicThinkingConfig(um?): { thinking?, output_config? }`

构建 Anthropic `thinking` / `output_config` 字段。`supportsThinkingParam=false` 的模型返回空对象（请求体省略 `thinking` 字段）；关闭思考时返回 `{ thinking: { type: "disabled" } }`；自适应模型（`thinkingMode === "adaptive"` 或内部 `reasoning_effort === "adaptive"` 标记，如 claude-haiku-5-5、minimax-m3）返回 `{ thinking: { type: "adaptive" } }`，且当选中的是可映射强度（low/medium/high/xhigh/max）时附带 `{ output_config: { effort } }`；其余模型保持旧版 `{ thinking: { type: "enabled", budget_tokens: 8192 } }`。Claude 5.x 拒绝旧版 `enabled` + `budget_tokens` 形式（400 `"thinking.type.enabled" is not supported for this model`），必须改用自适应思考 + `output_config.effort`。`prepareRequestBody()` 与 `provider.ts` 的视觉代理轮次均复用该函数。

#### `prepareRequestBody(rb, um?, options?): AnthropicRequestBody`

构建 Anthropic 请求体。设置 max_tokens、system、temperature、top_p、top_k、thinking/output_config（委托 `buildAnthropicThinkingConfig()`，自适应模型发送 `{ type: "adaptive" }` 并将强度写入 `output_config.effort`；`supportsThinkingParam=false` 的模型省略该字段）、tools（转换为 Anthropic 格式）、tool_choice（auto/any/none）以及 extra 参数。非视觉模型且存在图片时自动注入 `ask_image` 工具定义。Extra 参数合并前过滤保留键（`model`, `messages`, `stream` 等，含 `thinking`、`output_config`），冲突时 `logger.warn()` 记录。

#### `processStreamingResponse(responseBody, progress, token): Promise<void>`

处理 Anthropic SSE 流式响应。逐行解析 `data:` 前缀的 SSE 事件，委托 `processAnthropicChunk()`。注册取消回调：`token.onCancellationRequested` 时调用 `reader.cancel()` 立即中断流式读取。在 `finally` 块中 dispose 该回调，防止多次调用 `processStreamingResponse` 时回调累积。

#### `private processAnthropicChunk(chunk, progress): Promise<void>`

处理 Anthropic 流式块。支持的事件类型：

- `ping` — 忽略
- `error` — 记录错误
- `message_start` — 消息元数据
- `message_delta` — 停止原因和用量
- `content_block_start` — 块开始（text/thinking/tool_use）；thinking 块开始时重置 `_thinkingBlockText`/`_thinkingBlockSignature` 并置 `_inThinkingBlock=true`
- `content_block_delta` — 增量内容（text_delta/thinking_delta/input_json_delta/signature_delta）；`thinking_delta` 追加到 `_thinkingBlockText`，`signature_delta` 追加到 `_thinkingBlockSignature`
- `content_block_stop` / `message_stop` — thinking 块结束时若有签名，通过 `createThinkingSignaturePart()` 上报隐藏 DataPart（供下一轮带签名回放），随后清空缓冲区

#### `async *createMessage(model, systemPrompt, messages, baseUrl, apiKey, signal?): AsyncGenerator<{ type: "text"; text: string }>`

非流式消息生成器（Anthropic 模式，用于 Git 提交生成）。注册取消回调：`signal.addEventListener("abort")` 时调用 `reader.cancel()` 立即中断流。

#### 私有字段

- `_thinkingBlockText` / `_thinkingBlockSignature` — 当前 thinking 块累积的文本与签名；`_inThinkingBlock` 标记当前内容块是否为 thinking 块。`_resetStreamState()` 覆写以在每轮开始时清空这三项，避免签名跨轮泄漏。

---

### 2.24b `src/anthropic/thinkingSignature.ts`

#### `const ANTHROPIC_THINKING_SIGNATURE_MIME`

`application/vnd.piiaiproxy.anthropic-thinking+json` — 跨轮携带 Anthropic 签名 thinking 块的私有 DataPart MIME。Claude 5.x 拒绝无签名回放，而 `LanguageModelThinkingPart` 只带文本，故签名需走此 DataPart。

#### `interface AnthropicThinkingSignature`

`{ thinking: string; signature: string }` — 签名覆盖的精确 thinking 文本与 API 返回的不透明签名。

#### `serializeThinkingSignature(entry): Uint8Array` / `deserializeThinkingSignature(data): AnthropicThinkingSignature | null`

序列化/反序列化并校验（`version===1`、两字段均为字符串且 `signature` 非空），无效输入返回 `null`。

#### `createThinkingSignaturePart(entry): LanguageModelDataPart` / `parseThinkingSignaturePart(part): AnthropicThinkingSignature | null`

创建/解析隐藏 DataPart；`parseThinkingSignaturePart()` 对非本 MIME 的 DataPart 返回 `null`。由 `scripts/test-anthropic-thinking-signature.mjs` 做编解码与 `convertMessages` 回放闭环测试。

### 2.25 `src/gitCommit/commitMessageGenerator.ts`

#### `let commitGenerationAbortController: AbortController | undefined`

全局中止控制器。

#### `const DEFAULT_PROMPT`

默认提示词模板。包含 `system`（系统提示，强调直接输出 commit 信息、不包含任何前言和解释）、`user`（用户输入模板）、`styleReference`（风格参考模板，含语言匹配指令）。

#### `generateCommitMsg(secrets, scm?): Promise<void>`

入口函数。检测 Git 扩展和仓库，对多仓库场景进行选择，调用 `generateCommitMsgForRepository()`。

#### `orchestrateWorkspaceCommitMsgGeneration(secrets, repos): Promise<void>`

多仓库编排。筛选有变化的仓库，0/1/多仓库分别处理。

#### `filterForReposWithChanges(repos): Promise<any[]>`

筛选出有 Git 变更的仓库。

#### `promptRepoSelection(repos): Promise<any>`

弹出 QuickPick 让用户选择仓库（支持"全部生成"）。

#### `generateCommitMsgForRepository(secrets, repository): Promise<void>`

为单个仓库生成提交消息。显示进度条，支持取消。

#### `ensureApiKey(secrets): Promise<string | undefined>`

确保 API Key 存在。

#### `performCommitMsgGeneration(secrets, gitDiff, inputBox, repoPath?): Promise<void>`

核心生成逻辑。构建 prompt（含自定义提示词、最近提交风格、用户输入、diff 内容），支持 `auto` 语言模式（由模型根据历史 commit 风格自动推断），根据 catalog 的 `apiMode` 创建 OpenAI Chat、OpenAI Responses、Anthropic 或 Google Gemini API 实例，流式输出提交消息到 InputBox（文本经 `PiiStreamRestorer` 还原 token，结束时 `flush()`），Base URL 与聊天请求共用解析逻辑：`piiaiproxy.inferenceBaseUrl` 用户覆盖（代理）> 模型级 `provider.api` > 服务商 `api` > 官方默认，发送前经 `validateBaseUrl()` 校验。支持通过配置 `piiaiproxy.commitIncludeCommitDiff` 控制风格参考中是否包含历史提交的实际代码变更（默认关闭）。支持通过配置 `piiaiproxy.commitAttachContextFiles`（默认开启）控制是否将仓库根目录的 `AGENTS.md` 和 `README.md` 内容附加到 prompt 中作为额外上下文。在选择模型配置后浅拷贝（`{ ...config }`）再修改 `enable_thinking` 和 `max_completion_tokens`，防止对共享的自动发现配置缓存的突变；只有 catalog 声明 `none`/`disabled` 档位时才为提交生成关闭 reasoning。

#### `abortCommitGeneration(): void`

中止提交消息生成。

#### `extractCommitMessage(str): string`

从生成的文本中提取提交消息（移除代码块标记）。

#### `removeThinkTags(text): string`

移除文本中的 `<think>...</think>` 标签。

---

### 2.26 `src/gitCommit/gitUtils.ts`

#### `interface GitCommit`

`{ hash, shortHash, subject, author, date }` — Git 提交信息。

#### `checkGitRepo(cwd): Promise<boolean>`

检查当前目录是否为 Git 仓库。

#### `checkGitInstalled(): Promise<boolean>`

检查 Git 是否已安装。

#### `checkGitRepoHasCommits(cwd): Promise<boolean>`

检查 Git 仓库是否有提交记录。

#### `searchCommits(query, cwd): Promise<GitCommit[]>`

搜索 Git 提交记录（支持 hash 回退搜索）。

#### `getGitDiff(repoPath): Promise<string | undefined>`

获取 Git Diff。优先 staged diff (`git diff --cached`)，回退 unstaged diff (`git diff`)，使用 `-U1` 减少上下文行数，限制最多 500 行。

#### `interface GetRecentCommitsOptions`

`{ includeDiff?: boolean; maxDiffLinesPerCommit?: number }` — 获取最近提交的选项。

#### `getRecentCommits(repoPath, count, options?): Promise<string>`

获取最近的提交标题作为风格参考。可通过 `options.includeDiff` 启用包含每次提交的实际代码变更（diff），通过 `options.maxDiffLinesPerCommit` 控制每个提交 diff 的最大行数（默认 50）。diff 使用 `-U1` 减少上下文行数，避免两处改动之间夹杂不必要的未变更内容。

#### `limitDiffLines(diff, maxLines): string`

限制 diff 行数，超出时添加截断标记。

---

### 2.27 `src/tokenizer/tokenizerManager.ts`

#### `class TokenCache`

简单 LRU 缓存。

| 属性/方法 | 说明 |
| --- | --- |
| `cache` | `Map<string, number>` — 缓存存储 |
| `maxSize` | 最大条目数 (5000) |
| `maxSizeBytes` | 最大字节数 (5MB) |
| `currentSize` | 当前大小 |
| `get(key)` | 获取缓存值，更新最近使用 |
| `set(key, value)` | 设缓存值，超出限制时驱逐最久未使用的条目 |

#### `class TokenizerManager`

| 静态方法 | 说明 |
| --- | --- |
| `initialize(extensionPath)` | 设置扩展路径并获取单例 |
| `setExtensionPath(path)` | 设置扩展路径 |
| `getInstance()` | 获取单例实例 |

| 实例方法 | 说明 |
| --- | --- |
| `getTokenizer()` | 获取或创建 tiktoken 分词器实例（o200k_base） |
| `countTokens(text)` | 使用缓存和分词器计算文本 Token 数 |

#### `export const tokenizerManager = TokenizerManager.getInstance()`

导出的单例实例。

---

### 2.28 `src/tokenizer/imageUtils.ts`

#### `getImageDimensions(base64): { width, height }`

从 Base64 图片字符串中获取尺寸。根据 MIME 类型分发到不同解析函数。

#### `getMimeType(base64): string`

通过读取文件头字节判断图片类型（JPEG/GIF/WebP/PNG）。

#### `getPngDimensions(base64): { width, height }`

解析 PNG 图片尺寸（读取 IHDR 块）。

#### `getGifDimensions(base64): { width, height }`

解析 GIF 图片尺寸（读取逻辑屏幕描述符）。

#### `getJpegDimensions(base64): { width, height }`

解析 JPEG 图片尺寸（扫描 SOF0/SOF1/SOF2 标记）。

#### `getWebPDimensions(base64String): { width, height }`

解析 WebP 图片尺寸（支持 VP8/VP8L/VP8X 格式）。

---

### 2.29 `src/endpoints.ts`

#### `const OFFICIAL_CONTROL_PLANE_BASE_URL = "https://opencode.ai/zen/go/v1/"`

OpenCode Go 控制面固定地址。用量（`/usage`）与模型列表（`/models`）请求必须使用该地址：目录的 `providers["opencode-go"].api` 现在指向协议专属推理 base（`/inference/go/openai/v1`），其下没有 `/usage` 与 `/models` 路由；推理代理设置也只影响推理请求。由 `scripts/test-control-plane-base.mjs` 回归验证（#144）。

---

### 2.30 `src/google/googleTypes.ts`

Gemini generateContent 协议类型（仅覆盖适配器使用的子集）：

- `GoogleInlineData` — `{ mimeType, data }`，base64 内联二进制。
- `GoogleFunctionCall` / `GoogleFunctionResponse` — 工具调用与结果；`functionResponse.response` 为结构化对象，`parts` 可携带工具返回的图片（Gemini 3+）。
- `GooglePart` — `text` / `thought` / `thoughtSignature` / `inlineData` / `functionCall` / `functionResponse`。
- `GoogleContent` — `{ role: "user" | "model", parts }`。
- `GoogleSystemInstruction`、`GoogleThinkingConfig`（`thinkingBudget` / `thinkingLevel` / `includeThoughts`）、`GoogleGenerationConfig`、`GoogleFunctionDeclaration`（`parametersJsonSchema`）、`GoogleTool`、`GoogleToolConfig`、`GoogleRequestBody`、`GoogleUsageMetadata`、`GoogleCandidate`、`GoogleGenerateContentResponse`。
- `const SKIP_THOUGHT_SIGNATURE_VALIDATOR = "skip_thought_signature_validator"` — Gemini 3+ 回放 `functionCall` 时缺少原始 `thoughtSignature` 的官方哨兵值。

---

### 2.31 `src/google/googleApi.ts`

#### `class GoogleApi extends CommonApi<GoogleContent, GoogleRequestBody>`

Google Gemini 原生协议适配器。端点由调用方拼为 `{base}/models/{model}:streamGenerateContent?alt=sse`，鉴权沿用网关的 Bearer + `x-opencode-session`。

#### `convertMessages(messages, modelConfig): Promise<GoogleContent[]>`

将 VS Code 消息转换为 Gemini contents：

- `system` 消息收集到实例的 `_systemContent`，请求时写入 `systemInstruction`。
- `user` 消息的文本与图片 → `{ text }` / `{ inlineData }`；视觉模型的工具结果图片放入 `functionResponse.parts`。
- `assistant` 消息的 thinking → `{ text, thought: true }`，文本 → `{ text }`，工具调用 → `functionCall` + `thoughtSignature: skip_thought_signature_validator`。
- 工具结果 → 独立 `user` content 中的 `functionResponse`（`id`/`name`/`response.content`）。
- 非视觉模型（`vision=false`）复刻 `ask_image` 代理：图片存入 `_localImages`，原文替换为强指令文本，并记录 `_hasImages`。
- 已持久化的视觉工具历史经 `toGoogleVisionToolMessages()` 重放。

#### `prepareRequestBody(rb, um, options?): GoogleRequestBody`

构建 `generationConfig`（temperature/topP/topK/maxOutputTokens/stopSequences/thinkingConfig，`supportsTemperature=false` 时省略温度）、`systemInstruction`、`tools[].functionDeclarations`（VS Code 工具 + ask_image 系列，JSON Schema 写入 `parametersJsonSchema`）与 `toolConfig`（`AUTO`/`ANY`/`NONE`）。`um.extra` 中的非保留键合并到顶层。

#### `processStreamingResponse(responseBody, progress, token): Promise<void>`

解析 Gemini SSE：`thought: true` 的文本直接发射为 `LanguageModelThinkingPart`；普通文本发 `LanguageModelTextPart`；完整 `functionCall` 直接发 `LanguageModelToolCallPart`（ask_image/ask_with_multi_image 转存 `interceptedToolCall`）；`inlineData` 输出仅记录日志。`usageMetadata` 为累计值，仅在流结束时上报一次：输入 = `promptTokenCount + toolUsePromptTokenCount`，输出 = `candidatesTokenCount + thoughtsTokenCount`，缓存命中 = `cachedContentTokenCount`。`promptFeedback.blockReason` 抛出可读错误。

#### `private processChunk(chunk, progress): void`

处理单个 SSE chunk；见上。非 `STOP` 的 `finishReason` 记录 `google.stream.finish` 警告。

#### `private processFunctionCall(call, progress): void`

发射或拦截完整 functionCall；首次工具调用前按需补一个空格文本，保持与 OpenAI 适配器一致的分隔行为。

#### `private reportUsage(usage): void`

把 `GoogleUsageMetadata` 换算为 `StreamUsage` 并回调 `onUsage`。

#### `createMessage(model, systemPrompt, messages, baseUrl, apiKey, signal?): AsyncGenerator<{ type: "text"; text: string }>`

Git 提交消息生成用的文本流：构造 contents + systemInstruction，POST `:streamGenerateContent?alt=sse`，只 yield 非 thought 文本。

#### `buildGoogleThinkingConfig(um?): GoogleThinkingConfig | undefined`

把思考设置映射到 Gemini：`low/medium/high` → `thinkingLevel` + `includeThoughts: true`；`minimal` 原样；`xhigh/max` → `high`；未指定/enabled/adaptive → 仅 `includeThoughts: true`（使用模型默认档）；`enable_thinking=false` → 仅关闭思考摘要（Gemini 4 无法真正关闭思考）。由 `scripts/test-google-api.mjs` 覆盖。

### 2.32 `src/piiSanitizer.ts`

#### `interface PiiRedactionOptions`

脱敏选项：`enabled`（总开关）、`replacement`（占位符，默认 `<REDACTED>`）、`customPatterns`（用户自定义正则数组）、`knownSecrets`（可选，来自密钥文件的字面值数组；出现即整体替换）、`tokenize`（可选，启用后每个不同原值分配唯一 token 而非固定占位符）、`vault`（`tokenize` 为 true 时使用的 `PiiTokenVault`；缺省则退回固定占位符）。

#### `type PiiCategory`

脱敏类别：`api_key` | `authentication` | `private_key` | `jwt` | `email` | `phone` | `ssn` | `payment_card` | `private_ip` | `secret` | `file_secret` | `custom`。

#### `interface PiiFinding`

单条脱敏发现：`category`（类别）、`path`（请求 JSON 路径；直接文本内容为空串）、`count`（命中次数）、`sample`（可选，掩码样例：保留首尾少量字符与 `@`/`.`/`-` 等分隔符，其余折叠为 `*`，用于判断命中是否真实）、`contexts`（可选，最多 2 条、每条最多 160 字符的上下文片段）、`messageExcerpt`（可选，包含该命中的完整值文本，命中已替换为占位符；超过 600 字符时以首个命中为中心截取并加省略号，用于查看 PII 在消息中的位置）。所有字段都不保存原始值。

#### `interface PiiSanitizationResult<T>`

脱敏结果：`value`（脱敏后的载荷）、`redactionCount`（总脱敏次数）、`tokenizedCount`（其中使用还原 token 的次数；token 化关闭时为 0）、`findings`（发现明细）、`privateKeyDetected`（是否在载荷中出现过 PEM 私钥头，即使该值先被密钥文件规则替换、私钥块缺少结尾或脱敏总开关关闭，也会置为 `true`，供上层触发私钥告警）。

#### `containsPrivateKeyHeader(text): boolean`

判断文本是否包含任意 PEM 私钥头（`-----BEGIN … PRIVATE KEY-----`，覆盖 `RSA`/`EC`/`OPENSSH`/`DSA`/`ENCRYPTED` 前缀以及 `PGP PRIVATE KEY BLOCK`）。只看头部，不要求存在 `-----END`，因此被截断的私钥同样能被发现。

#### `sanitizePiiPayload<T>(input, options): PiiSanitizationResult<T>`

递归遍历字符串、数组与对象：字符串先替换密钥文件中的已知值（`file_secret`，任意位置整体替换，样例仅显示掩码与长度），再经内部 `redactString()` 依次替换私钥块、JWT、Bearer 令牌、常见 API Key、`key: value` 形式的认证字段、邮箱、电话、SSN、信用卡与私网 IPv4，最后应用 `options.customPatterns`；认证字段规则只替换“像凭据”的值（`isCredentialAssignment()`/`isCredentialValue()`）：裸关键字（`apiKey`、`password`）跳过类型标注（`string`、`string | undefined`、`string[]`、`Record<…>`）与引用（`process.env.OPENAI_API_KEY`、`this.config.token`），避免把 `apiKey: string` 这类源码改成 `apiKey: <REDACTED>`；带前缀的限定名（`DB_PASSWORD`、`OPENAI_API_KEY`、`AWS_SECRET_ACCESS_KEY`，即环境变量/配置文件写法）被视为真实配置值，任何非空值都会被脱敏（包括 `letmein` 这类无数字的单词），而 `MAX_RETRIES`/`TOKEN_COUNT`/`password_hash` 等非凭据名不受影响；；Bearer 规则要求方案后为 ≥16 字符且含数字/符号（或 ≥32 字符）的值，避免把 “JWT Flow” 这类描述误判，`Authorization: Bearer` 等方案词本身不脱敏；邮箱规则跳过 RFC 2606/6761 保留域名（`example.com/org/net`、`.test`、`.invalid`、`.localhost`）；信用卡规则先用 `\b(?:\d[- ]*?){13,19}\b` 定位 13-19 位数字串，再由 `isPaymentCard()` 校验：剥离分隔符后必须为 13-19 位、不以 `0` 开头、非全同数字，且通过 Luhn 校验（`passesLuhn()`），因此哈希、ID、时间戳、占位符与文件名中的数字串不会被误报。敏感键名（`apiKey`/`authorization`/`password`/`token` 等，见 `isSensitiveKey()`）的非空字符串值整体替换为占位符。token 化开启（`options.tokenize` 且提供 `vault`）时，每次替换改用 `PII_<类别>_<8位hex>` 形式的唯一 token：同一原值复用同一 token，不同原值使用不同 token，敏感键分支使用 `PII_SECRET_*`；`contexts` 与 `messageExcerpt` 也按 token 截取并以 token 作为高亮锚点。每条发现附带 `sample` 掩码样例（由 `maskMatch()` 生成）、最多 2 条 `contexts` 上下文片段（由 `buildContexts()` 从脱敏后的字符串截取）以及 `messageExcerpt` 全文摘录（由 `buildExcerpt()` 生成：不超过 600 字符时保留完整消息，超长时以首个命中为中心截取并加省略号），便于在仪表板中定位命中位置。私钥规则覆盖全部 PEM 私钥标签（`PRIVATE KEY`、`RSA`/`EC`/`OPENSSH`/`DSA`/`ENCRYPTED PRIVATE KEY`、`PGP PRIVATE KEY BLOCK`），完整块整体替换；只有头部没有 `-----END` 时从头部替换到文本末尾，宁可多删也不放行；同时 `containsPrivateKeyHeader()` 在替换前检查原文本，命中即把 `privateKeyDetected` 置为 `true`（敏感键名分支也会检查其值）。`options.enabled` 为 `false` 时原样返回且不产生发现，但仍会通过 `JSON.stringify` 做一次私钥头检测，保证告警不被开关静默。由 `scripts/test-pii-redaction.mjs` 覆盖内置类别、敏感键、自定义正则、掩码样例、上下文片段、摘录窗口、Luhn 门控与私钥告警；`scripts/test-pii-tokenization.mjs` 覆盖 token 分配、同值复用、大小写还原、流式逐字符切分、未知 token 保留与已知密钥/私钥 token 化。

### 2.33 `src/piiDashboard.ts`

#### `initPiiDashboard(context): vscode.StatusBarItem`

从 `workspaceState`（键 `piiaiproxy.piiRedactionEvents`，按工作区隔离）恢复最近 100 条事件，创建右侧 PII 状态栏条目（命令 `piiaiproxy.openPiiDashboard`）并显示累计脱敏次数；悬停提示同时列出脱敏汇总与密钥文件数量（如 `2 secret files, 14 monitored values`，未配置时显示 `No secret files monitored`）。历史中存在 `privateKeyDetected` 事件时进入告警态：状态栏追加 `$(alert)`、背景改用 `statusBarItem.errorBackground`，tooltip 增加私钥告警行，直到清空历史或该事件被淘汰。同时订阅 `onSecretFilesChanged`，刷新状态栏 tooltip 并把计数推送到已打开的仪表板。随后清空早期版本写在 `globalState` 中的同名键，避免全局历史残留。

#### `buildPiiBodyPreview(value): string | undefined`

把已脱敏的请求载荷序列化为 JSON 快照：内联 `data:...;base64,` 图片替换为 `<omitted>`，超过 2000 字符时截断并追加 `… (truncated)`，序列化失败时返回 `undefined`。只用于展示，不包含原始值。

#### `recordPiiRedactions(modelId, apiMode, findings, redactionCount, meta?): void`

`redactionCount > 0` 且存在发现时追加事件：时间、模型、API 模式、次数、发现明细，以及 `PiiRedactionMeta` 中的可选字段（脱敏后请求体快照、占位符、`openingMessage`、`privateKeyDetected`）。随后裁剪到 100 条上限并按 1 MB 总字节预算（`trimToBudget()`）淘汰最旧事件、刷新状态栏、异步持久化，并向已打开的仪表板推送更新。

#### `openPiiDashboard(context): Promise<void>`

创建（或聚焦）PII 脱敏仪表板 Webview：汇总受影响请求数、脱敏次数与类别数，并按请求分组列出可展开的行。历史含私钥事件时顶部显示红色告警横幅（时间 + 已脱敏说明），对应请求行的脱敏次数旁显示 `PRIVATE KEY` 标记。摘要行显示时间、API 模式、模型、脱敏次数与开场消息（悬停显示类别；旧事件回退读取 `sessionTitle`）；展开后显示该请求的每处脱敏（类别、请求路径、掩码样例、次数）以及该处的完整脱敏消息（`messageExcerpt`，固定占位符与 `PII_<类别>_<hex>` token 均用 `<mark>` 高亮）和已脱敏的请求体快照。展开状态按 `timestamp|apiMode|modelId` 记录在 `openRequests` 中，新请求到达重新渲染后仍保持展开；滚动位置同时保留，事件列表未变化时跳过重绘。支持清空历史（`clear` 消息），清空后状态栏告警态一并解除。

### 2.34 `src/piiRedaction.ts`

#### `interface PiiRedactionContext`

脱敏上下文：`modelId`、`apiMode`（`openai` / `openai-responses` / `anthropic` / `google`），以及可选的 `project`、`projectPath`（写入日志）与 `openingMessage`（写入日志与仪表板）。

#### `redactOutboundRequestPayload<T>(payload, context): T`

出站请求脱敏唯一入口：聊天主请求、视觉代理轮次与四种 API 的 Git 提交消息生成均复用。读取 `piiaiproxy.enablePiiRedaction` / `piiaiproxy.enablePiiTokenization`（默认开启）/ `piiaiproxy.piiRedactionReplacement` / `piiaiproxy.piiRedactionCustomPatterns` 与 `getKnownSecretValues()` 后调用 `sanitizePiiPayload()`，并把会话级 `piiTokenVault` 传入以便为每个不同原值分配稳定 token；每次尝试记录 `request.piiScan`（debug，含 `project`/`openingMessage`/`modelId`/`apiMode`/`enabled`/`tokenize`/`redactionCount`/`tokenizedCount`/`tokenVaultSize`/`findings`，`findings[].sample` 为掩码样例、`findings[].contexts` 为上下文片段、`findings[].messageExcerpt` 为脱敏后的全文摘录），有 token 化替换时另记 `request.piiTokenized`（debug，含 `tokenizedCount`/`tokenVaultSize`），命中时记录 `request.piiRedacted`（info，同字段）并调用 `recordPiiRedactions()`，把发现、占位符、开场消息与 `buildPiiBodyPreview()` 生成的脱敏后请求体快照写入仪表板与状态栏；未命中时不写仪表板事件。响应侧的还原只发生在 `provider.ts` 的输出进度边界（`piiRestore.ts`），请求载荷永不还原。

`sanitizePiiPayload()` 返回 `privateKeyDetected` 时触发**私钥告警**：每次都记录 `request.piiPrivateKey`（error，只含 modelId/apiMode/project/openingMessage，绝不含密钥内容），并弹出带 **Open PII Dashboard** 按钮的错误通知（最多每分钟一次，避免刷屏）；`privateKeyDetected` 同时写入仪表板事件，使状态栏与仪表板转为告警态。

### 2.34b `src/piiTokens.ts`

纯 Node 模块，不导入 `vscode`，因此可被 `scripts/test-pii-tokenization.mjs` 直接加载。

#### `PII_TOKEN_MAX_LENGTH` / `PII_TOKEN_PATTERN_SOURCE` / `createPiiTokenPattern(): RegExp`

token 形状常量：`PII_` + 类别标签（最长 `PRIVATE_KEY`）+ `_` + 8 位十六进制，最大 24 字符；`PII_TOKEN_PATTERN_SOURCE` 为 `PII_[A-Z0-9_]+_[0-9a-f]{8}`，供还原与仪表板高亮共用；`createPiiTokenPattern()` 返回新的全局、大小写不敏感正则，避免共享 `lastIndex` 状态。

#### `class PiiTokenVault`

会话级内存映射（不持久化、不离开扩展宿主）。`createToken(categoryLabel, original)` 对已见原值复用 token（`reused` 递增），否则用 `crypto.randomBytes(4)` 生成 8 位十六进制后缀并做冲突检查；条目超过 10000 时按插入顺序淘汰最旧映射（`_evictOverflow()`）。`restoreText(text)` 用 `createPiiTokenPattern()` 单次替换，命中 `_valueByToken` 才还原，未知 token 原样保留，大小写不敏感。`restoreValue(value)` 递归还原字符串、数组与对象值（不还原键），返回 `{ value, count }`，`count` 为发生变化的字符串数量。`createStreamRestorer()` 返回 `PiiStreamRestorer`；`clear()` 清空映射与统计。只读属性 `size`/`created`/`reused` 供日志与仪表板使用。

#### `class PiiStreamRestorer`

流式还原器：`push(delta)` 把增量追加到内部缓冲，`_holdStart()` 找到“最后一个尚未成形的 `PII_` token 起点”（或结尾处 `P`/`PI`/`PII` 前缀片段），只返回起点之前的文本并对其调用 `restoreText()`；完整 token 或普通文本立即放行；`flush()` 在流结束时还原并清空缓冲；`hasPending` 表示仍有保留文本。这样 token 被拆到两个 delta 时不会输出半个 token，也不会漏还原。

#### `piiTokenVault`

进程内单例，由 `piiRedaction.ts` 写入、`piiRestore.ts` 读取，保证同一会话内同一原值对应同一 token。

### 2.34c `src/piiRestore.ts`

#### `type PiiTokenRestoreScope` / `parsePiiTokenRestoreScope(value): PiiTokenRestoreScope`

还原范围：`text`（仅聊天文本）、`textAndEditTools`（文本 + 文件编辑工具参数）、`textAndTools`（文本 + 全部工具参数）。`parsePiiTokenRestoreScope()` 校验设置值，非法值回退到 `textAndTools`。

#### `interface PiiRestoreProgress`

`progress`（包装后的 `Progress<LanguageModelResponsePart>`）与 `flush()`（输出流结束时释放缓冲文本）。

#### `createPiiRestoreProgress(inner, scope, modelId): PiiRestoreProgress`

在 provider 的响应输出边界包装进度回调：文本 part 经 `PiiStreamRestorer.push()` 还原后重新发射；遇到非文本 part 先 `flush()` 已保留文本再处理该 part，保证 `LanguageModelTextPart` 与后续 tool call 的顺序。`LanguageModelToolCallPart` 在范围内时用 `piiTokenVault.restoreValue()` 递归还原参数并重新构造 part，命中时记录 `request.piiRestored`（info，只含 `modelId`/`toolName`/`restoredCount`）；`LanguageModelThinkingPart` 与其他 part 原样透传。该包装器只在响应方向使用，绝不用于请求载荷，从结构上避免把已脱敏内容还原后再次外发。

### 2.35 `src/secretFiles.ts`

#### `DEFAULT_SECRET_FILE_GLOBS` / `SECRET_FILE_SETTING`

默认条目（`.env`、`.env.*`）与设置键 `piiaiproxy.piiRedactionSecretFiles`。条目按原文使用，**不会**自动扩展为 `**\/`，因此激活与定时扫描的开销保持很低；需要递归时由用户显式写 `**\/.env`。设置为空数组即关闭该功能。

#### `interface SecretFileEntry` / `parseSecretFileEntry(entry): SecretFileEntry`

把配置条目分类：含 glob 字符（`*`、`?`、`[…]`、`{…}`）按 glob 使用；含路径分隔符或为绝对路径（`C:\…`、`/…`、`file:`）视为直接文件路径；其余裸名字（`.env`、`secrets.php`）仍按 glob 原文交给 `workspace.findFiles()`。仅直接路径会额外做一次 `stat` 判断存在性，不产生任何目录遍历。

#### `interface SecretFileSearchEntry` / `getSecretFileSearches(): readonly SecretFileSearchEntry[]`

上次刷新中每个条目的诊断信息：`entry`（配置原文）、`resolved`（实际搜索的 glob 或路径）、`matches`（匹配文件数）。监控面板用它回答“到底在哪里找”。

#### `getSecretFileRoots(): string[]`

当前工作区文件夹路径列表，供监控面板显示相对条目的解析基准；无工作区时为空数组。

#### `parseSecretValues(content, fileName?): string[]`

纯函数解析：`.json` 文件取所有字符串叶子；PHP 风格赋值（`$name = '…'`、`define('NAME', '…')`、`const NAME = '…'`、`'key' => '…'`）取其中的字符串字面量；其他文件按 `KEY=value` / `key: value` 行解析，支持 `export` 前缀、单双引号包裹与行尾 `#` 注释。PHP 行中非字面量右值（函数调用、数组、变量）不会被当成值。连接字符串 URL 中的用户信息密码会额外单独收集，便于在别处复用时同样命中。过滤规则：长度 6-512、跳过空值、`$` 引用与 `<…>` 占位符、纯数字，以及 `true`/`false`/`development`/`production`/`localhost` 等常见非密钥值。

#### `getConfiguredSecretFileGlobs(): string[]`

返回当前设置中的条目列表（已 trim、去空）。

#### `addSecretFileEntries(entries): Promise<string[]>`

把新条目合并进设置（有工作区时写入 Workspace 作用域，否则 Global），随后强制刷新并返回更新后的列表。

#### `addSecretFileGlobs(globs): Promise<string[]>`

`addSecretFileEntries()` 的 glob 别名，供监控面板的 **Add pattern…** 使用。

#### `addSecretFilePaths(paths): Promise<string[]>`

供 **Add files…** 文件选择器使用：位于工作区内的文件转为工作区相对路径（`/` 分隔，便于跨机器复用），工作区外的文件保留绝对路径，再交给 `addSecretFileEntries()`。

#### `getSecretFileStatuses(): readonly SecretFileStatus[]`

每个文件的加载结果：`path`（工作区相对路径）、`valueCount`、可选 `error`。显式路径不存在时追加 `{ path: 配置原文, error: "not found" }`，不会中断整次刷新。只含元数据，绝不含值。

#### `getSecretFilesLastRefresh(): number`

上次成功刷新的时间戳（毫秒，0 表示从未加载）。

#### `onSecretFilesChanged(listener): { dispose(): void }`

订阅刷新完成事件（监控面板用它更新状态栏与 Webview）。

#### `getKnownSecretValues(): readonly string[]`

返回当前快照（同步）。未加载或未配置时为空数组。

#### `refreshKnownSecretValues(force?): Promise<void>`

逐条解析设置条目并读取文件（glob 交给 `workspace.findFiles()`，直接路径 `stat` 后读取；始终排除 `node_modules`；最多 20 个文件、500 个值）重建快照；60 秒 TTL，`force` 可跳过。若有刷新正在进行，`force` 会等待其结束再重新读取，因此监控面板的 **Refresh now** 不会静默失效。调试日志 `request.piiScan` 记录每条条目的解析结果与匹配数、文件数与值数量，绝不记录值本身。

#### `maybeRefreshKnownSecretValues(): void`

同步路径（每次出站脱敏）调用的 fire-and-forget 刷新；快照过期时后台重载。

#### `initSecretFileWatching(context): void`

激活时加载一次，并监听文件保存、工作区变化与设置变更后强制刷新。

### 2.36 `src/secretFilesView.ts`

#### `openSecretFilesMonitor(context): Promise<void>`

打开（或聚焦）Secret File Monitor Webview。入口有两处：PII 脱敏仪表板中的 **Secret files…** 按钮，以及 `piiaiproxy.openSecretFiles` 命令（命令面板 `OpenCodeGo: Open Secret File Monitor`）；不再单独占用状态栏条目。面板显示监控文件数、值数量、上次刷新时间，以及 “Where we look” 区块：工作区文件夹、每个条目的配置原文、实际解析结果与匹配文件数（无匹配或路径不存在都会显示 0 / `not found`）。每个文件列出相对路径、值数量与加载状态（错误信息）。按钮为 **Add files…**（系统文件选择器，多选，经 `addSecretFilePaths()` 写入设置）、**Add pattern…**（输入逗号分隔的 glob，经 `addSecretFileGlobs()` 写入）、**Refresh now** 与 **Open settings**；订阅 `onSecretFilesChanged` 以便后台刷新后自动更新。面板只展示文件名/计数/时间，绝不含密钥值。

### 2.37 `src/requestOrigin.ts`

#### `interface RequestOrigin`

请求来源：`project`（工作区或文件夹名）、`projectPath`（主工作区文件夹路径）、`workspaceFolders`（多根工作区的全部路径；非工作区窗口为空数组）。

#### `getRequestOrigin(): RequestOrigin`

读取 `vscode.workspace.name`（回退到首个文件夹名）与 `workspaceFolders` 的 `uri.fsPath`。Provider 在 `request.start` 中记录 `project`/`projectPath`/`workspaceFolders`，并把这些字段传给脱敏上下文用于日志（仪表板按工作区隔离，不再记录项目字段）。

#### `deriveOpeningMessage(messages): string | undefined`

VS Code 不向 Chat Provider 暴露会话标题或会话 ID（`ProvideLanguageModelChatResponseOptions` 只有 `modelOptions`/`tools`/`toolMode`，`LanguageModelChatRequestMessage` 只有 `role`/`content`/`name`；Chat 视图里的标题由 Copilot 自己的会话存储生成，Provider 读不到），因此这里取会话中首条 user 消息作为**开场消息**标签，而非可见标题：拼接其文本 part，交给 `sanitizePiiPayload()` 按当前 PII 配置脱敏（显式传 `tokenize: false`，标签只用于日志/仪表板，不需要还原 token），折叠连续空白并截断到 80 字符（超出时补省略号）。无 user 消息或文本为空时返回 `undefined`。标签始终是脱敏后的文本，不会把原始 PII 写入日志或仪表板；需要精确定位会话时使用 `request.start` 中的 `sessionId`。
