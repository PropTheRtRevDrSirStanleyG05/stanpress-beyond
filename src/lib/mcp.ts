// MCP (Model Context Protocol) client: JSON-RPC 2.0 over HTTP / SSE, plus a
// stdio transport interface delegating to Tauri commands (desktop only —
// Android has no process spawning, so stdio servers are hidden there).
// GPLv2+.
import type { FetchFn, McpServerConfig } from "./types";
import { httpFetch } from "./httpFetch";
import type { ToolDefinition } from "./ai";

export class McpError extends Error {
  constructor(message: string, public code?: number) {
    super(message); this.name = "McpError";
  }
}

export interface JsonRpcRequest {
  jsonrpc: "2.0"; id: number; method: string; params?: unknown;
}
export interface JsonRpcResponse {
  jsonrpc: "2.0"; id: number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}
export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}
export interface McpServerInfo {
  protocolVersion: string;
  serverInfo?: { name: string; version: string };
  capabilities?: Record<string, unknown>;
}

export const MCP_PROTOCOL_VERSION = "2025-03-26";

/** Parse one SSE stream body into JSON-RPC messages. Handles `data:` lines,
 *  multi-line data, comments, and event/id fields; ignores [DONE]. */
export function parseSseMessages(body: string): JsonRpcResponse[] {
  const out: JsonRpcResponse[] = [];
  for (const block of body.split(/\r?\n\r?\n/)) {
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      // event:/id:/retry:/comments carry no payload for our purposes
    }
    const data = dataLines.join("\n").trim();
    if (!data || data === "[DONE]") continue;
    try { out.push(JSON.parse(data) as JsonRpcResponse); }
    catch { /* skip malformed event, keep parsing the rest */ }
  }
  return out;
}

/** Incremental SSE parser for streamed fetch bodies. */
export class SseParser {
  private buffer = "";
  push(chunk: string): JsonRpcResponse[] {
    this.buffer += chunk;
    const parts = this.buffer.split(/\r?\n\r?\n/);
    this.buffer = parts.pop() ?? "";
    return parseSseMessages(parts.join("\n\n"));
  }
  flush(): JsonRpcResponse[] {
    const rest = this.buffer; this.buffer = "";
    return rest.trim() ? parseSseMessages(rest) : [];
  }
}

export interface McpTransport {
  request(method: string, params?: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): Promise<void>;
  close(): Promise<void>;
}

/** Streamable-HTTP / SSE transport: POST JSON-RPC, accept JSON or SSE reply. */
export class HttpMcpTransport implements McpTransport {
  private nextId = 1;
  private sessionId?: string;
  constructor(private config: McpServerConfig,
              private fetchFn: FetchFn = httpFetch) {
    if (!config.url) throw new McpError(`MCP server "${config.name}" has no URL.`);
  }

  private async post(payload: unknown): Promise<Response> {
    const res = await this.fetchFn(this.config.url as string, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": MCP_PROTOCOL_VERSION,
        ...(this.sessionId ? { "Mcp-Session-Id": this.sessionId } : {}),
        ...(this.config.headers ?? {}),
      },
      body: JSON.stringify(payload),
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    return res;
  }

  async request(method: string, params?: unknown): Promise<unknown> {
    const id = this.nextId++;
    const req: JsonRpcRequest = { jsonrpc: "2.0", id, method, params };
    const res = await this.post(req);
    const contentType = res.headers.get("content-type") ?? "";
    const text = await res.text();
    if (!res.ok && !text) throw new McpError(`MCP ${method} failed (HTTP ${res.status}).`, res.status);
    let messages: JsonRpcResponse[];
    if (contentType.includes("text/event-stream")) messages = parseSseMessages(text);
    else {
      try { messages = [JSON.parse(text) as JsonRpcResponse]; }
      catch { throw new McpError(`MCP ${method}: non-JSON response (HTTP ${res.status}).`, res.status); }
    }
    const match = messages.find((m) => m.id === id) ?? messages[messages.length - 1];
    if (!match) throw new McpError(`MCP ${method}: empty response.`);
    if (match.error) throw new McpError(`MCP ${method} error ${match.error.code}: ${match.error.message}`, match.error.code);
    return match.result;
  }

  async notify(method: string, params?: unknown): Promise<void> {
    await this.post({ jsonrpc: "2.0", method, params });
  }
  async close(): Promise<void> { this.sessionId = undefined; }
}

