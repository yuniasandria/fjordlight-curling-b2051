// main.ts — build the makefun.dossier.json output for this repo (Node 22, stdlib only).
// Usage: runs with node main.ts (env MAKEFUN_OUTPUT_DIR defaults to /output).

import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

// Repo root, resolved relative to this file.
const here = dirname(fileURLToPath(import.meta.url));

// Where to copy the game/screenshots tree and where dossier.json goes.
const out = process.env.MAKEFUN_OUTPUT_DIR || '/output';

// Bundle limits for the dossier.json caps object (mirrors the makefun layout).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  // 1. Copy the source tree (game/, screenshots/) into outDir first.
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

  // 2. Build the dossier.json string by reading game/ and screenshots/ inside outDir.
  const dossierJson = buildDossier(out, caps);

  // 3. Write the produced dossier.json into outDir.
  writeFileSync(join(out, 'dossier.json'), dossierJson);
} catch (err) {
  if (err instanceof DossierError) {
    // Dossier build/write failures: report message and exit non-zero.
    console.error(err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
