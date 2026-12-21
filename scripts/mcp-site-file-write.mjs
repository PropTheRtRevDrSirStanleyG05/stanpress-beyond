import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const writeTails = new Map();

async function withPathLock(filePath, operation) {
  const previous = writeTails.get(filePath) ?? Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => gate);
  writeTails.set(filePath, tail);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (writeTails.get(filePath) === tail) writeTails.delete(filePath);
  }
}

/** Compare the current content hash and write while holding a per-file lock. */
export async function compareAndWriteFile(filePath, bytes, expectedSha256) {
  return withPathLock(filePath, async () => {
    let currentSha = 'missing';
    try {
      const existing = await fs.readFile(filePath);
      currentSha = createHash('sha256').update(existing).digest('hex');
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }

    if (expectedSha256 !== undefined && expectedSha256 !== currentSha) {
      throw new Error(`File changed since it was read (current SHA-256: ${currentSha}). Read it again before writing.`);
    }

    await fs.writeFile(filePath, bytes, { flag: 'w', mode: 0o600 });
    return createHash('sha256').update(bytes).digest('hex');
  });
}
