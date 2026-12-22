#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const workspace = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'src/components/AppLayout.tsx',
  'src/pages/AuthPage.tsx',
  'src/pages/BatchImport.tsx',
  'src/pages/CloudStorage.tsx',
  'src/pages/Contracts.tsx',
  'src/pages/History.tsx',
  'src/pages/NewDocument.tsx',
  'src/pages/PersonDetails.tsx',
  'src/pages/Review.tsx',
  'src/pages/Settings.tsx',
  'src/pages/WorkspaceGate.tsx',
];

const catalogs = {
  en: (await import('../src/i18n/catalogs/en.ts')).default,
  cs: (await import('../src/i18n/catalogs/cs.ts')).default,
  ru: (await import('../src/i18n/catalogs/ru.ts')).default,
};
const interfaceDictionary = (await import('../src/i18n/language.tsx')).interfaceDictionary;

function literalKeys(source) {
  const keys = new Set();
  const patterns = [
    /\bt\(\s*"((?:\\.|[^"\\])*)"\s*\)/g,
    /\bt\(\s*'((?:\\.|[^'\\])*)'\s*\)/g,
    /\bbatchCopy\(\s*"((?:\\.|[^"\\])*)"\s*(?:,|\))/g,
    /\bbatchCopy\(\s*'((?:\\.|[^'\\])*)'\s*(?:,|\))/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      keys.add(match[1].replace(/\\"/g, '"').replace(/\\'/g, "'"));
    }
  }
  return keys;
}

const missing = new Map();
for (const relative of files) {
  const source = await readFile(path.join(workspace, relative), 'utf8');
  for (const key of literalKeys(source)) {
    const absent = Object.entries(catalogs)
      .filter(([language, catalog]) => language !== 'en'
        && !Object.hasOwn(catalog, key)
        && !Object.hasOwn(interfaceDictionary[language], key))
      .map(([language]) => language);
    if (absent.length) {
      const current = missing.get(key) ?? new Set();
      for (const language of absent) current.add(language);
      missing.set(key, current);
    }
  }
}

if (missing.size) {
  for (const [key, languages] of [...missing].sort(([left], [right]) => left.localeCompare(right))) {
    console.error(`[i18n] missing ${[...languages].join(', ')}: ${key}`);
  }
  process.exitCode = 1;
} else {
  console.log('PASS: all literal UI translation keys exist in EN/CS/RU catalogs');
}
