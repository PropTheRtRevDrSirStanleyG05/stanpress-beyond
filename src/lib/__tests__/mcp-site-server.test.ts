import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface, type Interface } from 'node:readline';
import { compareAndWriteFile } from '../../../scripts/mcp-site-file-write.mjs';

class Client {
  private pending = new Map<number, (value: Record<string, unknown>) => void>();
  private id = 0;
  private lines: Interface;
  constructor(private process: ChildProcessWithoutNullStreams) {
    this.lines = createInterface({ input: process.stdout });
    this.lines.on('line', (line) => {
      const message = JSON.parse(line) as Record<string, unknown>;
      const resolve = this.pending.get(Number(message.id));
      if (resolve) { this.pending.delete(Number(message.id)); resolve(message); }
    });
  }
  call(method: string, params?: Record<string, unknown>) {
    const id = ++this.id;
    const promise = new Promise<Record<string, unknown>>((resolve) => this.pending.set(id, resolve));
    this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`);
    return promise;
  }
  notify(method: string) { this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`); }
  close() { this.lines.close(); }
}

describe('site-scoped MCP server', () => {
  let root = '';
  let outside = '';
  let child: ChildProcessWithoutNullStreams;
  let client: Client;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'stanpress-site-mcp-'));
    outside = await mkdtemp(path.join(tmpdir(), 'stanpress-outside-'));
    await writeFile(path.join(root, 'index.html'), '<h1>Local site</h1>');
    await writeFile(path.join(root, '.env'), 'PRIVATE=do-not-read');
    await writeFile(path.join(outside, 'outside.txt'), 'outside');
    await symlink(path.join(outside, 'outside.txt'), path.join(root, 'escape.txt'));
    const server = path.resolve(process.cwd(), 'scripts/mcp-site-server.mjs');
    child = spawn(process.execPath, [server], { cwd: root, stdio: 'pipe' });
    client = new Client(child);
  });
  afterAll(async () => {
    client?.close(); child?.kill('SIGTERM');
    if (root) await rm(root, { recursive: true, force: true });
    if (outside) await rm(outside, { recursive: true, force: true });
  });

  it('initializes, lists files, and exposes only scoped list/read/write tools', async () => {
    const initialized = await client.call('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect((initialized.result as Record<string, unknown>).serverInfo).toMatchObject({ name: 'stanpress-site-files' });
    client.notify('notifications/initialized');
    const listed = await client.call('tools/list');
    expect((listed.result as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)).toEqual(['site_list_files', 'site_read_file', 'site_write_file']);
    const files = await client.call('tools/call', { name: 'site_list_files', arguments: {} });
    const fileList = (files.result as { content: [{ text: string }] }).content[0].text;
    expect(fileList).toContain('index.html');
    expect(fileList).not.toContain('.env');
  });

  it('reads and compare-before-writes local text files', async () => {
    const read = await client.call('tools/call', { name: 'site_read_file', arguments: { path: 'index.html' } });
    const file = JSON.parse((read.result as { content: [{ text: string }] }).content[0].text) as { sha256: string; content: string };
    expect(file.content).toBe('<h1>Local site</h1>');
    const write = await client.call('tools/call', { name: 'site_write_file', arguments: { path: 'index.html', content: '<h1>Updated</h1>', expectedSha256: file.sha256 } });
    expect((write.result as { isError?: boolean }).isError).toBeUndefined();
    expect(await readFile(path.join(root, 'index.html'), 'utf8')).toBe('<h1>Updated</h1>');
    const stale = await client.call('tools/call', { name: 'site_write_file', arguments: { path: 'index.html', content: 'stale', expectedSha256: file.sha256 } });
    expect((stale.result as { isError: boolean }).isError).toBe(true);
  });

  it('allows only one concurrent write using the same expected SHA-256', async () => {
    const target = path.join(root, 'concurrent.html');
    const original = Buffer.from('<h1>Original</h1>');
    await writeFile(target, original);
    const expectedSha256 = createHash('sha256').update(original).digest('hex');

    const results = await Promise.allSettled([
      compareAndWriteFile(target, Buffer.from('<h1>First</h1>'), expectedSha256),
      compareAndWriteFile(target, Buffer.from('<h1>Second</h1>'), expectedSha256),
    ]);
    const successes = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter((result) => result.status === 'rejected');

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(1);
    if (failures[0]?.status === 'rejected') {
      expect(failures[0].reason).toBeInstanceOf(Error);
      expect(failures[0].reason.message).toContain('File changed since it was read');
    }
    expect(['<h1>First</h1>', '<h1>Second</h1>']).toContain(await readFile(target, 'utf8'));
  });

  it('blocks traversal, secret paths, escaping symlinks, and credential-shaped writes', async () => {
    for (const relative of ['../outside.txt', '.env', 'escape.txt']) {
      const result = await client.call('tools/call', { name: 'site_read_file', arguments: { path: relative } });
      expect((result.result as { isError: boolean }).isError).toBe(true);
    }
    const secretWrite = await client.call('tools/call', { name: 'site_write_file', arguments: { path: 'index.html', content: 'token=ghp_abcdefghijklmnopqrstuvwxyz123456' } });
    expect((secretWrite.result as { isError: boolean }).isError).toBe(true);
  });
});
