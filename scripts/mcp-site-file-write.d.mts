export function compareAndWriteFile(
  filePath: string,
  bytes: Uint8Array,
  expectedSha256?: unknown,
): Promise<string>;
