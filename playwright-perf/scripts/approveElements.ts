/**
 * @file scripts/approveElements.ts
 * CLI runner for approving discovered elements and promoting them to config/pages.json.
 *
 * Usage:
 *   # Print status of discovered vs monitored elements
 *   npx tsx scripts/approveElements.ts --page vest-monitor --status
 *
 *   # Approve a specific selector
 *   npx tsx scripts/approveElements.ts --page vest-monitor --selector "button#user-badge" --name "User profile button"
 *
 *   # Bulk approve all unique role/data-testid candidates
 *   npx tsx scripts/approveElements.ts --page vest-monitor --all-unique
 */

import { approveDiscoveredElements, getDiscoveryStatus, type ElementToApprove } from '../src/discover/approval.ts';

function parseArgs(args: string[]) {
  const result: {
    pageId?: string;
    selector?: string;
    name?: string;
    status: boolean;
    allUnique: boolean;
    expectText: boolean;
    optional: boolean;
  } = {
    status: false,
    allUnique: false,
    expectText: false,
    optional: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--page' && i + 1 < args.length) {
      result.pageId = args[++i];
    } else if (a.startsWith('--page=')) {
      result.pageId = a.split('=')[1];
    } else if (a === '--selector' && i + 1 < args.length) {
      result.selector = args[++i];
    } else if (a.startsWith('--selector=')) {
      result.selector = a.split('=')[1];
    } else if (a === '--name' && i + 1 < args.length) {
      result.name = args[++i];
    } else if (a.startsWith('--name=')) {
      result.name = a.split('=')[1];
    } else if (a === '--status') {
      result.status = true;
    } else if (a === '--all-unique') {
      result.allUnique = true;
    } else if (a === '--expect-text') {
      result.expectText = true;
    } else if (a === '--optional') {
      result.optional = true;
    } else if (!a.startsWith('-') && !result.pageId) {
      result.pageId = a;
    }
  }

  return result;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (!options.pageId) {
    console.error('Error: --page <id> is required (e.g. --page vest-monitor)');
    process.exit(1);
  }

  if (options.status) {
    const status = getDiscoveryStatus(options.pageId);
    console.log(`\n=== Discovery Status for [${status.pageId}] ${status.pageName} ===`);
    console.log(`Has Discovery Report: ${status.hasDiscoveryReport ? 'Yes' : 'No (run npm run discover first)'}`);
    console.log(`Currently Monitored in config/pages.json: ${status.monitoredElementCount}`);
    console.log(`Total Discovered Elements: ${status.discoveredElementCount}`);
    console.log(`Approved in Discovery: ${status.approvedCount}`);
    console.log(`Unapproved Candidates: ${status.unapprovedCount}\n`);

    if (status.elements.length > 0) {
      console.log('Sample Unapproved Elements:');
      const unapproved = status.elements.filter((e) => !e.isAlreadyMonitored).slice(0, 10);
      for (const el of unapproved) {
        console.log(`  • [${el.tagName}] "${el.text || 'unnamed'}" → ${el.bestSelector} (${el.dynamicClassification})`);
      }
    }
    return;
  }

  if (options.allUnique) {
    const status = getDiscoveryStatus(options.pageId);
    if (!status.hasDiscoveryReport) {
      console.error(`No discovery report found for ${options.pageId}. Run "npm run discover -- --page ${options.pageId} --allow-prod" first.`);
      process.exit(1);
    }

    const uniqueCandidates: ElementToApprove[] = [];
    for (const el of status.elements) {
      if (el.isAlreadyMonitored) continue;
      const uniqueCand = el.candidateSelectors.find(
        (c) => c.isUnique && (c.strategy === 'data-testid' || c.strategy === 'role-name' || c.strategy === 'stable-id')
      );
      if (uniqueCand) {
        uniqueCandidates.push({
          name: el.text ? `${el.text} (${el.tagName})` : `Discovered ${uniqueCand.selector}`,
          selector: uniqueCand.selector,
          check: 'visible',
          optional: false,
          expectText: !!el.text,
        });
      }
    }

    if (uniqueCandidates.length === 0) {
      console.log(`No new unique candidate selectors found to approve for ${options.pageId}.`);
      return;
    }

    console.log(`Found ${uniqueCandidates.length} unique candidates. Approving and adding to config/pages.json...`);
    const res = approveDiscoveredElements(options.pageId, uniqueCandidates);
    console.log(`[Success] Added ${res.addedCount} elements to config/pages.json.`);
    if (res.backupPath) console.log(`[Backup] Original configuration saved to ${res.backupPath}`);
    return;
  }

  if (options.selector) {
    const toApprove: ElementToApprove = {
      name: options.name || `Discovered ${options.selector}`,
      selector: options.selector,
      check: 'visible',
      optional: options.optional,
      expectText: options.expectText,
    };

    const res = approveDiscoveredElements(options.pageId, [toApprove]);
    if (res.addedCount > 0) {
      console.log(`[Success] Approved and added "${toApprove.name}" (${toApprove.selector}) to config/pages.json.`);
    } else {
      console.log(`[Notice] ${res.skippedElements.map((s) => s.reason).join(', ')}`);
    }
    return;
  }

  console.log('Usage:');
  console.log('  npx tsx scripts/approveElements.ts --page <id> --status');
  console.log('  npx tsx scripts/approveElements.ts --page <id> --selector "<selector>" [--name "<name>"]');
  console.log('  npx tsx scripts/approveElements.ts --page <id> --all-unique');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
