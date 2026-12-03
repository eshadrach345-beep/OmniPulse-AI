// Shared by the Auto-Edit tests: transpile the two TypeScript modules to temporary ESM files and import them.
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
export async function loadAutoEdit() {
  const out = {};
  const opts = { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } };
  const core = ts.transpileModule(await fs.readFile(new URL('../server/lib/auto-edit.ts', import.meta.url), 'utf8'), { ...opts, fileName: 'auto-edit.ts' }).outputText;
  const corePath = path.resolve('scripts/.tmp-auto-edit.mjs');
  await fs.writeFile(corePath, core);
  const runnerSrc = (await fs.readFile(new URL('../server/lib/auto-edit-runner.ts', import.meta.url), 'utf8')).replace("from './auto-edit.js'", "from './.tmp-auto-edit.mjs'");
  const runner = ts.transpileModule(runnerSrc, { ...opts, fileName: 'auto-edit-runner.ts' }).outputText;
  const runnerPath = path.resolve('scripts/.tmp-auto-edit-runner.mjs');
  await fs.writeFile(runnerPath, runner);
  Object.assign(out, await import(pathToFileURL(corePath).href), await import(pathToFileURL(runnerPath).href));
  out.cleanup = async () => { await fs.rm(corePath, { force: true }); await fs.rm(runnerPath, { force: true }); };
  return out;
}
