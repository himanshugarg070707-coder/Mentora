import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAgent } from '../lib/agent.js';
import { readSite } from '../lib/site.js';
import { starterLesson, validateLesson } from '../lib/lesson.js';
import { lessonHtml } from '../lib/render.js';

test('each request launches its own T3 worktree and consumes the site it writes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lesson-teaching-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = join(dir, 'calls.jsonl');
  const binary = join(dir, 't3-fixture');
  await writeFile(binary, `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const root = ${JSON.stringify(dir)};
const log = ${JSON.stringify(log)};
const prompt = ['start','send'].includes(args[1]) ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(log, JSON.stringify({ args, prompt }) + '\\n');
if (args[1] === 'start') {
  const ordinal = fs.readFileSync(log, 'utf8').split('\\n').filter(l => l.includes('"thread","start"')).length;
  const id = 'task-' + ordinal;
  fs.mkdirSync(path.join(root, id, 'site'), {recursive:true});
  fs.writeFileSync(path.join(root, id, 'model'), args[args.indexOf('--model') + 1]);
  fs.writeFileSync(path.join(root, id, 'site', 'index.html'),
    '<!doctype html><html><head><title>Custom ' + ordinal + '</title></head><body><main id="own-layout">Lesson</main></body></html>');
  console.log(JSON.stringify({ threadId:id, runId:id+'-run' }));
}
if (args[1] === 'send') {
  const id = args[2];
  const reject = path.join(root, 'reject-send');
  if (fs.existsSync(reject)) {
    fs.rmSync(reject);
    process.exit(1);
  }
  const ordinal = fs.readFileSync(log, 'utf8').split('\\n').filter(l => l.includes('"thread","send"')).length;
  fs.writeFileSync(path.join(root, id, 'followup'), JSON.stringify({ ordinal, shows:0 }));
  console.log(JSON.stringify({ runId:id+'-followup-'+ordinal }));
}
if (args[1] === 'show') {
  const id = args[2];
  const model = fs.readFileSync(path.join(root, id, 'model'), 'utf8');
  const continuation = path.join(root, id, 'followup');
  if (fs.existsSync(continuation)) {
    const { ordinal, shows } = JSON.parse(fs.readFileSync(continuation,'utf8'));
    const checked = shows > 0;
    fs.writeFileSync(continuation, JSON.stringify({ ordinal, shows:shows+1 }));
    const runId = id+'-followup-'+ordinal;
    if (ordinal>8 || shows>6) process.exit(1);
    const stopped = ordinal===5 && shows===1;
    const superseded = ([3,4].includes(ordinal) && checked) || (ordinal===5 && shows>1);
    const nativeRun = superseded ? 'native-turn' : undefined;
    const messages = ordinal===2?[]:[{role:'assistant',runId,
      text:checked && ![4,5].includes(ordinal)
        ? '<studio-reply>\\nCheck the smallest enclosing scope.\\n</studio-reply>'
        : 'Checking the example.'}];
    if (nativeRun) messages.push({role:'assistant',runId:nativeRun,text:'Unrelated native reply.'});
    console.log(JSON.stringify({ thread: { model,
      status:stopped?'interrupted':checked&&!nativeRun?'completed':'running',
      latestRunId:nativeRun||runId, activeRunId:nativeRun||(!checked?runId:undefined) }, messages }));
    process.exit(0);
  }
  const marker = path.join(root, id, 'checked');
  const first = !fs.existsSync(marker);
  if (first) fs.writeFileSync(marker, '');
  console.log(JSON.stringify({ thread:{ model, status:first?'waiting':'completed',
    latestRunId:id+'-run', worktreePath:path.join(root,id)}, messages:[{text:'Finished the site. This is not JSON.'}] }));
}
`, { mode: 0o700 });
  const agent = createAgent({ project: 'parent-app', baseRef: 'main', directory: join(dir, 'repos'), binary,
    provider: 'demo-provider', model: 'gpt-6.1-terra', buildModels: ['gpt-6.2-sol'],
    effort: 'medium', github: null, pollMs: 1 });
  const request = 'Teach scope lookup. Use {{designGuide}} as literal text in the example.';
  const lesson = { id: '11111111-1111-4111-8111-111111111111', brief: { minutes: 5, request },
    thread: null, messages: [], sources: [{ name: 'notes.md', text: 'private notes '.repeat(2000) }],
    revisions: [], published: null };
  const bind = project => { lesson.project = project; };
  const rememberThread = id => { lesson.thread = id; };
  const draftProgress = [];
  const first = await agent.respond('task', lesson, rememberThread, bind, undefined,
    { onProgress: stage => draftProgress.push(stage) });
  assert.equal(first.site.title, 'Custom 1');
  assert.deepEqual(draftProgress, ['drafting', 'checking', 'saving']);
  assert.ok(lesson.project.dedicated);
  assert.match(await readFile(join(lesson.project.address, 'README.md'), 'utf8'), /parent-app/);
  lesson.revisions.push({ id: 'old', site: first.site.html });
  lesson.brief.model = 'gpt-6.2-sol';
  const second = await agent.respond('task', lesson, rememberThread, bind);
  assert.equal(second.site.title, 'Custom 2');
  lesson.messages.push({ role: 'assistant', text: 'The T3 task stopped before finishing the lesson. Open the task or retry.' });
  const recovered = await agent.respond('task', lesson, rememberThread, bind, undefined, { retry: true });
  assert.equal(recovered.site.title, second.site.title);
  const calls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(calls.map(call => call.args.slice(0, 2)),
    [['project', 'add'], ['thread', 'start'], ['thread', 'show'], ['thread', 'show'],
      ['thread', 'start'], ['thread', 'show'], ['thread', 'show'], ['thread', 'show'], ['thread', 'show']]);
  assert.equal(calls[1].args[2], lesson.project.address);
  assert.deepEqual(calls[2].args.slice(-3), ['--messages', '0', '--json']);
  assert.deepEqual(calls[1].args.slice(-6),
    ['--provider', 'demo-provider', '--model', 'gpt-6.1-terra', '--option', 'reasoningEffort=medium']);
  assert.deepEqual(calls[4].args.slice(-6),
    ['--provider', 'demo-provider', '--model', 'gpt-6.2-sol', '--option', 'reasoningEffort=medium']);
  assert.equal(lesson.thread, 'task-2');
  assert.ok(calls[1].prompt.startsWith(request + '\n\n'));
  assert.match(calls[1].prompt, /\$teacher/);
  assert.match(calls[1].prompt, /\$frontend-design/);
  assert.match(calls[1].prompt, /teacher .*SKILL.md/);
  assert.match(calls[1].prompt, /learning-router .*SKILL.md/);
  assert.match(calls[1].prompt, /frontend-design .*SKILL.md/);
  assert.match(calls[1].prompt, /ui-ux-pro-max .*SKILL.md/);
  const guide = calls[1].prompt.match(/^Lesson design guide: (.+)$/m)[1];
  assert.match(await readFile(guide, 'utf8'), /Design from the subject/);
  assert.doesNotMatch(calls[1].prompt, /private notes private notes/);
  const input = JSON.parse(calls[1].prompt.split('\nInput: ')[1]);
  assert.equal(await readFile(input.sources[0].path, 'utf8'), lesson.sources[0].text);
  const edit = JSON.parse(calls[4].prompt.split('\nInput: ')[1]);
  assert.equal(await readFile(edit.priorRevision, 'utf8'), first.site.html);

  lesson.brief.model = 'gpt-6.1-terra';
  lesson.followupRequest = 'Give me a hint about lookup.';
  const newSource = { name: 'new-notes.md', text: 'Private note attached after the task.' };
  lesson.sources.push(newSource);
  const progress = [];
  const record = (id, _link, runId) => { lesson.thread = id; lesson.runId = runId; };
  const answer = await agent.respond('followup', lesson, record, bind, undefined,
    { onProgress: text => progress.push(text) });
  assert.deepEqual(answer, { reply: 'Check the smallest enclosing scope.' });
  assert.deepEqual(progress, []);
  assert.equal(lesson.thread, 'task-2');
  assert.equal(lesson.runId, 'task-2-followup-1');
  assert.deepEqual(await agent.respond('followup', lesson, record, bind, undefined, { retry: true }), answer);
  const followupCalls = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  const sends = followupCalls.filter(call => call.args[1] === 'send');
  assert.deepEqual(sends.map(call => call.args), [['thread', 'send', 'task-2', '-', '--json']]);
  assert.ok(sends[0].prompt.startsWith(lesson.followupRequest));
  assert.match(sends[0].prompt, /\$teacher/);
  assert.doesNotMatch(sends[0].prompt, /Private note attached after the task/);
  const context = JSON.parse(sends[0].prompt.split('\nInput: ')[1]);
  assert.equal(context.sources.at(-1).name, newSource.name);
  assert.equal(await readFile(context.sources.at(-1).path, 'utf8'), newSource.text);
  assert.equal(followupCalls.filter(call => call.args[1] === 'start').length, 2);

  await assert.rejects(agent.respond('followup', lesson, record, bind), /finished without a reply/);
  assert.equal(lesson.runId, undefined);
  assert.deepEqual(await agent.respond('followup', lesson, record, bind, undefined, { retry: true }), answer);
  assert.equal(lesson.runId, 'task-2-followup-3');
  assert.deepEqual(await agent.respond('followup', lesson, record, bind, undefined, { retry: true }), answer);
  assert.equal(lesson.runId, 'task-2-followup-3');
  const afterNativeTurn = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(afterNativeTurn.filter(call => call.args[1] === 'send').length, 3);

  await assert.rejects(agent.respond('followup', lesson, record, bind), /before Mentora could confirm/);
  assert.equal(lesson.runId, 'task-2-followup-4');
  await assert.rejects(agent.respond('followup', lesson, record, bind, undefined, { retry: true }),
    /before Mentora could confirm/);
  const afterUnconfirmed = (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(afterUnconfirmed.filter(call => call.args[1] === 'send').length, 4);

  await assert.rejects(agent.respond('followup', lesson, record, bind), /stopped before finishing/);
  assert.equal(lesson.runId, undefined);
  assert.deepEqual(await agent.respond('followup', lesson, record, bind, undefined, { retry: true }), answer);
  assert.equal(lesson.runId, 'task-2-followup-6');

  await writeFile(join(dir, lesson.thread, 'followup'), JSON.stringify({ ordinal: 5, shows: 1 }));
  lesson.runId = 'task-2-followup-5';
  await writeFile(join(dir, 'reject-send'), '');
  await assert.rejects(agent.respond('followup', lesson, record, bind, undefined, { retry: true }),
    /T3 Code returned no complete reply/);
  assert.equal(lesson.runId, undefined);
  assert.deepEqual(await agent.respond('followup', lesson, record, bind, undefined, { retry: true }), answer);
  assert.equal(lesson.runId, 'task-2-followup-8');
});

