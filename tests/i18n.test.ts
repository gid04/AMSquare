// Every string the app passes to t('...') has a French translation, so switching to
// French never leaves English text behind.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { fr } from '../utils/fr';
import { translate, langOf } from '../utils/i18n';

const ROOT = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });
}

test('every translated string has French', () => {
  const missing = new Set<string>();
  for (const p of [...files(join(ROOT, 'components')), join(ROOT, 'App.tsx')]) {
    const src = readFileSync(p, 'utf8');
    for (const m of src.matchAll(/\bt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
      const key = (m[1] ?? m[2]).replace(/\\'/g, "'").replace(/\\u2019/g, '\u2019');
      if (/^[a-z]+\.[a-z]+$/.test(key)) continue;
      if (!(key in fr) && translate('fr', key) === key && /[a-z]{3}/.test(key)) missing.add(key);
    }
  }
  // Strings that read the same in both languages are fine.
  const same = new Set(['Admin', 'Actions', 'Client', 'Code', 'Date', 'Description', 'Holding', 'Manager', 'Marketing', 'Notes', 'Stripe', 'PayPal', 'Infrastructure', 'Total', 'Type', 'Transactions', 'Documentation', 'Administration', 'Vantar', 'SUMMER20', 'agent', 'QuickBooks Online', 'Chrome', 'Doe', 'John']);
  expect([...missing].filter((k) => !same.has(k))).toEqual([]);
});

test('translate fills in values and falls back to English', () => {
  expect(translate('fr', '{n} min ago', { n: 5 })).toBe('il y a 5 min');
  expect(translate('fr', 'Not a known string')).toBe('Not a known string');
  expect(translate('en', 'agent.welcome', { name: ', Ada', agent: 'Ralph' })).toContain("I'm Ralph");
  expect(langOf('French')).toBe('fr');
  expect(langOf('Français')).toBe('fr');
  expect(langOf('English')).toBe('en');
  expect(langOf(undefined)).toBe('en');
});
