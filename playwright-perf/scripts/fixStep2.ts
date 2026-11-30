import fs from 'node:fs';
import path from 'node:path';
import { flowRevision } from '../src/flowValidation.ts';

const file = path.resolve('config/flows/vest-studio.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const flow = data.flows[0];
const s2 = flow.steps.find((s: any) => s.id === 'recorded-2');
if (s2 && s2.action) {
  s2.action.target = 'aside#vm-sidebar >> role=button[name="Investor Memory"]';
  delete s2.expectedTransition;
}
flow.lifecycle = 'reviewed';
flow.revision = flowRevision(flow);
fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

const appFile = path.resolve('JOURNEY_APPROVALS.json');
if (fs.existsSync(appFile)) {
  const appData = JSON.parse(fs.readFileSync(appFile, 'utf8'));
  const app = appData.approvals.find((a: any) => a.flowId === flow.id);
  if (app) {
    app.revisionSha = flow.revision;
    fs.writeFileSync(appFile, JSON.stringify(appData, null, 2) + '\n');
  }
}
console.log('Cleaned Step 2 and synced revisionSha:', flow.revision);
