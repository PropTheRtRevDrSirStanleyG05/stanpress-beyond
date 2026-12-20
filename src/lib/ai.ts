// BYOK AI: OpenAI-compatible chat client + page-editing tool dispatch.
// Works against LM Studio, Ollama (/v1), OpenRouter, Gemini's OpenAI-compat
// endpoint, or any server speaking POST {baseUrl}/chat/completions. GPLv2+.
import type { AiConfig, FetchFn, PageDoc } from "./types";
import { httpFetch } from "./httpFetch";

export class AiError extends Error {
  constructor(message: string, public status?: number) {
    super(message); this.name = "AiError";
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}
export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface ToolDefinition {
  type: "function";
  function: {
    name: string; description: string;
    parameters: Record<string, unknown>;
  };
}

/** What the AI is allowed to touch. Implemented by the editor UI. */
export interface PageEditor {
  getPage(): PageDoc;
  /** Replace the full block markup, or one block by index when given. */
  updateBlockMarkup(markup: string, blockIndex?: number): void;
  injectPageCss(css: string): void;
  injectPageJs(js: string): void;
}

export const PAGE_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "get_current_page_blocks",
      description: "Return the current page's Gutenberg block markup, title, CSS and JS.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "update_block_markup",
      description: "Replace the page's block markup (or a single block by zero-based index). Custom HTML blocks (wp:html) must be preserved verbatim unless the user asked to change them.",
      parameters: {
        type: "object",
        properties: {
          markup: { type: "string", description: "New serialized Gutenberg block markup." },
          block_index: { type: "integer", description: "Optional: replace only this block." },
        },
        required: ["markup"], additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inject_page_css",
      description: "Set the page-level CSS injected into <style> on export (no <style> wrapper).",
      parameters: {
        type: "object",
        properties: { css: { type: "string" } },
        required: ["css"], additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inject_page_js",
      description: "Set the page-level JS injected before </body> on export (no <script> wrapper).",
      parameters: {
        type: "object",
        properties: { js: { type: "string" } },
        required: ["js"], additionalProperties: false,
      },
    },
  },
];

export const DEFAULT_SYSTEM_PROMPT =
  "You are the StanPress Beyond page assistant. You edit a static web page " +
  "expressed as Gutenberg block markup. Use get_current_page_blocks before " +
  "editing. Preserve wp:html Custom HTML blocks verbatim unless asked to " +
  "change them. Make the smallest edit that satisfies the request.";

/** Execute one tool call against the editor; returns a JSON string result
 *  suitable for a role:"tool" message. Never throws for bad model input. */
export function dispatchToolCall(call: ToolCall, editor: PageEditor): string {
  let args: Record<string, unknown> = {};
  try { args = JSON.parse(call.function.arguments || "{}") as Record<string, unknown>; }
  catch { return JSON.stringify({ error: "arguments were not valid JSON" }); }
  try {
    switch (call.function.name) {
      case "get_current_page_blocks": {
        const p = editor.getPage();
        return JSON.stringify({ path: p.path, title: p.title, blocks: p.blocks, css: p.css ?? "", js: p.js ?? "" });
      }
      case "update_block_markup": {
        if (typeof args.markup !== "string") return JSON.stringify({ error: "markup (string) is required" });
        const idx = typeof args.block_index === "number" ? args.block_index : undefined;
        editor.updateBlockMarkup(args.markup, idx);
        return JSON.stringify({ ok: true, block_index: idx ?? null });
      }
      case "inject_page_css":
        if (typeof args.css !== "string") return JSON.stringify({ error: "css (string) is required" });
        editor.injectPageCss(args.css);
        return JSON.stringify({ ok: true });
      case "inject_page_js":
        if (typeof args.js !== "string") return JSON.stringify({ error: "js (string) is required" });
        editor.injectPageJs(args.js);
        return JSON.stringify({ ok: true });
      default:
        return JSON.stringify({ error: `unknown tool: ${call.function.name}` });
    }
  } catch (e) {
    return JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
  }
}

