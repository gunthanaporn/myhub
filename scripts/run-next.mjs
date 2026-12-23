import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');

const args = process.argv.slice(2);
const env = { ...process.env };

// On Windows/corporate networks with custom root CAs installed in the OS store,
// Node 22.15+/24 supports --use-system-ca so server-side fetch() to Supabase
// verifies TLS against the system certificate store without disabling TLS.
if (process.allowedNodeEnvironmentFlags.has('--use-system-ca')) {
  const existing = (env.NODE_OPTIONS || '').trim();
  if (!existing.includes('--use-system-ca')) {
    env.NODE_OPTIONS = existing ? `${existing} --use-system-ca` : '--use-system-ca';
  }
}

const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: 'inherit',
  env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
