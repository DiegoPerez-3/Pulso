import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const command = process.argv[2] ?? 'build';
if (!['dev', 'build'].includes(command)) throw new Error('Usá dev o build.');
const root = fileURLToPath(new URL('..', import.meta.url));
const cli = require.resolve('@tauri-apps/cli/tauri.js');
const empty = command === 'build' && process.argv.includes('--sin-ejemplos');
const feature = empty ? 'pulso-demo-empty' : 'pulso-demo';
const target = new URL('../src-tauri/target-pulso-demo/', import.meta.url);
const args = [cli, command, '--features', feature, '--config', 'src-tauri/tauri.pulso-demo.conf.json'];
if (command === 'build') args.push('--bundles', 'nsis');
const child = spawn(process.execPath, args, {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
  env: {
    ...process.env,
    CARGO_TARGET_DIR: fileURLToPath(empty ? new URL('sin-ejemplos/', target) : target),
  },
});
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
