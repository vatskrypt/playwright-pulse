import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || 'reports/dashboard';
const previous = process.argv[3] || 'reports/dashboard-previous';
const pagesDir = path.join(root, 'pages');
const oldPagesDir = path.join(previous, 'pages');
if (!fs.existsSync(oldPagesDir)) process.exit(0);
for (const file of fs.readdirSync(pagesDir).filter((name) => name.endsWith('.json'))) {
  const currentPath = path.join(pagesDir, file);
  const oldPath = path.join(oldPagesDir, file);
  if (!fs.existsSync(oldPath)) continue;
  const current = JSON.parse(fs.readFileSync(currentPath, 'utf8'));
  const old = JSON.parse(fs.readFileSync(oldPath, 'utf8'));
  for (const mode of ['public', 'auth']) {
    const oldVariant = old.variants?.[mode];
    const newVariant = current.variants?.[mode];
    if (!oldVariant) continue;
    const newHasMeasured = Object.values(newVariant?.browsers || {}).some((browser) =>
      Object.values(browser?.vitals || {}).some((metric) => metric?.status === 'measured' && metric?.median != null)
    );
    if (!newHasMeasured) {
      current.variants = { ...(current.variants || {}), [mode]: oldVariant };
    }
  }
  fs.writeFileSync(currentPath, JSON.stringify(current, null, 2));
}
