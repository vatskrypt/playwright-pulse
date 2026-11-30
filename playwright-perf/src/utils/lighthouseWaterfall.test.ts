import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLighthouseWaterfall, LighthouseNetworkItem } from './lighthouseWaterfall.ts';

test('formatLighthouseWaterfall renders ASCII waterfall bars correctly', () => {
  const mockItems: LighthouseNetworkItem[] = [
    {
      url: 'https://vestmind.in/portfolio-studio',
      startTime: 100,
      endTime: 300,
      transferSize: 15360,
      statusCode: 200,
    },
    {
      url: 'https://vestmind.in/assets/main.js',
      startTime: 300,
      endTime: 700,
      transferSize: 122880,
      statusCode: 200,
    },
    {
      url: 'https://vestmind.in/assets/styles.css',
      startTime: 310,
      endTime: 500,
      transferSize: 20480,
      statusCode: 200,
    },
  ];

  const output = formatLighthouseWaterfall(mockItems, { barWidth: 30, maxItems: 10, labelWidth: 20 });

  assert.ok(output.includes('Lighthouse Network Waterfall (3 requests'));
  assert.ok(output.includes('portfolio-studio'));
  assert.ok(output.includes('main.js'));
  assert.ok(output.includes('styles.css'));
  assert.ok(output.includes('■'));
});

test('formatLighthouseWaterfall gracefully handles empty lists', () => {
  const output = formatLighthouseWaterfall([]);
  assert.equal(output, 'No network request records found in Lighthouse audit.');
});
