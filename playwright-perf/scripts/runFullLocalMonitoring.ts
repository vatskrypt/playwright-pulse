import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (args: string[], label: string) => {
  const result = spawnSync(npm, args, { cwd: root, stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
  if (result.status !== 0) throw new Error(`${label} failed with exit ${result.status ?? 1}${result.error ? `: ${result.error.message}` : ''}`);
};

console.log('[Full Monitoring] Step 1/3: collection');
run(['run', 'all'], 'Collection');
const idFile = path.join(root, 'results', 'current-batch-id.txt');
if (!fs.existsSync(idFile)) throw new Error('Collection completed without results/current-batch-id.txt');
const batchId = fs.readFileSync(idFile, 'utf8').trim();
if (!/^batch-[A-Za-z0-9_.:-]+$/.test(batchId)) throw new Error(`Invalid generated batch ID: ${batchId}`);
process.env.PULSE_BATCH_ID = batchId;
console.log(`[Full Monitoring] Step 2/3: analysis (${batchId})`);
run(['run', 'analyze'], 'Analysis');
console.log(`[Full Monitoring] Step 3/3: dashboard preparation (${batchId})`);
run(['run', 'local:pipeline', '--', '--batch', batchId], 'Dashboard preparation and synchronization');
console.log(`[Full Monitoring Run] Completed validated local dashboard update for ${batchId}`);