/** Tauri invoke signature (injected so lib stays framework-agnostic). */
export type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/**
 * Stdio transport: the Rust side owns the child process and exposes
 * `mcp_stdio_request` / `mcp_stdio_notify` / `mcp_stdio_close` commands
 * taking { server: McpServerConfig, payload: string } and returning the
 * JSON-RPC response line. Desktop only.
 */
export class StdioMcpTransport implements McpTransport {
  private nextId = 1;
  constructor(private config: McpServerConfig, private invoke: TauriInvoke) {}
  async request(method: string, params?: unknown): Promise<unknown> {
    const id = this.nextId++;
    const raw = await this.invoke("mcp_stdio_request", {
      server: this.config,
      payload: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const msg = (typeof raw === "string" ? JSON.parse(raw) : raw) as JsonRpcResponse;
    if (msg.error) throw new McpError(`MCP ${method} error ${msg.error.code}: ${msg.error.message}`, msg.error.code);
    return msg.result;
  }
  async notify(method: string, params?: unknown): Promise<void> {
    await this.invoke("mcp_stdio_notify", {
      server: this.config,
      payload: JSON.stringify({ jsonrpc: "2.0", method, params }),
    });
  }
  async close(): Promise<void> {
    await this.invoke("mcp_stdio_close", { server: this.config });
  }
}

/** Stdio MCP needs process spawning: available on desktop, hidden on
 *  Android/iOS. `isDesktop` is supplied by the shell (Tauri platform API). */
export function mcpTransportAvailable(config: McpServerConfig, isDesktop: boolean): boolean {
  return config.transport !== "stdio" || isDesktop;
}
export function visibleMcpServers(servers: McpServerConfig[], isDesktop: boolean): McpServerConfig[] {
  return servers.filter((s) => s.enabled !== false && mcpTransportAvailable(s, isDesktop));
}

export class McpClient {
  private toolsCache?: McpTool[];
  constructor(private transport: McpTransport,
              private clientInfo = { name: "StanPress Beyond", version: "0.1.0" }) {}

  static forServer(config: McpServerConfig, opts: {
    fetchFn?: FetchFn; invoke?: TauriInvoke; isDesktop: boolean;
  }): McpClient {
    if (!mcpTransportAvailable(config, opts.isDesktop))
      throw new McpError(`MCP server "${config.name}" uses stdio, which is desktop-only.`);
    if (config.transport === "stdio") {
      if (!opts.invoke) throw new McpError("stdio MCP requires the Tauri invoke bridge.");
      return new McpClient(new StdioMcpTransport(config, opts.invoke));
    }
    return new McpClient(new HttpMcpTransport(config, opts.fetchFn));
  }

  async initialize(): Promise<McpServerInfo> {
    const result = (await this.transport.request("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: this.clientInfo,
    })) as McpServerInfo;
    await this.transport.notify("notifications/initialized", {});
    return result;
  }

  async listTools(force = false): Promise<McpTool[]> {
    if (this.toolsCache && !force) return this.toolsCache;
    const result = (await this.transport.request("tools/list", {})) as { tools?: McpTool[] };
    this.toolsCache = result.tools ?? [];
    return this.toolsCache;
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    return this.transport.request("tools/call", { name, arguments: args });
  }

  /** Flatten an MCP tool result's content blocks to text for the AI loop. */
  static resultToText(result: unknown): string {
    const r = result as { content?: Array<{ type: string; text?: string }>; isError?: boolean };
    if (Array.isArray(r?.content)) {
      const text = r.content.map((c) => c.type === "text" ? (c.text ?? "") : `[${c.type}]`).join("\n");
      return r.isError ? JSON.stringify({ error: text }) : text;
    }
    return JSON.stringify(result ?? null);
  }

  /** Expose this server's tools to the OpenAI-compatible AI loop, namespaced
   *  as mcp__<serverId>__<tool> to avoid collisions with page tools. */
  async toAiTools(serverId: string): Promise<ToolDefinition[]> {
    const tools = await this.listTools();
    return tools.map((t) => ({
      type: "function" as const,
      function: {
        name: `mcp__${serverId}__${t.name}`,
        description: t.description ?? `MCP tool ${t.name}`,
        parameters: t.inputSchema ?? { type: "object", properties: {} },
      },
    }));
  }
  static parseAiToolName(name: string): { serverId: string; tool: string } | null {
    const m = /^mcp__(.+?)__(.+)$/.exec(name);
    return m ? { serverId: m[1]!, tool: m[2]! } : null;
  }

  async close(): Promise<void> { await this.transport.close(); }
}
