// Copies docs/atme1-fragments-en.json into the library: npm run fragments
import { readFileSync, writeFileSync } from 'node:fs';

const { entries } = JSON.parse(readFileSync(new URL('../../docs/atme1-fragments-en.json', import.meta.url), 'utf8'));
writeFileSync(new URL('../src/fragments.data.ts', import.meta.url),
  `// Generated from docs/atme1-fragments-en.json by scripts/build-fragments.ts. Do not edit.\n`
  + `/** Entries 256–4095 of the fragment table; one character is one byte. */\nexport const fragments: readonly string[] = ${JSON.stringify(entries.join('\n'))}.split('\\n');\n`);
