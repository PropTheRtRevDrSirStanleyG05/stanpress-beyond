import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const TOKEN = '4e7b9c1a0f2d6e8b3c5a7d9f1e4b6c8a0f2d5e7b9c1a3d6e8f0b2c4a6d8e1f3';

function requestHeaders(token = TOKEN) {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-stanpress-timestamp': String(Date.now()),
    'x-stanpress-nonce': randomBytes(16).toString('hex'),
  };
}

describe('optional loopback HTTP MCP bridge', () => {
  let root = '';
  let child: ReturnType<typeof spawn>;
  let endpoint = '';

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'stanpress-site-http-mcp-'));
    await writeFile(path.join(root, 'index.html'), '<h1>Local site</h1>');
    await writeFile(path.join(root, '.env'), 'PRIVATE=do-not-return');
    const serverPath = path.resolve(process.cwd(), 'scripts/mcp-site-server.mjs');
    child = spawn(process.execPath, [serverPath, '--transport', 'loopback-http'], {
      cwd: root,
      env: {
        ...process.env,
        STANPRESS_MCP_ENABLE_LOOPBACK_HTTP: '1',
        STANPRESS_MCP_BEARER_TOKEN: TOKEN,
        STANPRESS_MCP_BEARER_TTL_SECONDS: '60',
        STANPRESS_MCP_HTTP_PORT: '0',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const stderrStream = child.stderr;
    if (!stderrStream) throw new Error('Bridge stderr stream is unavailable.');
    const lines = createInterface({ input: stderrStream });
    endpoint = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for loopback MCP bridge startup.')), 5000);
      lines.on('line', (line) => {
        const match = line.match(/at (http:\/\/127\.0\.0\.1:\d+\/mcp) \(loopback only\)/);
        const foundEndpoint = match?.[1];
        if (foundEndpoint) {
          clearTimeout(timeout);
          resolve(foundEndpoint);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timeout);
        reject(new Error(`Bridge exited before startup (code ${code}).`));
      });
    });
    lines.close();
  });

  afterAll(async () => {
    child?.kill('SIGTERM');
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('requires an explicit opt-in before it can start an HTTP listener', async () => {
    const serverPath = path.resolve(process.cwd(), 'scripts/mcp-site-server.mjs');
    const denied = spawn(process.execPath, [serverPath, '--transport', 'loopback-http'], {
      cwd: root,
      env: { ...process.env, STANPRESS_MCP_ENABLE_LOOPBACK_HTTP: '0', STANPRESS_MCP_BEARER_TOKEN: TOKEN },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    denied.stderr.setEncoding('utf8');
    denied.stderr.on('data', (chunk: string) => { stderr += chunk; });
    const code = await new Promise<number | null>((resolve) => denied.once('exit', resolve));
    expect(code).toBe(1);
    expect(stderr).toContain('explicit opt-in');
  });

  it('requires bearer authentication and refuses browser-origin requests', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const missingAuth = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${'0'.repeat(TOKEN.length)}`, 'content-type': 'application/json' },
      body,
    });
    expect(wrongAuth.status).toBe(401);

    const browserOrigin = await fetch(endpoint, {
      method: 'POST',
      headers: { ...requestHeaders(), origin: 'https://example.invalid' },
      body,
    });
    expect(browserOrigin.status).toBe(403);

    const stale = await fetch(endpoint, {
      method: 'POST',
      headers: { ...requestHeaders(), 'x-stanpress-timestamp': String(Date.now() - 61_000) },
      body,
    });
    expect(stale.status).toBe(401);
  });

  it('serves only scoped list/read/write tools through the authorized loopback endpoint', async () => {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: requestHeaders(),
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    const payload = await response.json() as { result: { tools: Array<{ name: string }> } };
    expect(payload.result.tools.map((tool) => tool.name)).toEqual(['site_list_files', 'site_read_file', 'site_write_file']);

    const list = await fetch(endpoint, {
      method: 'POST',
      headers: requestHeaders(),
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'site_list_files', arguments: {} } }),
    });
    const listPayload = await list.json() as { result: { content: Array<{ text: string }> } };
    const listedText = listPayload.result.content[0]?.text ?? '';
    expect(listedText).toContain('index.html');
    expect(listedText).not.toContain('.env');
  });

  it('rejects a repeated request nonce', async () => {
    const headers = requestHeaders();
    const body = JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' });
    const first = await fetch(endpoint, { method: 'POST', headers, body });
    expect(first.status).toBe(200);
    const replay = await fetch(endpoint, { method: 'POST', headers, body });
    expect(replay.status).toBe(409);
  });

  it('rejects bearer lifetimes outside the bounded 60-second to 24-hour window', async () => {
    const serverPath = path.resolve(process.cwd(), 'scripts/mcp-site-server.mjs');
    const invalidTtl = spawn(process.execPath, [serverPath, '--transport', 'loopback-http'], {
      cwd: root,
      env: {
        ...process.env,
        STANPRESS_MCP_ENABLE_LOOPBACK_HTTP: '1',
        STANPRESS_MCP_BEARER_TOKEN: TOKEN,
        STANPRESS_MCP_BEARER_TTL_SECONDS: '59',
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    invalidTtl.stderr.setEncoding('utf8');
    invalidTtl.stderr.on('data', (chunk: string) => { stderr += chunk; });
    const code = await new Promise<number | null>((resolve) => invalidTtl.once('exit', resolve));
    expect(code).toBe(1);
    expect(stderr).toContain('must be an integer from 60 to 86400');
  });
});
