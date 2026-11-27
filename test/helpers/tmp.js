// Temp folders for tests, removed when the test file's process ends.
//
// A process that is killed outright (SIGKILL, as a timed-out mutation run can be) can't clean
// up, so every folder carries a marker file and the next run removes marked folders older than
// a day. Only folders with the marker are ever removed.
import { readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const MARKER = '.redirect-map-test';
const STALE_MS = 24 * 60 * 60 * 1000;

const made = [];
const cleanUp = () => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
};
process.on('exit', cleanUp);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    cleanUp();
    process.kill(process.pid, signal); // then end the way the signal would have
  });
}

// Leftovers from earlier runs that were killed before they could clean up.
try {
  for (const name of readdirSync(tmpdir())) {
    const dir = join(tmpdir(), name);
    try {
      if (Date.now() - statSync(join(dir, MARKER)).mtimeMs > STALE_MS) rmSync(dir, { recursive: true, force: true });
    } catch {
      // not one of ours, or already gone
    }
  }
} catch {
  // tmpdir unreadable: nothing to sweep
}

export async function tempDir(prefix = 'rmc-test-') {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  writeFileSync(join(dir, MARKER), '');
  made.push(dir);
  return dir;
}
