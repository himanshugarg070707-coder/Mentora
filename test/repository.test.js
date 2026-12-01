import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRepository } from '../lib/repository.js';

test('GitHub sync verifies an ambiguous creation by reading the repository', async t => {
  const address = await mkdtemp(join(tmpdir(), 'lesson-repo-test-'));
  t.after(() => rm(address, { recursive: true, force: true }));
  const name = 'lesson-fixture';
  const fullName = 'Nebula-Inc/' + name;
  const requests = [];
  let created = false;
  const github = createRepository({
    org: 'Nebula-Inc',
    async command(binary, args) {
      if (binary === 'git') return { stdout: '' };
      requests.push(args);
      if (args.includes('POST')) {
        created = true;
        throw new Error('Connection lost after creation');
      }
      if (!created) throw new Error('Repository not found');
      return { stdout: JSON.stringify({ private: true, full_name: fullName }) };
    },
  });

  const receipt = await github.sync({ id: 'fixture', sources: [] }, { dedicated: true, address });
  assert.deepEqual(receipt, { url: 'https://github.com/' + fullName, status: 'synced' });
  assert.deepEqual(requests, [
    ['api', 'repos/' + fullName],
    ['api', '--method', 'POST', 'orgs/Nebula-Inc/repos', '-f', 'name=' + name, '-F', 'private=true'],
    ['api', 'repos/' + fullName],
  ]);
});