export interface AiRunResult {
  /** Final assistant text. */
  text: string;
  /** Full transcript including tool calls/results. */
  messages: ChatMessage[];
  toolCallsExecuted: number;
  rounds: number;
}

export class AiClient {
  constructor(private config: AiConfig,
              private fetchFn: FetchFn = httpFetch) {}

  private endpoint(): string {
    return `${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`;
  }

  async chat(messages: ChatMessage[], tools: ToolDefinition[] = PAGE_TOOLS): Promise<ChatMessage> {
    const res = await this.fetchFn(this.endpoint(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        ...(tools.length ? { tools, tool_choice: "auto" } : {}),
        ...(this.config.temperature !== undefined ? { temperature: this.config.temperature } : {}),
        ...(this.config.maxTokens !== undefined ? { max_tokens: this.config.maxTokens } : {}),
      }),
    });
    const text = await res.text();
    let json: { choices?: Array<{ message?: ChatMessage }>; error?: { message?: string } };
    try { json = JSON.parse(text) as typeof json; }
    catch { throw new AiError(`AI endpoint returned non-JSON (HTTP ${res.status}): ${text.slice(0, 200)}`, res.status); }
    if (!res.ok) throw new AiError(`AI request failed (HTTP ${res.status}): ${json.error?.message ?? text.slice(0, 200)}`, res.status);
    const msg = json.choices?.[0]?.message;
    if (!msg) throw new AiError("AI response contained no choices.");
    return { role: "assistant", content: msg.content ?? null, tool_calls: msg.tool_calls };
  }

  /** Chat + tool dispatch loop until the model answers with plain text. */
  async runWithTools(userPrompt: string, editor: PageEditor, opts: {
    systemPrompt?: string; maxRounds?: number;
    extraTools?: ToolDefinition[];
    /** Handler for tools outside PAGE_TOOLS (e.g. MCP tools). */
    extraDispatch?: (call: ToolCall) => Promise<string> | string;
    onToolCall?: (call: ToolCall, result: string) => void;
  } = {}): Promise<AiRunResult> {
    const tools = [...PAGE_TOOLS, ...(opts.extraTools ?? [])];
    const known = new Set(PAGE_TOOLS.map((t) => t.function.name));
    const messages: ChatMessage[] = [
      { role: "system", content: opts.systemPrompt ?? DEFAULT_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ];
    let executed = 0;
    const maxRounds = opts.maxRounds ?? 8;
    for (let round = 1; round <= maxRounds; round++) {
      const reply = await this.chat(messages, tools);
      messages.push(reply);
      if (!reply.tool_calls?.length)
        return { text: reply.content ?? "", messages, toolCallsExecuted: executed, rounds: round };
      for (const call of reply.tool_calls) {
        const result = known.has(call.function.name)
          ? dispatchToolCall(call, editor)
          : opts.extraDispatch
            ? await opts.extraDispatch(call)
            : JSON.stringify({ error: `unknown tool: ${call.function.name}` });
        executed++;
        opts.onToolCall?.(call, result);
        messages.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content: result });
      }
    }
    throw new AiError(`AI tool loop exceeded ${maxRounds} rounds without a final answer.`);
  }

  /** Lightweight connectivity/model check (GET /models). */
  async listModels(): Promise<string[]> {
    const res = await this.fetchFn(`${this.config.baseUrl.replace(/\/$/, "")}/models`, {
      headers: this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {},
    });
    if (!res.ok) throw new AiError(`Model list failed (HTTP ${res.status}).`, res.status);
    const j = (await res.json()) as { data?: Array<{ id: string }> };
    return (j.data ?? []).map((m) => m.id);
  }
}

/** Preset base URLs for the settings UI. */
export const AI_PRESETS = {
  lmStudio: "http://localhost:1234/v1",
  ollama: "http://localhost:11434/v1",
  openRouter: "https://openrouter.ai/api/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
} as const;
