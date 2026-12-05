/**
 * @vitest-environment jsdom
 *
 * Motion's layout engine (`layoutId`, `layout`, drag) is not part of startup;
 * the page starts with the smaller animation engine and upgrades when the
 * first thing that uses layout animations asks for it.
 *
 * Google's phone test of the home page (2026-12-05) found 21 KiB of the 26 KiB
 * engine chunk unused at load — the layout half, which no first screen uses.
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { domAnimation, domMax } from "motion/react";

afterEach(() => {
  cleanup();
  vi.resetModules();
});

describe("motion's engine", () => {
  it("starts small: the startup chunk carries no layout or drag", async () => {
    const { default: startup } = await import("../motion-features");
    expect(startup).toBe(domAnimation);
    expect(startup).not.toHaveProperty("layout");
    expect(startup).not.toHaveProperty("drag");
  });

  it("hands over the whole engine once something asks for it", async () => {
    const { loadLayoutMotion, useLayoutMotionFeatures, useLayoutMotion } = await import("./motionLayout");
    let seen: unknown = "unset";
    function Root() {
      seen = useLayoutMotionFeatures();
      return null;
    }
    render(<Root />);
    expect(seen).toBeNull();

    function Cart({ open }: { open: boolean }) {
      useLayoutMotion(open);
      return null;
    }
    const cart = render(<Cart open={false} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(seen).toBeNull();

    cart.rerender(<Cart open />);
    await waitFor(() => expect(seen).toBe(domMax));
    expect(await loadLayoutMotion()).toBe(domMax);
  });

  it("is asked for by every file that uses a layout animation", () => {
    // An m.* element's `layout`, `layoutId` or `drag` does nothing until the
    // whole engine is here, so each file that sets one must ask for it.
    const uses = /^\s*(layout|drag)\s*$|\slayoutId=|\slayout=\{true\}|\slayout="(position|size|preserve-aspect)"|\sdrag=/m;
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(full);
      }
    };
    walk(join(process.cwd(), "src"));
    const users = files.filter((file) => uses.test(readFileSync(file, "utf8")));
    const named = users.map((file) => relative(process.cwd(), file).split(sep).join("/"));
    expect(named.sort()).toEqual([
      "src/components/BottomNav.tsx",
      "src/hub/context/NotificationContext.tsx",
      "src/routes/cart.tsx",
    ]);
    for (const file of users) {
      expect(readFileSync(file, "utf8"), file).toMatch(/useLayoutMotion\(|loadLayoutMotion\(/);
    }
  });

  it("is upgraded at the root, where every m.* element gets it", () => {
    const root = readFileSync(join(process.cwd(), "src/routes/__root.tsx"), "utf8");
    expect(root).toMatch(/useLayoutMotionFeatures\(\)/);
    expect(root).toMatch(/<LazyMotion features=\{whole \?\? loadMotionFeatures\} strict>/);
  });
});
