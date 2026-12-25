import type { DealsConfig } from "./deals";
import { homeGames } from "./homeShelf";
import {
  keepAlive,
  knownBuild,
  readCurrentRevision,
  readSeedRecord,
  SEED_RECORD_SHAPE,
  seedRecordIsCurrent,
  writeSeedRecord,
  type SeedRecord,
} from "./page-seed-store.server";
import { withinDeadline } from "./seed-deadline.server";

type Cards = ReturnType<typeof homeGames>;
const page = { kind: "home", page: "games" } as const;
let recent: SeedRecord<Cards> | null = null;

// Only called with the redacted, unpaginated shopper projection. Never read
// the full catalogue in the home loader or put these cards in the store query.
export function rememberHomeShelf(
  products: Record<string, unknown>[],
  rev: number,
  deals: DealsConfig,
  dealsKey: string,
) {
  const build = knownBuild();
  if (!build || !(rev > 0) || seedRecordIsCurrent(recent, { ...page, rev, build })) return;
  const record = {
    ...page,
    shape: SEED_RECORD_SHAPE,
    rev,
    build,
    deals,
    dealsKey,
    builtAt: Date.now(),
    seed: homeGames(products).slice(0, 8),
  };
  if (!record.seed.length || !seedRecordIsCurrent(record, { ...page, rev, build })) return;
  recent = record;
  keepAlive(writeSeedRecord(record));
}

async function readShelf(): Promise<Cards | null> {
  const build = knownBuild();
  if (!build) return null;
  const local = recent;
  const [rev, record] = await Promise.all([
    readCurrentRevision(),
    local ?? readSeedRecord<Cards>(page.kind, page.page),
  ]);
  const expected = { ...page, rev, build };
  if (!rev) return null;
  const candidate =
    local && !seedRecordIsCurrent(local, expected)
      ? await readSeedRecord<Cards>(page.kind, page.page)
      : record;
  if (!seedRecordIsCurrent(candidate, expected) || !Array.isArray(candidate.seed)) return null;
  recent = candidate;
  return candidate.seed;
}

export function homeShelfSeed() {
  return withinDeadline(readShelf(), 120);
}
