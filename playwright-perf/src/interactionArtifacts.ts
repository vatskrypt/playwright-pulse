import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { ElementCheckRunResult } from './results';

/** Publish only runner-owned artifacts; never leak local absolute paths to hosted dashboards. */
export function publishInteractionArtifacts(results: ElementCheckRunResult['interactionResults'], root = process.cwd()) {
  if (!results) return undefined;
  const allowedRoot = fs.realpathSync(path.resolve(root));
  return results.map(result => {
    const output = { ...result, screenshot: undefined as string | undefined, trace: undefined as string | undefined };
    for (const field of ['screenshot', 'trace'] as const) {
      const source = result[field];
      if (!source || !fs.existsSync(source)) continue;
      const resolved = fs.realpathSync(source);
      const testsRoot = path.join(allowedRoot, 'test-results') + path.sep;
      if (!resolved.toLowerCase().startsWith(testsRoot.toLowerCase())) continue;
      const extension = field === 'screenshot' ? '.png' : '.zip';
      if (path.extname(resolved) !== extension) continue;
      if (field === 'trace') {
        // Traces may contain authenticated request data; serve them only through the local API.
        output.trace = `local-artifact:${path.relative(allowedRoot, resolved).split(path.sep).join('/')}`;
        continue;
      }
      const name = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex') + extension;
      const destination = path.join(root, 'reports/dashboard/interaction-artifacts', name);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(resolved, destination);
      output[field] = `interaction-artifacts/${name}`;
    }
    return output;
  });
}
