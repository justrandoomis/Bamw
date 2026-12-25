import { d1First, d1Run } from "./d1.server";
import { getStore, storeDocRevision } from "./db.server";
import { HOME_ROW, homeRow, publicCards } from "./home-row.server";
import { keepAlive, readCurrentRevision } from "./page-seed-store.server";
import { withinDeadline } from "./seed-deadline.server";

function decode(value: string | null, rev: number): ReturnType<typeof homeRow> | null {
  if (!value) return null;
  try {
    const row = JSON.parse(value);
    if (
      row?.rev === rev &&
      Array.isArray(row.products) &&
      row.products.length <= 8 &&
      row.products.every((p: unknown) => p && typeof p === "object") &&
      Array.isArray(row.deals?.campaigns)
    )
      return row;
  } catch {
    // Rebuild a damaged projection from the primary records.
  }
  return null;
}

async function readShelf() {
  // One snapshot, one indexed lookup. No cache, session or catalogue dependency.
  const snapshot = await d1First<{ rev: number; value: string | null }>(
    "SELECT MAX(rev) AS rev, (SELECT value FROM store_kv WHERE key = ?) AS value FROM store_rev",
    HOME_ROW,
  );
  if (!snapshot?.rev) return null;
  const row = decode(snapshot.value, snapshot.rev);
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
  return withinDeadline(read, 1800);
}
