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
  let preservedDefault = null;
  for (const mode of ['public', 'auth']) {
    const oldVariant = old.variants?.[mode];
    const newVariant = current.variants?.[mode];
    if (!oldVariant) continue;
    const newHasMeasured = Object.values(newVariant?.browsers || {}).some((browser) =>
      Object.values(browser?.vitals || {}).some((metric) => metric?.status === 'measured' && metric?.median != null)
    );
    if (!newHasMeasured) {
      current.variants = { ...(current.variants || {}), [mode]: oldVariant };
      // Keep legacy consumers in sync with the preserved variant. Newer views
      // read variants directly, while older cards still read top-level fields.
      if (!preservedDefault) preservedDefault = oldVariant;
    } else if (oldVariant?.lighthouse && !newVariant?.lighthouse) {
      // Preserve lighthouse audit scores if the new run didn't execute lighthouse
      current.variants[mode].lighthouse = oldVariant.lighthouse;
    }
  }
  if (!current.lighthouse && (old.lighthouse || preservedDefault?.lighthouse)) {
    current.lighthouse = old.lighthouse || preservedDefault?.lighthouse;
  }
  if (preservedDefault) {
    const currentHasMeasured = Object.values(current.browsers || {}).some((browser) =>
      Object.values(browser?.vitals || {}).some((metric) => metric?.status === 'measured' && metric?.median != null)
    );
    if (!currentHasMeasured && preservedDefault.browsers) current.browsers = preservedDefault.browsers;
    if (preservedDefault.elements && (!current.elements || current.elements.status === 'not_measured')) current.elements = preservedDefault.elements;
  }
  fs.writeFileSync(currentPath, JSON.stringify(current, null, 2));
}
