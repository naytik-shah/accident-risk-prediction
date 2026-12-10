#!/usr/bin/env node
// v3 phone demo link (TRD §27): `npm run share`
//  1. builds the app (client/dist), which the API server then serves on one port;
//  2. starts MongoDB + the model service + the API server (or reuses them if already running);
//  3. opens a free Cloudflare quick tunnel to that port and prints the https link;
//  4. on macOS keeps the Mac awake (caffeinate) while the link is up.
// Ctrl+C stops everything this script started. The link changes each run and needs no account.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
const children = [];

function envPort() {
  try {
    const m = readFileSync(join(root, 'server', '.env'), 'utf8').match(/^PORT=(\d+)/m);
    if (m) return Number(m[1]);
  } catch {
    // no .env: default below
  }
  return 5000;
}
const port = Number(process.env.PORT) || envPort();

const say = (msg) => console.log(`\x1b[36m[share]\x1b[0m ${msg}`);
const healthy = () => fetch(`http://localhost:${port}/api/health`).then((r) => r.ok, () => false);

function findCloudflared() {
  if (process.env.CLOUDFLARED && existsSync(process.env.CLOUDFLARED)) return process.env.CLOUDFLARED;
  const local = join(homedir(), '.local', 'bin', isWin ? 'cloudflared.exe' : 'cloudflared');
  if (existsSync(local)) return local;
  const which = spawnSync(isWin ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8' });
  return which.status === 0 ? which.stdout.split(/\r?\n/)[0].trim() : null;
}

function stopAll(code = 0) {
  for (const c of children.reverse()) if (c.exitCode == null) c.kill('SIGINT');
  setTimeout(() => process.exit(code), 800);
}
process.on('SIGINT', () => {
  say('stopping…');
  stopAll(0);
});
process.on('SIGTERM', () => stopAll(0));

async function main() {
  const cloudflared = findCloudflared();
  if (!cloudflared) {
    console.error('cloudflared was not found. Install it (see SETUP.md → "Phone demo link") or set CLOUDFLARED=/path/to/cloudflared.');
    process.exit(1);
  }

  say('building the app (client/dist)…');
  const build = spawnSync(npm, ['--prefix', 'client', 'run', 'build'], { cwd: root, stdio: 'inherit', shell: isWin });
  if (build.status !== 0) process.exit(build.status ?? 1);

  if (await healthy()) {
    say(`the app is already running on port ${port} — reusing it (it serves the fresh build).`);
  } else {
    say('starting the database, model service and API server…');
    const app = spawn(npm, ['start'], { cwd: root, stdio: 'inherit', shell: isWin, env: { ...process.env, NODE_ENV: 'production' } });
    children.push(app);
    app.on('exit', (code) => {
      say(`the app stopped (code ${code}).`);
      stopAll(code ?? 1);
    });
    const t0 = Date.now();
    while (!(await healthy())) {
      if (Date.now() - t0 > 120000) {
        console.error(`The API did not answer on port ${port} within 2 minutes. Is Docker running?`);
        stopAll(1);
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  if (process.platform === 'darwin') {
    // -d display, -i idle, -m disk, -s system (on AC power) stay awake while this script runs.
    children.push(spawn('caffeinate', ['-dims', '-w', String(process.pid)], { stdio: 'ignore' }));
    say('keeping the Mac awake while the link is up.');
  }

  say('opening the Cloudflare tunnel…');
  const tunnel = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(tunnel);
  let shown = false;
  const watch = (buf) => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !shown) {
      shown = true;
      const line = '─'.repeat(m[0].length + 4);
      console.log(`\n  ┌${line}┐\n  │  ${m[0]}  │\n  └${line}┘`);
      console.log('  Open this link on your phone (any network). It works while this window stays open.');
      console.log('  Location (report from GPS, Share my trip) works because the link is https.');
      console.log('  Press Ctrl+C to stop.\n');
    }
  };
  tunnel.stdout.on('data', watch);
  tunnel.stderr.on('data', watch);
  tunnel.on('exit', (code) => {
    say(`the tunnel closed (code ${code}).`);
    stopAll(code ?? 1);
  });
}

main();
