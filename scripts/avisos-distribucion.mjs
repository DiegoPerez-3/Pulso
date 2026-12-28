// Generar en cada instalador. Los textos se leen de los paquetes fijados en los lockfiles.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const read = path => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').trim();
const lock = JSON.parse(read('package-lock.json'));
const cargo = JSON.parse(execFileSync('cargo', [
  'metadata', '--manifest-path', 'src-tauri/Cargo.toml', '--locked',
  '--format-version', '1', '--filter-platform', 'x86_64-pc-windows-msvc',
], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));

const folder = 'src-tauri/notices';
const expected = ['Inter.txt', 'Lucide.txt', 'Recursos.txt', 'Dependencias.txt'];
if (readdirSync(folder).some(name => !expected.includes(name))) {
  throw Error('Hay archivos inesperados en ' + folder);
}

// Versiones cuyo paquete publicado no incluye el texto en la raíz.
const supplement = new Map([
  ['react-remove-scroll-bar@2.3.8', 'react-remove-scroll-bar'],
  ['alloc-stdlib@0.3.0', 'alloc-stdlib'],
  ['clipboard-win@5.4.3', 'clipboard-win'],
  ['dasp_sample@0.11.0', 'dasp_sample'],
  ['tauri-plugin@2.7.4', 'tauri-plugin'],
  ['webview2-com@0.39.1', 'webview2-com'],
  ['webview2-com-sys@0.39.1', 'webview2-com'],
  ['webview2-com-macros@0.8.1', 'webview2-com'],
]);

const texts = new Map();
const packages = [];
function register(source, name, version, license, path) {
  const id = name + '@' + version;
  const files = readdirSync(path, { withFileTypes: true })
    .filter(f => f.isFile() && /^(licen[cs]e|copying|notice)([._-]|$)/i.test(f.name))
    .map(f => f.name).sort();
  if (name === 'ring') files.push('third_party/fiat/LICENSE');
  const parts = files.map(f => read(join(path, f)));
  if (!parts.length && supplement.has(id)) {
    parts.push(read('scripts/licencias/' + supplement.get(id) + '.txt'));
  }
  if (id === 'isarray@1.0.0' && !parts.length) {
    const mit = read(join(path, 'README.md')).split('## License\n')[1];
    parts.push(mit?.trim().replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
  }
  if (id === 'selectors@0.38.0' && license === 'MPL-2.0' && !parts.length) {
    const mpl = cargo.packages.find(p => p.name === 'cssparser' && p.license === license);
    parts.push(read(join(dirname(mpl.manifest_path), 'LICENSE')));
  }
  if (!license || !parts.length || parts.some(t => !t || t.includes('\0') || t.includes('\uFFFD'))) {
    throw Error('Falta revisar la licencia de ' + id);
  }
  const refs = parts.map(text => {
    if (!texts.has(text)) texts.set(text, texts.size + 1);
    return '[' + texts.get(text) + ']';
  });
  const url = source === 'npm'
    ? 'https://www.npmjs.com/package/' + name + '/v/' + version
    : 'https://crates.io/crates/' + name + '/' + version;
  packages.push(source + ' · ' + id + ' · ' + license + ' · ' + refs.join(' ') + '\n' + url);
}

for (const [path, p] of Object.entries(lock.packages)) {
  if (!path || p.dev) continue;
  const meta = JSON.parse(read(join(path, 'package.json')));
  if (meta.version !== p.version) throw Error('Ejecutá npm ci para sincronizar ' + path);
  register('npm', meta.name, p.version, p.license, path);
}
for (const p of cargo.packages) {
  if (p.id === cargo.resolve.root) continue;
  register('Cargo', p.name, p.version, p.license, dirname(p.manifest_path));
}
const blocks = [
  'Pulso · Avisos de terceros · Windows x64',
  'Dependencias de la interfaz y del árbol de Cargo para Windows, incluidas herramientas de compilación y pruebas. Los enlaces identifican las fuentes de cada versión. Los números remiten a los textos originales agrupados al final.',
  ...packages,
  ...Array.from(texts, ([text, id]) => '[' + id + ']\n' + text),
];
writeFileSync(join(folder, 'Dependencias.txt'), blocks.join('\n\n') + '\n');
console.log(packages.length, 'paquetes y', texts.size, 'textos de licencia y avisos.');
