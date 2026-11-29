// The app's own screen code as one string, for the tests that read it as text.
//
// It used to be one file, App.tsx. It is now App.tsx plus everything under
// src/app/, joined here in the order the single file had, so a test that cuts
// the text between two markers still gets the code that sat between them.
// A file under src/app/ that is not in the list yet is added at the end.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const ORDER = [
  'src/app/theme.ts',
  'src/app/types.ts',
  'src/app/constants.ts',
  'src/app/helpers/async.ts',
  'src/app/helpers/forms.ts',
  'src/app/helpers/dates.ts',
  'src/app/helpers/icons.ts',
  'src/app/helpers/partners.ts',
  'src/app/components/AppIcon.tsx',
  'src/app/components/Pill.tsx',
  'src/app/components/DropdownField.tsx',
  'src/app/components/MultiSelectDropdown.tsx',
  'src/app/components/SectionTitle.tsx',
  'src/app/components/Initials.tsx',
  'src/app/components/PartnerCard.tsx',
  'src/app/components/EmptyState.tsx',
  'App.tsx',
  'src/app/components/FormField.tsx',
  'src/app/styles.ts',
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(path.join(repoRoot, dir)).sort()) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(repoRoot, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.tsx?$/.test(name)) out.push(rel);
  }
  return out;
}

// The files, in reading order.
export function appSourceFiles() {
  for (const file of ORDER) {
    if (!existsSync(path.join(repoRoot, file))) throw new Error(`scripts/lib/app-source.mjs lists ${file}, which is not there; update the list`);
  }
  const extra = walk('src/app').filter((file) => !ORDER.includes(file));
  return [...ORDER, ...extra];
}

// Each file with its text, in reading order.
export function appSourceParts() {
  return appSourceFiles().map((file) => ({ file, text: readFileSync(path.join(repoRoot, file), 'utf8') }));
}

// App.tsx and src/app/ as one string.
export function readAppSource() {
  return appSourceParts().map((part) => part.text).join('\n');
}
