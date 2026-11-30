/**
 * @file scripts/showLighthouseWaterfall.ts
 *
 * CLI utility to inspect and print an ASCII waterfall timeline from
 * existing Lighthouse JSON artifacts or freshly generated reports.
 *
 * Usage:
 *   npx tsx scripts/showLighthouseWaterfall.ts
 *   npx tsx scripts/showLighthouseWaterfall.ts [pageId]
 *   npx tsx scripts/showLighthouseWaterfall.ts path/to/lighthouse.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { printLighthouseWaterfall } from '../src/utils/lighthouseWaterfall.ts';

const root = path.resolve(import.meta.dirname, '..');
const resultsLighthouseDir = path.join(root, 'results', 'lighthouse');

function findLatestArtifact(targetDir: string): string | null {
  if (!fs.existsSync(targetDir)) return null;

  const entries = fs.readdirSync(targetDir, { withFileTypes: true });
  const jsonFiles: string[] = [];

  function walk(current: string) {
    for (const item of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, item.name);
      if (item.isDirectory()) {
        walk(fullPath);
      } else if (item.isFile() && item.name.endsWith('.json')) {
        jsonFiles.push(fullPath);
      }
    }
  }

  walk(targetDir);

  if (!jsonFiles.length) return null;

  // Sort newest first
  jsonFiles.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return jsonFiles[0];
}

function main() {
  const arg = process.argv[2]?.trim();

  let artifactPath: string | null = null;

  if (arg && fs.existsSync(arg) && fs.statSync(arg).isFile()) {
    artifactPath = path.resolve(arg);
  } else if (arg && fs.existsSync(path.join(resultsLighthouseDir, arg))) {
    artifactPath = findLatestArtifact(path.join(resultsLighthouseDir, arg));
  } else {
    artifactPath = findLatestArtifact(resultsLighthouseDir);
  }

  if (!artifactPath) {
    console.log(`[Waterfall] No Lighthouse audit artifacts found under ${path.relative(root, resultsLighthouseDir)}.`);
    console.log('Run `npm run lighthouse` first to generate audits.');
    return;
  }

  console.log(`[Waterfall] Inspecting Lighthouse artifact: ${path.relative(root, artifactPath)}`);
  try {
    const raw = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
    printLighthouseWaterfall(raw);
  } catch (err) {
    console.error(`[Waterfall] Failed to parse or render artifact:`, err);
  }
}

main();
