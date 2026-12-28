import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Connect, Plugin } from 'vite';

const run = promisify(execFile);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Only Vite serves this endpoint. The distributed application invokes Rust through Tauri.
export function financePreview(root: string): Plugin {
  const crate = join(root, 'src-tauri');
  const workspaceId = createHash('sha256').update(root).digest('hex').slice(0, 16);
  const profiles = join(tmpdir(), 'weekora-finance-preview', workspaceId);
  const target = resolve(crate, process.env.CARGO_TARGET_DIR || 'target');
  const executable = join(
    target,
    'debug',
    'examples',
    process.platform === 'win32' ? 'finance-preview.exe' : 'finance-preview'
  );
  let ready: Promise<void> | undefined;
  function prepare() {
    return (ready ??= (async () => {
      await run('cargo', ['build', '--quiet', '--example', 'finance-preview'], {
        cwd: crate,
        windowsHide: true,
      });
    })().catch((error) => {
      ready = undefined;
      throw error;
    }));
  }

  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url !== '/__weekora/finance') return next();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const fail = (status: number, error: string) => {
      res.statusCode = status;
      res.end(JSON.stringify({ error }));
    };
    if (req.method !== 'POST') return fail(405, 'Usá POST para abrir la demo.');
    if (
      req.headers.origin &&
      req.headers.origin !== 'http://' + req.headers.host &&
      req.headers.origin !== 'https://' + req.headers.host
    ) {
      return fail(403, 'Origen no permitido.');
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json')
      return fail(415, 'Se esperaba JSON.');
    let body;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 24 * 1024 * 1024) return fail(413, 'La solicitud es demasiado extensa.');
        chunks.push(part);
      }
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!body || typeof body.profile !== 'string' || !uuid.test(body.profile))
        return fail(400, 'Perfil de demo inválido.');
    } catch {
      return fail(400, 'Solicitud inválida.');
    }
    try {
      await prepare();
      // Windows can clear the temp directory while the Vite server is still running.
      await mkdir(profiles, { recursive: true });
      const database = join(profiles, body.profile + '.sqlite3');
      const result = await new Promise<string>((resolveResult, reject) => {
        const child = execFile(
          executable,
          [database],
          { windowsHide: true, maxBuffer: 48 * 1024 * 1024 },
          (error, stdout) => {
            if (error) reject(error);
            else resolveResult(stdout);
          }
        );
        child.stdin?.on('error', reject);
        child.stdin?.end(
          JSON.stringify({
            today: body.today,
            startEmpty: body.startEmpty === true,
            action: body.action,
            analysis: body.analysis,
            csv: body.csv,
            export: body.export,
            requestId: body.requestId,
            initialImport: body.initialImport,
            workspace: body.workspace,
          })
        );
      });
      const response = JSON.parse(result);
      if (response.error) return fail(400, response.error);
      res.end(result);
    } catch (error) {
      console.error('Demo financiera de Pulso:', error);
      fail(503, 'No se pudo iniciar la demo financiera local. Revisá la consola de Vite.');
    }
  };
  return {
    name: 'weekora-local-finance',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
