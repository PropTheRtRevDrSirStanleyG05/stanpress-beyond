#!/usr/bin/env node
/**
 * StanPress Beyond project-files MCP server (stdio JSON-RPC 2.0).
 * Scope is the process working directory selected by the user in the
 * external harness configuration. It never publishes or deletes files.
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { compareAndWriteFile } from './mcp-site-file-write.mjs';

const ROOT = await fs.realpath(process.cwd());
const MAX_LIST = 300;
const MAX_TEXT_BYTES = 1_000_000;
const MAX_WRITE_BYTES = 500_000;
const MAX_HTTP_BODY_BYTES = 1_000_000;
const SECRET_PATH = /(^|\/)(?:\.git|node_modules|\.ssh|\.aws|\.config|\.secrets?)(\/|$)|(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.pypirc|wp-config\.php|credentials?(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|.*\.(?:pem|p12|pfx|key))$/i;
const CREDENTIAL_VALUE = /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|ya29\.[0-9A-Za-z_-]{20,})\b)/;

function safeRelative(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\\') || raw.includes('\0')) {
    throw new Error('Provide a relative website file path.');
  }
  const normalized = path.posix.normalize(raw);
  if (normalized === '.' || normalized.startsWith('../') || normalized.startsWith('/') || normalized === '..') {
    throw new Error('Path must stay inside the selected website folder.');
  }
  if (SECRET_PATH.test(normalized)) throw new Error('That path is excluded because it may contain credentials or application internals.');
  return normalized;
}

function withinRoot(abs) {
  return abs === ROOT || abs.startsWith(ROOT + path.sep);
}

async function safeTarget(relative, { allowMissingFile = false } = {}) {
  const rel = safeRelative(relative);
  const abs = path.resolve(ROOT, ...rel.split('/'));
  if (!withinRoot(abs)) throw new Error('Path must stay inside the selected website folder.');
  let resolved;
  try { resolved = await fs.realpath(abs); }
  catch (err) {
    if (!allowMissingFile || err?.code !== 'ENOENT') throw err;
    const parent = await fs.realpath(path.dirname(abs));
    if (!withinRoot(parent)) throw new Error('Parent folder resolves outside the selected website folder.');
    resolved = abs;
  }
  if (!withinRoot(resolved)) throw new Error('Symlink resolves outside the selected website folder.');
  return { abs, relative: rel };
}

function textResult(text, isError = false) {
  return { content: [{ type: 'text', text: String(text) }], ...(isError ? { isError: true } : {}) };
}

function toolDefinitions() {
  return [
    {
      name: 'site_list_files',
      description: 'List website files under the selected project folder. Credential, VCS, and dependency directories are excluded. Returns at most 300 paths.',
      inputSchema: { type: 'object', properties: { prefix: { type: 'string', description: 'Optional relative folder prefix.' } } },
    },
    {
      name: 'site_read_file',
      description: 'Read one UTF-8 text file from the selected website folder (up to 1 MB).',
      inputSchema: { type: 'object', required: ['path'], properties: { path: { type: 'string', description: 'Relative path, such as index.html.' } } },
    },
    {
      name: 'site_write_file',
      description: 'Create or replace one UTF-8 text file in the selected website folder (up to 500 KB). This only edits the local folder; it does not publish or delete files.',
      inputSchema: { type: 'object', required: ['path', 'content'], properties: { path: { type: 'string' }, content: { type: 'string' }, expectedSha256: { type: 'string', description: 'Optional SHA-256 of the current file; use it to prevent overwriting a file changed since it was read. Use "missing" when creating a new file.' } } },
    },
  ];
}

async function listFiles(args) {
  const prefix = args.prefix ? safeRelative(args.prefix).replace(/\/$/, '') : '';
  const start = prefix ? (await safeTarget(prefix)).abs : ROOT;
  const found = [];
  const stack = [{ abs: start, rel: prefix }];
  while (stack.length && found.length < MAX_LIST) {
    const current = stack.pop();
    let entries;
    try { entries = await fs.readdir(current.abs, { withFileTypes: true }); }
    catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = current.rel ? `${current.rel}/${entry.name}` : entry.name;
      if (SECRET_PATH.test(rel)) continue;
      if (entry.isDirectory()) {
        if (stack.length < 1000) stack.push({ abs: path.join(current.abs, entry.name), rel });
      } else if (entry.isFile()) {
        found.push(rel);
        if (found.length >= MAX_LIST) break;
      }
    }
  }
  return textResult(JSON.stringify({ root: ROOT, paths: found, truncated: found.length >= MAX_LIST }, null, 2));
}

async function readFile(args) {
  const target = await safeTarget(args.path);
  const stat = await fs.stat(target.abs);
  if (stat.size > MAX_TEXT_BYTES) throw new Error('File is larger than the 1 MB read limit.');
  const bytes = await fs.readFile(target.abs);
  if (bytes.includes(0)) throw new Error('Binary files are not returned by this text-only tool.');
  const content = bytes.toString('utf8');
  if (content.includes('\uFFFD')) throw new Error('File is not valid UTF-8 text.');
  return textResult(JSON.stringify({ path: target.relative, sha256: createHash('sha256').update(bytes).digest('hex'), content }));
}

async function writeFile(args) {
  const target = await safeTarget(args.path, { allowMissingFile: true });
  if (typeof args.content !== 'string') throw new Error('content must be a string.');
  const bytes = Buffer.from(args.content, 'utf8');
  if (bytes.length > MAX_WRITE_BYTES) throw new Error('File is larger than the 500 KB write limit.');
  if (CREDENTIAL_VALUE.test(args.content)) throw new Error('Write refused because the content looks like it contains a credential.');
  const sha256 = await compareAndWriteFile(target.abs, bytes, args.expectedSha256);
  return textResult(JSON.stringify({ path: target.relative, sha256, bytesWritten: bytes.length, localOnly: true }));
}

async function callTool(name, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be an object.');
  if (name === 'site_list_files') return listFiles(args);
  if (name === 'site_read_file') return readFile(args);
  if (name === 'site_write_file') return writeFile(args);
  throw new Error(`Unknown tool: ${name}`);
}

async function handle(message) {
  if (!message || message.jsonrpc !== '2.0') return null;
  const id = Object.hasOwn(message, 'id') ? message.id : undefined;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, text) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });
  try {
    if (message.method === 'initialize') {
      return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'stanpress-site-files', version: '0.1.0' } });
    }
    if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled') return null;
    if (message.method === 'ping') return reply({});
    if (message.method === 'tools/list') return reply({ tools: toolDefinitions() });
    if (message.method === 'tools/call') {
      const params = message.params ?? {};
      const result = await callTool(params.name, params.arguments ?? {});
      return reply(result);
    }
    if (id === undefined) return null;
    return fail(-32601, `Method not found: ${String(message.method)}`);
  } catch (err) {
    if (message.method === 'tools/call') return reply(textResult(err instanceof Error ? err.message : String(err), true));
    return fail(-32603, err instanceof Error ? err.message : String(err));
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(JSON.stringify(body));
}

function validLoopbackHost(header, port) {
  if (typeof header !== 'string') return false;
  let parsed;
  try { parsed = new URL(`http://${header}`); } catch { return false; }
  return ['127.0.0.1', 'localhost'].includes(parsed.hostname.toLowerCase()) && (parsed.port === String(port) || (port === 80 && !parsed.port));
}

function readHttpBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_HTTP_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        reject(Object.assign(new Error('Request body exceeds the 1 MB limit.'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function checkReplayHeaders(req, seenNonces) {
  const rawTimestamp = req.headers['x-stanpress-timestamp'];
  const nonce = req.headers['x-stanpress-nonce'];
  if (typeof rawTimestamp !== 'string' || !/^\d{13}$/.test(rawTimestamp) || typeof nonce !== 'string' || !/^[A-Fa-f0-9]{32,128}$/.test(nonce)) {
    return 'invalid';
  }
  const timestamp = Number(rawTimestamp);
  const now = Date.now();
  if (timestamp < now - 60_000 || timestamp > now + 30_000) return 'stale';
  for (const [usedNonce, expiresAt] of seenNonces) {
    if (expiresAt <= now) seenNonces.delete(usedNonce);
  }
  if (seenNonces.has(nonce)) return 'replay';
  if (seenNonces.size >= 10_000) return 'capacity';
  seenNonces.set(nonce, timestamp + 60_000);
  return null;
}

async function handleHttpRequest(req, res, token, port, seenNonces) {
  if (!['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    sendJson(res, 403, { error: 'Loopback clients only.' });
    return;
  }
  if (!validLoopbackHost(req.headers.host, port)) {
    sendJson(res, 421, { error: 'Use the configured loopback MCP address.' });
    return;
  }
  if (req.headers.origin) {
    sendJson(res, 403, { error: 'Browser-origin requests are not accepted.' });
    return;
  }
  const authorization = req.headers.authorization;
  const match = typeof authorization === 'string' ? authorization.match(/^Bearer ([A-Za-z0-9_-]{32,256})$/) : null;
  const supplied = match ? Buffer.from(match[1]) : Buffer.alloc(0);
  const expected = Buffer.from(token);
  const tokenMatches = Boolean(match) && supplied.length === expected.length && timingSafeEqual(supplied, expected);
  if (!tokenMatches) {
    sendJson(res, 401, { error: 'Valid bearer authentication is required.' });
    return;
  }
  const replayCheck = checkReplayHeaders(req, seenNonces);
  if (replayCheck === 'replay') {
    sendJson(res, 409, { error: 'This request nonce has already been used.' });
    return;
  }
  if (replayCheck === 'capacity') {
    sendJson(res, 429, { error: 'Too many recent request nonces; retry after the replay window expires.' });
    return;
  }
  if (replayCheck) {
    sendJson(res, 401, { error: 'Fresh timestamp and unique request nonce headers are required.' });
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    sendJson(res, 405, { error: 'Only POST is supported.' });
    return;
  }
  let url;
  try { url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`); } catch { url = null; }
  if (!url || url.pathname !== '/mcp' || url.search) {
    sendJson(res, 404, { error: 'Not found.' });
    return;
  }
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(String(req.headers['content-type'] ?? ''))) {
    sendJson(res, 415, { error: 'Content-Type must be application/json.' });
    return;
  }
  const contentLength = req.headers['content-length'];
  if (contentLength && Number(contentLength) > MAX_HTTP_BODY_BYTES) {
    req.resume();
    sendJson(res, 413, { error: 'Request body exceeds the 1 MB limit.' });
    return;
  }

  let message;
  try { message = JSON.parse(await readHttpBody(req)); }
  catch (error) {
    if (error?.statusCode === 413) sendJson(res, 413, { error: error.message });
    else sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } });
    return;
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'A single JSON-RPC object is required.' } });
    return;
  }
  const response = await handle(message);
  if (response) sendJson(res, 200, response);
  else {
    res.writeHead(202, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end();
  }
}

async function startLoopbackHttp() {
  if (process.env.STANPRESS_MCP_ENABLE_LOOPBACK_HTTP !== '1') {
    throw new Error('Loopback HTTP requires STANPRESS_MCP_ENABLE_LOOPBACK_HTTP=1 as an explicit opt-in.');
  }
  const token = process.env.STANPRESS_MCP_BEARER_TOKEN ?? '';
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    throw new Error('Set STANPRESS_MCP_BEARER_TOKEN to a random value containing 32–256 URL-safe characters.');
  }
  const rawPort = process.env.STANPRESS_MCP_HTTP_PORT ?? '0';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('STANPRESS_MCP_HTTP_PORT must be an integer from 0 to 65535.');
  }
  const tokenTtlSeconds = Number(process.env.STANPRESS_MCP_BEARER_TTL_SECONDS ?? '3600');
  if (!Number.isInteger(tokenTtlSeconds) || tokenTtlSeconds < 60 || tokenTtlSeconds > 86400) {
    throw new Error('STANPRESS_MCP_BEARER_TTL_SECONDS must be an integer from 60 to 86400; the default is 3600.');
  }
  const seenNonces = new Map();
  const server = http.createServer((req, res) => {
    void handleHttpRequest(req, res, token, server.address()?.port ?? port, seenNonces).catch(() => {
      if (!res.headersSent) sendJson(res, 500, { error: 'Request failed.' });
      else res.destroy();
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not determine the loopback MCP address.');
  process.stderr.write(`StanPress site MCP bridge ready for ${ROOT} at http://127.0.0.1:${address.port}/mcp (loopback only)\n`);
  const expiryTimer = setTimeout(() => {
    process.stderr.write('StanPress site MCP bridge token expired; stopping the loopback listener.\n');
    server.close();
    server.closeAllConnections();
  }, tokenTtlSeconds * 1000);
  expiryTimer.unref();
}

const transportArg = process.argv.indexOf('--transport');
const loopbackHttpRequested = process.argv.includes('--transport=loopback-http') || (transportArg >= 0 && process.argv[transportArg + 1] === 'loopback-http');
const hasTransportArg = process.argv.some((arg) => arg === '--transport' || arg.startsWith('--transport='));

if (loopbackHttpRequested) {
  try { await startLoopbackHttp(); }
  catch (error) {
    process.stderr.write(`StanPress site MCP bridge stopped: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
} else if (hasTransportArg) {
  process.stderr.write('Unsupported transport. Use --transport loopback-http or omit --transport for stdio.\n');
  process.exitCode = 1;
} else if (!process.stdin.isTTY) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    queue = queue.then(async () => {
      let request;
      try { request = JSON.parse(line); } catch { return; }
      const response = await handle(request);
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    }).catch(() => { /* keep the protocol loop alive after an individual failure */ });
  });
} else {
  process.stderr.write(`StanPress site MCP server ready for ${ROOT}\n`);
}
