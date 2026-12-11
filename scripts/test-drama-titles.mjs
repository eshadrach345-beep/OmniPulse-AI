import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = fs.readFileSync(new URL('../server/lib/prompts.ts', import.meta.url), 'utf8');
const fn = src.slice(src.indexOf('export function matureTitle'));
const js = ts.transpileModule(fn, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { matureTitle } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

assert.equal(matureTitle('💔 The Billionaire’s Secret Bride!!! 💍'), 'The Billionaire’s Secret Bride');
assert.equal(matureTitle('THE HEIRESS RETURNS'), 'The Heiress Returns');
assert.equal(matureTitle('Silent Vows - Part 1'.replace(' - ', ' ')), 'Silent Vows');
assert.equal(matureTitle('Episode 3: Ashes of the Crown'), 'Ashes of the Crown');
assert.equal(matureTitle('"His Secret Wife" #drama #fyp'), 'His Secret Wife');
assert.equal(matureTitle('', 'Untitled Production'), 'Untitled Production');
assert.ok(!src.includes('<catchy title>'), 'writer prompts ask for a mature title');

const drama = fs.readFileSync(new URL('../src/components/DramaStudio.tsx', import.meta.url), 'utf8');
assert.match(drama, /r\.deapiEnabled \? 'deapi'/, 'deAPI is the default engine when it is connected');
assert.match(fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), /<DramaStudio/);
console.log('Drama Studio checks passed.');
