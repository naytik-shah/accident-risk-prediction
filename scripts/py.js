#!/usr/bin/env node
// Cross-platform runner for the ml-service virtualenv's Python, used by the
// root package.json scripts so they work on both Windows and macOS/Linux.
//
//   node scripts/py.js [--cwd <dir>] <python args...>   run the venv's python
//   node scripts/py.js --create-venv                    create ml-service/.venv
//
// <dir> is relative to the repo root. On Windows the venv python is
// .venv\Scripts\python.exe; elsewhere it is .venv/bin/python.
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const venv = path.join(root, 'ml-service', '.venv');
const venvPython = isWin
  ? path.join(venv, 'Scripts', 'python.exe')
  : path.join(venv, 'bin', 'python');

const MIN = [3, 11]; // requirements.txt pins numpy 2.x / pandas 3.x

function pythonVersion(cmd) {
  const r = spawnSync(cmd, ['-c', 'import sys; print(sys.version_info[0], sys.version_info[1])'], { encoding: 'utf8' });
  if (r.status !== 0 || !r.stdout) return null;
  return r.stdout.trim().split(' ').map(Number);
}

function findBasePython() {
  const candidates = process.env.PYTHON
    ? [process.env.PYTHON]
    : isWin
      ? ['python', 'py']
      : ['python3.12', 'python3.14', 'python3.13', 'python3.11', 'python3', 'python'];
  for (const cmd of candidates) {
    const v = pythonVersion(cmd);
    if (v && (v[0] > MIN[0] || (v[0] === MIN[0] && v[1] >= MIN[1]))) return cmd;
  }
  console.error(`No Python >= ${MIN.join('.')} found (tried: ${candidates.join(', ')}). Install Python 3.12 or set PYTHON=<path>.`);
  process.exit(1);
}

let args = process.argv.slice(2);

if (args[0] === '--create-venv') {
  const base = findBasePython();
  console.log(`Creating ml-service/.venv with ${base}`);
  const r = spawnSync(base, ['-m', 'venv', venv], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

let cwd = root;
if (args[0] === '--cwd') {
  cwd = path.resolve(root, args[1]);
  args = args.slice(2);
}

if (!fs.existsSync(venvPython)) {
  console.error(`Virtualenv python not found at ${venvPython}. Run "npm run setup" first.`);
  process.exit(1);
}

const child = spawn(venvPython, args, { cwd, stdio: 'inherit' });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => child.kill(sig));
}
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
