import { expect, it } from "vitest";
import { findProductByIdOrSlug as lookup } from "./productRouting";

it("keeps ID priority, first slug, percent signs and snapshot boundaries", () => {
  const rows = [
    { id: "a", slug: "b" },
    { id: "b", slug: "sale%" },
    { id: "c", slug: "sale%" },
  ];
  expect(lookup(rows, "B")).toBe(rows[1]);
  expect(lookup(rows, "sale%")).toBe(rows[1]);
  expect(lookup(rows, "SALE%25")).toBe(rows[1]);
  expect(lookup([{ id: "updated", slug: "sale%" }], "sale%").id).toBe("updated");
});

it("does not rescan a loaded snapshot on repeat navigation", () => {
  let reads = 0;
  const rows = Array.from({ length: 4000 }, (_, i) => ({
    get id() {
      reads++;
      return String(i);
    },
    slug: "title-" + i,
  }));
  expect(lookup(rows, "title-3999")).toBe(rows[3999]);
  const first = reads;
  for (let i = 0; i < 4000; i++) expect(lookup(rows, "title-" + i)).toBe(rows[i]);
  expect(reads).toBe(first);
});
