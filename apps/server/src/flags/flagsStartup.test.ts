import { afterEach, expect, test } from 'vitest';
import { createTestApp, type TestApp } from '../../test/testApp';

let t: TestApp | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

test('boot logs the active flag reader and nothing else about the flags', async () => {
  const lines: string[] = [];
  t = await createTestApp({ logStream: { write: (line) => lines.push(line) } });
  const logged = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  const flags = logged.filter((l) => l.module === 'flags');
  expect(flags).toHaveLength(1);
  expect(flags[0]).toMatchObject({ level: 30, module: 'flags', reader: 'fixed-v1' });
});
