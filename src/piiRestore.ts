import * as vscode from "vscode";

import { logger } from "./logger";
import { piiTokenVault } from "./piiTokens";

/**
 * Where redacted values may be written back into model output.
 *
 * Chat text is always restored. Tool-call arguments are model-controlled and
 * are therefore a separate opt-in: restoring them lets edits and commands see
 * real values, but a prompt-injected model then also chooses where the value
 * goes. Thinking parts are never restored.
 */
export type PiiTokenRestoreScope = "text" | "textAndEditTools" | "textAndTools";

const DEFAULT_RESTORE_SCOPE: PiiTokenRestoreScope = "textAndTools";

/** Built-in tools whose arguments modify workspace files. */
const EDIT_TOOL_NAMES = new Set([
    "apply_patch",
    "insert_edit_into_file",
    "create_file",
    "edit_file",
    "replace_string_in_file",
    "multi_replace_string_in_file",
    "write_file",
    "vscode_editfile",
]);

/** Validate a configured scope, falling back to the default. */
export function parsePiiTokenRestoreScope(value: unknown): PiiTokenRestoreScope {
    return value === "text" || value === "textAndEditTools" || value === "textAndTools"
        ? value
        : DEFAULT_RESTORE_SCOPE;
}

function shouldRestoreToolArguments(toolName: string, scope: PiiTokenRestoreScope): boolean {
    if (scope === "textAndTools") {
        return true;
    }
    if (scope === "textAndEditTools") {
        return EDIT_TOOL_NAMES.has(toolName.toLowerCase());
    }
    return false;
}

/** Progress wrapper plus a flush hook for text held back in the stream buffer. */
export interface PiiRestoreProgress {
    progress: vscode.Progress<vscode.LanguageModelResponsePart>;
    /** Emit any text still held back by the streaming restorer. */
    flush(): void;
}

/**
 * Wrap a response progress sink so restore tokens in streamed text (and,
 * depending on the scope, tool-call arguments) become their original values.
 *
 * Must be applied at the provider's outbound progress boundary only. It is
 * never applied to request payloads, so redaction cannot be undone on the way
 * out.
 */
export function createPiiRestoreProgress(
    inner: vscode.Progress<vscode.LanguageModelResponsePart>,
    scope: PiiTokenRestoreScope,
    modelId: string
): PiiRestoreProgress {
    const stream = piiTokenVault.createStreamRestorer();

    const emitText = (text: string): void => {
        if (text) {
            inner.report(new vscode.LanguageModelTextPart(text));
        }
    };

    return {
        progress: {
            report: (part) => {
                if (part instanceof vscode.LanguageModelTextPart) {
                    emitText(stream.push(part.value));
                    return;
                }
                // A non-text part ends any pending text run, so held-back
                // characters must be emitted before the part itself.
                emitText(stream.flush());
                if (part instanceof vscode.LanguageModelToolCallPart && shouldRestoreToolArguments(part.name, scope)) {
                    const restored = piiTokenVault.restoreValue(part.input);
                    if (restored.count > 0) {
                        logger.info("request.piiRestored", {
                            modelId,
                            toolName: part.name,
                            restoredCount: restored.count,
                        });
                        inner.report(new vscode.LanguageModelToolCallPart(
                            part.callId,
                            part.name,
                            restored.value as object
                        ));
                        return;
                    }
                }
                inner.report(part);
            },
        },
        flush: () => emitText(stream.flush()),
    };
}
