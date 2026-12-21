import { useRef, useState } from 'react';
import { aiAdapter } from './libAdapter';
import {
  AI_PRESETS,
  errorMessage,
  isAndroid,
  isTauri,
  parseMcpArgs,
  uid,
  type ChatMessage,
  type McpTransport,
  type UiAiConfig,
  type UiMcpServer,
  type UiMcpTool,
} from './model';
import { IconPlus, IconSend, IconTrash } from './icons';
import { Banner, Field, Spinner } from './ui';

export function AiScreen({
  config,
  onConfigChange,
  servers,
  onServersChange,
  tools,
  toolsLoading,
  onRefreshTools,
  siteName,
  pagePath,
  pageHtml,
  onApplyHtml,
  notify,
}: {
  config: UiAiConfig;
  onConfigChange: (config: UiAiConfig) => void;
  servers: UiMcpServer[];
  onServersChange: (servers: UiMcpServer[]) => void;
  tools: UiMcpTool[];
  toolsLoading: boolean;
  onRefreshTools: () => void;
  siteName?: string;
  pagePath?: string;
  pageHtml?: string;
  onApplyHtml: (html: string) => void;
  notify: (kind: 'success' | 'error' | 'info', message: string) => void;
}) {
  const android = isAndroid();
  const preset = AI_PRESETS.find((p) => p.id === config.provider) ?? AI_PRESETS[AI_PRESETS.length - 1];

  const [serverForm, setServerForm] = useState<UiMcpServer>({
    id: '',
    name: '',
    transport: 'http',
    url: '',
    command: '',
    args: '',
    cwd: '',
    authToken: '',
    enabled: true,
  });

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  function setConfig(patch: Partial<UiAiConfig>) {
    onConfigChange({ ...config, ...patch });
  }

  function pickPreset(id: string) {
    const found = AI_PRESETS.find((p) => p.id === id);
    if (!found) return;
    onConfigChange({
      ...config,
      provider: id,
      endpoint: found.endpoint || config.endpoint,
    });
  }

  function submitServer(event: React.FormEvent) {
    event.preventDefault();
    if (!serverForm.name.trim()) {
      notify('error', 'Give the MCP server a name.');
      return;
    }
    if (serverForm.transport === 'http' && !serverForm.url.trim()) {
      notify('error', 'Streamable HTTP MCP servers need a URL.');
      return;
    }
    if (serverForm.transport === 'stdio' && !serverForm.command.trim()) {
      notify('error', 'stdio MCP servers need a command to run.');
      return;
    }
    if (serverForm.transport === 'stdio') {
      try { parseMcpArgs(serverForm.args); }
      catch (err) { notify('error', errorMessage(err)); return; }
    }
    const server: UiMcpServer = { ...serverForm, id: serverForm.id || uid('mcp'), name: serverForm.name.trim() };
    onServersChange(
      serverForm.id ? servers.map((s) => (s.id === server.id ? server : s)) : [...servers, server],
    );
    setServerForm({ id: '', name: '', transport: 'http', url: '', command: '', args: '', cwd: '', authToken: '', enabled: true });
    notify('success', `Saved MCP server ${server.name}. Refresh tools to see what it offers.`);
  }

  async function sendChat(event: React.FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    const userMessage: ChatMessage = { id: uid('msg'), role: 'user', content: text };
    const history = [...messages, userMessage];
    setMessages(history);
    setDraft('');
    setSending(true);
    try {
      const reply = await aiAdapter.chatWithTools(config, history, servers, {
        siteName,
        pagePath,
        pageHtml,
      });
      if (reply.editedHtml && pagePath) {
        onApplyHtml(reply.editedHtml);
      }
      const additions: ChatMessage[] = [
        { id: uid('msg'), role: 'assistant', content: reply.content },
        ...reply.toolCalls.map((call) => ({
          id: uid('tool'),
          role: 'tool' as const,
          toolName: call.name,
          content: call.detail || '(no output)',
        })),
      ];
      setMessages((prev) => [...prev, ...additions]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: uid('msg'), role: 'system', content: `AI request failed: ${errorMessage(err)}` },
      ]);
    } finally {
      setSending(false);
      window.setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }

  function htmlBlock(content: string): string | null {
    const match = content.match(/```html\s*\n([\s\S]*?)```/i);
    return match ? match[1]!.trim() : null;
  }

  return (
    <section className="screen" aria-labelledby="ai-heading">
      <div className="screen-head">
        <div>
          <h1 id="ai-heading">AI assistant (optional)</h1>
          <p className="screen-sub">
            Optional — StanPress works fully without this. Connect your own AI account/key if you want help writing.
            Nothing is sent anywhere until you send a message.
          </p>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h2>Your AI account (bring your own key)</h2>
          <div className="form-stack">
            <Field label="Provider preset" htmlFor="ai-provider">
              <select id="ai-provider" value={config.provider} onChange={(e) => pickPreset(e.target.value)}>
                {AI_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Service address (endpoint)" htmlFor="ai-endpoint" hint="From your AI provider or local app (LM Studio/Ollama). Example: http://localhost:1234/v1">
              <input
                id="ai-endpoint"
                type="url"
                autoComplete="off"
                spellCheck={false}
                value={config.endpoint}
                onChange={(e) => setConfig({ endpoint: e.target.value })}
                placeholder="http://localhost:1234/v1"
              />
            </Field>
            <Field label="Model name" htmlFor="ai-model" hint={preset?.modelHint}>
              <input
                id="ai-model"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={config.model}
                onChange={(e) => setConfig({ model: e.target.value })}
                placeholder="model-id"
              />
            </Field>
            <Field label="Your API key" htmlFor="ai-key" hint={`${preset?.keyHint ?? ''} Stored on this device only.`}>
              <input
                id="ai-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={config.apiKey}
                onChange={(e) => setConfig({ apiKey: e.target.value })}
                placeholder="sk-…"
              />
            </Field>
          </div>
          {config.endpoint.includes('localhost') && android ? (
            <Banner kind="warn" title="Localhost on Android">
              <p>
                A localhost endpoint points at this phone, not your PC. Use your PC&apos;s LAN address (for example
                http://192.168.1.20:1234/v1) and make sure LM Studio / Ollama listens on the network.
              </p>
            </Banner>
          ) : null}
        </div>

        <div className="card">
          <h2>Advanced: extra tools for the AI (MCP)</h2>
          <p className="field-hint">
            Streamable HTTP servers work everywhere. SSE-only endpoints are not supported. stdio servers run a local command, so they are desktop-only
            {isTauri() && !android ? ' (available in this desktop app)' : ''}.
          </p>
          {servers.length > 0 ? (
            <ul className="server-list">
              {servers.map((server) => (
                <li key={server.id} className="server-item">
                  <label className="server-toggle">
                    <input
                      type="checkbox"
                      checked={server.enabled}
                      disabled={android && server.transport === 'stdio'}
                      onChange={(e) =>
                        onServersChange(
                          servers.map((s) => (s.id === server.id ? { ...s, enabled: e.target.checked } : s)),
                        )
                      }
                      aria-label={`Enable ${server.name}`}
                    />
                    <span>
                      <strong>{server.name}</strong>
                      <span className="server-meta">
                        {server.transport.toUpperCase()} ·{' '}
                        {server.transport === 'stdio' ? `${server.command} ${server.args}`.trim() : server.url}
                        {android && server.transport === 'stdio' ? ' · unavailable on Android' : ''}
                      </span>
                    </span>
                  </label>
                  <span className="server-actions">
                    <button type="button" className="btn btn-small btn-ghost" onClick={() => setServerForm(server)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${server.name}`}
                      onClick={() => onServersChange(servers.filter((s) => s.id !== server.id))}
                    >
                      <IconTrash size={16} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">No MCP servers yet. Add one below, then refresh the tools list.</p>
          )}

          <form onSubmit={submitServer} className="form-stack">
            <div className="form-row">
              <Field label="Name" htmlFor="mcp-name">
                <input
                  id="mcp-name"
                  type="text"
                  autoComplete="off"
                  value={serverForm.name}
                  onChange={(e) => setServerForm({ ...serverForm, name: e.target.value })}
                  placeholder="filesystem"
                />
              </Field>
              <Field label="Transport" htmlFor="mcp-transport">
                <select
                  id="mcp-transport"
                  value={serverForm.transport}
                  onChange={(e) =>
                    setServerForm({ ...serverForm, transport: e.target.value as McpTransport })
                  }
                >
                  <option value="http">Streamable HTTP</option>
                  {!android ? <option value="stdio">stdio (desktop only)</option> : null}
                </select>
              </Field>
            </div>
            {serverForm.transport === 'stdio' && !android ? (
              <>
                <div className="form-row">
                  <Field label="Command" htmlFor="mcp-command">
                    <input
                      id="mcp-command"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={serverForm.command}
                      onChange={(e) => setServerForm({ ...serverForm, command: e.target.value })}
                      placeholder="node"
                    />
                  </Field>
                  <Field label="Arguments" htmlFor="mcp-args">
                    <input
                      id="mcp-args"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={serverForm.args}
                      onChange={(e) => setServerForm({ ...serverForm, args: e.target.value })}
                      placeholder="/path/to/mcp-server.mjs"
                    />
                  </Field>
                </div>
                <Field label="Working directory (optional)" htmlFor="mcp-cwd" hint="Use a project folder to scope local MCP tools to that website.">
                  <input
                    id="mcp-cwd"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={serverForm.cwd ?? ''}
                    onChange={(e) => setServerForm({ ...serverForm, cwd: e.target.value })}
                    placeholder="/path/to/website"
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="Server URL" htmlFor="mcp-url" hint="Use the server’s Streamable HTTP endpoint, not an SSE-only URL.">
                  <input
                    id="mcp-url"
                    type="url"
                    autoComplete="off"
                    spellCheck={false}
                    value={serverForm.url}
                    onChange={(e) => setServerForm({ ...serverForm, url: e.target.value })}
                    placeholder="http://localhost:3000/mcp"
                  />
                </Field>
                <Field label="Bearer token (optional)" htmlFor="mcp-token" hint="Stored in this device’s secure storage and sent only to this MCP server.">
                  <input
                    id="mcp-token"
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={serverForm.authToken}
                    onChange={(e) => setServerForm({ ...serverForm, authToken: e.target.value })}
                    placeholder="Bearer token"
                  />
                </Field>
              </>
            )}
            <div className="row-actions">
              <button type="submit" className="btn">
                <IconPlus size={16} /> {serverForm.id ? 'Save server' : 'Add server'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={onRefreshTools} disabled={toolsLoading}>
                {toolsLoading ? 'Loading tools…' : 'Refresh tools'}
              </button>
            </div>
          </form>

          <h3 className="modal-subhead">Available tools ({tools.length})</h3>
          {toolsLoading ? (
            <Spinner label="Asking MCP servers for their tools…" />
          ) : tools.length === 0 ? (
            <p className="field-hint">
              No tools loaded. Enable a server and choose Refresh tools — the model can then call them during chat.
            </p>
          ) : (
            <ul className="tool-list">
              {tools.map((tool, index) => (
                <li key={`${tool.serverName ?? ''}-${tool.name}-${index}`}>
                  <code>{tool.name}</code>
                  {tool.serverName ? <span className="tag">{tool.serverName}</span> : null}
                  {tool.description ? <span className="tool-desc">{tool.description}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card chat-card">
        <h2>Chat</h2>
          <Banner kind="warn" title="What gets sent">
            <p>When you send a message, your message{pageHtml ? ' and this page’s HTML' : ''} go to the AI service
            above, which may charge your key. Suggested edits change your local draft only — nothing is published
            until you export or push, and you can undo an AI change.</p>
          </Banner>
          <p className="field-hint" role="status">{config.endpoint && config.model ? `Ready: ${config.model}` : `Not ready yet — missing ${!config.endpoint ? 'service address' : 'model name'}. Fill in “Your AI account” first.`}</p>
        <p className="field-hint">
          Live preview: the model edits the current page with page tools (and any MCP tools); edits land in your
          local draft automatically — check them in Editor → Preview. A full page returned in an{' '}
          <code>html</code> code block can also be applied manually. Nothing is pushed until you review and push.
          {pagePath ? ` Current page context: ${pagePath}.` : ' Pull a site and select a page to give the model page context.'}
        </p>
        <div className="chat-log" aria-live="polite" aria-label="AI chat messages">
          {messages.length === 0 ? (
            <p className="field-hint">
              Ask for a rewrite, a new section, alt text, or let MCP tools fetch what the model needs.
            </p>
          ) : (
            messages.map((message) => {
              const block = message.role === 'assistant' ? htmlBlock(message.content) : null;
              return (
                <div key={message.id} className={`chat-msg chat-${message.role}`}>
                  <span className="chat-role">
                    {message.role === 'tool' ? `Tool result — ${message.toolName ?? 'tool'}` : message.role}
                  </span>
                  <pre className="chat-body">{message.content}</pre>
                  {block ? (
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      disabled={!pagePath}
                      title={pagePath ? `Apply to ${pagePath} draft` : 'Select a page in the Editor first'}
                      onClick={() => onApplyHtml(block)}
                    >
                      Apply HTML to {pagePath ?? 'current page'} draft
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
          {sending ? <Spinner label="Model is thinking (tool calls may run)…" /> : null}
          <div ref={chatEndRef} />
        </div>
        <form onSubmit={sendChat} className="chat-form">
          <label className="sr-only" htmlFor="chat-input">
            Message to the AI
          </label>
          <textarea
            id="chat-input"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="Rewrite the hero section to be punchier… (Ctrl+Enter to send)"
          />
          <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()}>
            <IconSend size={16} /> Send
          </button>
        </form>
      </div>
    </section>
  );
}
