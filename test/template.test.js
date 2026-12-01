import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProjects } from '../lib/projects.js';
import { readSite } from '../lib/site.js';

test('new lesson repos start on main with the template and an editable site', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lesson-template-test-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const t3 = join(directory, 't3-fixture');
  await writeFile(t3, '#!/bin/sh\nexit 0\n', { mode: 0o700 });
  const projects = createProjects({ project: 'studio', baseRef: 'main', directory, binary: t3 });
  const lesson = { id: '11111111-1111-4111-8111-111111111111' };
  const { address } = await projects.forLesson(lesson);
  const git = (...args) => execFileSync('git', ['-C', address, ...args], { encoding: 'utf8' }).trim();

  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(git('branch', '--list', '--format=%(refname:short)'), 'main');
  assert.deepEqual(git('ls-tree', '-r', '--name-only', 'HEAD').split('\n'), [
    '.gitignore', 'AGENTS.md', 'README.md', 'package-lock.json', 'package.json', 'scenes/.gitkeep',
    'site/lesson-studio.png', 'sources/.gitkeep', 'tools/add.mjs', 'tools/mermaid.mjs', 'tools/plot.mjs', 'tools/render.mjs',
  ]);
  const mark = await readFile(join(address, 'site/lesson-studio.png'));
  assert.deepEqual(mark, await readFile(new URL('../templates/lesson/site/lesson-studio.png', import.meta.url)));
  const manifest = JSON.parse(await readFile(join(address, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.dependencies), ['pele']);
  const profiles = execFileSync(process.execPath, [join(address, 'tools/add.mjs')], { encoding: 'utf8' });
  assert.match(profiles, /npm run tools -- equations/);
  assert.match(profiles, /npm run tools -- geometry/);

  const page = '<!doctype html><html><head><title>My lesson</title></head><body><img src="./lesson-studio.png" alt="Lesson Studio"></body></html>';
  const index = join(address, 'site/index.html');
  await writeFile(index, page);
  await projects.forLesson(lesson);
  assert.equal(await readFile(index, 'utf8'), page);
  const result = await readSite(address, []);
  assert.ok(result.site.html.includes('data:image/png;base64,' + mark.toString('base64')));
});

test('the bundled author commands produce standalone diagrams and equations', async () => {
  const tool = new URL('../dist/lesson-tools/render.mjs', import.meta.url).pathname;
  const render = (kind, source) => execFileSync(process.execPath, [tool, kind, '-'], {
    input: source, encoding: 'utf8',
  });
  assert.match(render('mermaid', 'flowchart TD\n A[Leaf] --> B[Cellulose]'), /<svg[\s\S]*Cellulose/);
  assert.match(render('math', String.raw`\frac{x}{2}`), /<math[\s\S]*<mfrac>/);
  const plot = await readFile(new URL('../dist/lesson-tools/plot.js', import.meta.url), 'utf8');
  assert.match(plot, /^var Plot=/);
  assert.doesNotMatch(plot, /<\/script/i);
});
