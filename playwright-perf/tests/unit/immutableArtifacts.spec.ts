import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { immutableReportPath, writeImmutableReportArtifact } from '../../src/immutableArtifacts.ts';

const identity = { pageId: 'vest-fire', mode: 'public' as const, browser: 'chromium', profileFingerprint: 'fp-a', batchId: 'batch-a' };

test('immutable report writes are idempotent and preserve bytes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'immutable-report-'));
  try {
    const content = JSON.stringify({ schemaVersion: 2, ...identity });
    const relative = writeImmutableReportArtifact(root, identity, content);
    const file = path.join(root, relative);
    const before = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    assert.equal(writeImmutableReportArtifact(root, identity, content), relative);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before);
    assert.notEqual(immutableReportPath(identity, content), immutableReportPath(identity, `${content} `));
    assert.equal(fs.readFileSync(file, 'utf8'), content);
    fs.writeFileSync(file, 'tampered');
    assert.throws(() => writeImmutableReportArtifact(root, identity, content), /Conflicting immutable artifact/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('unsafe identity segments are rejected before writing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'immutable-report-unsafe-'));
  try {
    assert.throws(() => writeImmutableReportArtifact(root, { ...identity, pageId: '../other' }, '{}'), /Invalid immutable artifact page/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