test('accept artifact questions and reject site files pointing outside the worktree', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lesson-artifact-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'question.txt'), 'Which curriculum should I use?');
  assert.deepEqual(await readSite(dir, []), { question: 'Which curriculum should I use?' });
  await mkdir(join(dir, 'site'));
  const page = '<!doctype html><html><head><title>Prior</title></head><body></body></html>';
  await writeFile(join(dir, 'site/index.html'), page);
  assert.deepEqual(await readSite(dir, [], page), { question: 'Which curriculum should I use?' });
  await rm(join(dir, 'question.txt'));
  await assert.rejects(readSite(dir, [], page), /prior site unchanged/);
  await rm(join(dir, 'site/index.html'));
  await writeFile(join(dir, 'private-source.txt'), 'Private file');
  await symlink('../private-source.txt', join(dir, 'site/index.html'));
  await assert.rejects(readSite(dir, []), /inside the task worktree/);
});

test('practice reveals and video transcripts come from the checked lesson document', () => {
  const draft = starterLesson();
  draft.sections.push({ type: 'practice', heading: 'A new case', prompt: 'Predict what changes.',
    hints: ['Follow the carbon.'], answer: 'The carbon still enters through the leaf.' });
  draft.media[0].beats = [{ step: 0, text: 'Carbon enters the leaf.' }, { step: 2, text: 'The plant grows new tissue.' }];
  const lesson = validateLesson(draft);
  assert.equal(lesson.media[0].transcript, 'Carbon enters the leaf. The plant grows new tissue.');
  const page = lessonHtml(lesson, 5, {}, '/media');
  assert.match(page, /<details><summary>Hint 1<\/summary>/);
  assert.match(page, /<details><summary>Show worked answer<\/summary>/);
  draft.media[0].beats[1].step = 3;
  assert.throws(() => validateLesson(draft), /first trace/);
});
