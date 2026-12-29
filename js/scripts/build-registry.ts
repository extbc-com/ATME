// Copies the types of docs/atme1-registry.json into the library: npm run registry
import { readFileSync, writeFileSync } from 'node:fs';

const { types } = JSON.parse(readFileSync(new URL('../../docs/atme1-registry.json', import.meta.url), 'utf8'));
writeFileSync(new URL('../src/registry.data.ts', import.meta.url),
  `// Generated from docs/atme1-registry.json by scripts/build-registry.ts. Do not edit.\n`
  + `import type { MetadataType } from './registry.ts';\n\nexport const metadataTypes: readonly MetadataType[] = ${JSON.stringify(types, null, 1)};\n`);
