import { d1First, d1Run } from "./d1.server";
import { getStore, storeDocRevision } from "./db.server";
import { decodeHomeRow, HOME_ROW, homeRow, publicCards } from "./home-row.server";
import { keepAlive, readCurrentRevision } from "./page-seed-store.server";
import { withinDeadline } from "./seed-deadline.server";

async function readShelf() {
  // One snapshot, one indexed lookup. No cache, session or catalogue dependency.
  const snapshot = await d1First<{ rev: number; value: string | null }>(
    "SELECT MAX(rev) AS rev, (SELECT value FROM store_kv WHERE key = ?) AS value FROM store_rev",
    HOME_ROW,
  );
  if (!snapshot?.rev) return null;
  const row = decodeHomeRow(snapshot.value, snapshot.rev);
  if (row) return publicCards(row);

  // One-time upgrade for existing databases and recovery after granular deletes.
  const doc = await getStore();
  const rev = storeDocRevision(doc);
  if (rev !== snapshot.rev || (await readCurrentRevision()) !== rev) return null;
  const rebuilt = homeRow(doc, rev);
  const value = JSON.stringify(rebuilt);
  if (new TextEncoder().encode(value).length <= 400_000) {
    keepAlive(
      d1Run(
        "INSERT INTO store_kv (key, value, updated_at) SELECT ?, ?, ? WHERE (SELECT MAX(rev) FROM store_rev) = ? " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        HOME_ROW,
        value,
        new Date().toISOString(),
        rev,
      ),
    );
  }
  return publicCards(rebuilt);
}

export function homeShelfSeed() {
  const read = readShelf();
  keepAlive(read);
  // Never spend the old 1.8 s budget reconstructing an absent projection on a visit.
  // The repair continues under waitUntil and the browser already preloads the catalogue.
  return withinDeadline(read, 450);
}
