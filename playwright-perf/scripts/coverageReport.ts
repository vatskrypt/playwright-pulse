import { enumerateCoverageMatrix } from '../src/coverageMatrix.ts';
import { buildCoverageReport, renderCoverageText } from '../src/coverageReport.ts';

const report = buildCoverageReport(enumerateCoverageMatrix());
if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
else console.log(renderCoverageText(report));
