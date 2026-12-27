/**
 * @vitest-environment jsdom
 */
/**
 * What the click actually does, exercised rather than read.
 *
 * The earlier version of this test asserted against the source text of
 * `AccountToolsModal.tsx` — that the file contained `stopPropagation`, that it
 * did not contain `toast.`. That is a test of the spelling, not the behaviour,
 * and it passed the whole time the detail card was missing `stopPropagation`
 * altogether, because the chip a thousand lines above it had one.
 */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupplierNameCopy, copySilently } from "./SupplierNameCopy";

const ZELDA_ZH = "塞尔达传说 王国之泪";

/** A card that selects itself when clicked — which is what the real one does. */
function Card({
  supplierName,
  onSelect,
  onMissing,
}: {
  supplierName: string;
  onSelect: () => void;
  onMissing?: () => void;
}) {
  return (
    <button type="button" onClick={onSelect}>
      <SupplierNameCopy supplierName={supplierName} onMissing={onMissing}>
        The Legend of Zelda: Tears of the Kingdom
      </SupplierNameCopy>
    </button>
  );
}

let written: string[] = [];
const originalCopy = Object.getOwnPropertyDescriptor(document, "execCommand");
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  written = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: vi.fn(async (text: string) => {
        written.push(text);
      }),
    },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (originalCopy) Object.defineProperty(document, "execCommand", originalCopy);
  else Reflect.deleteProperty(document, "execCommand");
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

describe("clicking the game name", () => {
  it("puts the Chinese supplier name on the clipboard", async () => {
    render(<Card supplierName={ZELDA_ZH} onSelect={() => {}} />);

    fireEvent.click(screen.getByText("The Legend of Zelda: Tears of the Kingdom"));
    expect(written).toEqual([ZELDA_ZH]);
    expect(await screen.findByText("✓ تم النسخ")).toBeTruthy();
  });

  it("copies the name for this edition, not the one beside it", async () => {
    /*
      The Switch 1 and Switch 2 releases of one game are two products on this
      shelf, ordered under two names. The component is handed the name for the
      line it is rendered on and cannot reach any other.
    */
    const switch2 = "塞尔达传说 王国之泪 Nintendo Switch 2 版";
    render(
      <>
        <Card supplierName={ZELDA_ZH} onSelect={() => {}} />
        <Card supplierName={switch2} onSelect={() => {}} />
      </>,
    );

    const [, second] = screen.getAllByText("The Legend of Zelda: Tears of the Kingdom");
    fireEvent.click(second!);
    expect(written).toEqual([switch2]);
    expect(await screen.findByText("✓ تم النسخ")).toBeTruthy();
    expect(screen.getAllByRole("status")[0]?.textContent).toBe("");
  });

  it("does not select or open the card", async () => {
    const onSelect = vi.fn();
    render(<Card supplierName={ZELDA_ZH} onSelect={onSelect} />);

    fireEvent.click(screen.getByText("The Legend of Zelda: Tears of the Kingdom"));
    await screen.findByText("✓ تم النسخ");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("still lets the rest of the card select it", () => {
    /* Stopping the click must not make the card itself unusable. */
    const onSelect = vi.fn();
    render(<Card supplierName={ZELDA_ZH} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button"));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe("what the admin sees", () => {
  it("renders no button, no icon and no copy label of its own", () => {
    const { container } = render(
      <SupplierNameCopy supplierName={ZELDA_ZH}>Splatoon 3</SupplierNameCopy>,
    );

    expect(container.querySelectorAll("button")).toHaveLength(0);
    expect(container.querySelectorAll("svg")).toHaveLength(0);
    expect(container.textContent).toBe("Splatoon 3");
    expect(container.textContent).not.toMatch(/نسخ|copy/i);
  });

  it("never renders the Chinese name", () => {
    const { container } = render(
      <SupplierNameCopy supplierName={ZELDA_ZH}>Splatoon 3</SupplierNameCopy>,
    );
    expect(container.innerHTML).not.toContain(ZELDA_ZH);
  });

  it("keeps the caller's layout and prevents touch selection on the name", () => {
    render(
      <SupplierNameCopy supplierName={ZELDA_ZH} className="block truncate">
        Splatoon 3
      </SupplierNameCopy>,
    );

    const name = screen.getByText("Splatoon 3");
    expect(name.getAttribute("title")).toBeNull();
    expect(name.classList.contains("truncate")).toBe(true);
    expect(name.classList.contains("touch-manipulation")).toBe(true);
    expect(name.classList.contains("select-none")).toBe(true);
    expect(name.getAttribute("style")).toBeNull();
    expect(name.getAttribute("role")).toBeNull();
  });

  it("reports a missing name without replacing the clipboard with English", () => {
    const onMissing = vi.fn();
    render(
      <SupplierNameCopy supplierName="  " onMissing={onMissing}>
        Rotwood
      </SupplierNameCopy>,
    );

    fireEvent.click(screen.getByText("Rotwood"));
    expect(onMissing).toHaveBeenCalledTimes(1);
    expect(written).toEqual([]);
    expect(screen.getByRole("status").textContent).toContain("الاسم الصيني غير متوفر");
  });

  it("starts on tap, ignores repeated taps while pending and confirms only a successful write", async () => {
    let finish!: () => void;
    vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const { container } = render(
      <SupplierNameCopy supplierName={` ${ZELDA_ZH} `}>Zelda</SupplierNameCopy>,
    );
    fireEvent.click(screen.getByText("Zelda"));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(ZELDA_ZH);
    expect(screen.getByRole("status").textContent).toContain("جارٍ النسخ");
    fireEvent.click(screen.getByText("Zelda"));
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole("status").textContent).toContain("✓ تم النسخ");
    expect(container.innerHTML).not.toContain(ZELDA_ZH);
  });

  it("shows failure and clears the temporary field when neither clipboard method works", async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error("NotAllowedError"));
    document.execCommand = () => {
      throw new Error("Blocked");
    };
    render(<SupplierNameCopy supplierName={ZELDA_ZH}>Zelda</SupplierNameCopy>);
    fireEvent.click(screen.getByText("Zelda"));
    await screen.findByText("تعذّر النسخ");
    expect(screen.queryByText("✓ تم النسخ")).toBeNull();
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("restarts feedback after a new copy and cancels its timer when removed", async () => {
    vi.useFakeTimers();
    const { unmount } = render(<SupplierNameCopy supplierName={ZELDA_ZH}>Zelda</SupplierNameCopy>);
    const copy = async () => {
      await act(async () => {
        fireEvent.click(screen.getByText("Zelda"));
      });
    };
    await copy();
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    await copy();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole("status").textContent).toContain("✓ تم النسخ");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole("status").textContent).toBe("");
    await copy();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not confirm a late result on another game", async () => {
    let finish!: () => void;
    vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    const { rerender } = render(<SupplierNameCopy supplierName={ZELDA_ZH}>Zelda</SupplierNameCopy>);
    fireEvent.click(screen.getByText("Zelda"));
    rerender(<SupplierNameCopy supplierName="星之卡比">Kirby</SupplierNameCopy>);
    await act(async () => finish());
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

describe("copySilently", () => {
  it("never retries an older denied write over a newer successful copy", async () => {
    let deny!: (reason: Error) => void;
    vi.mocked(navigator.clipboard.writeText).mockImplementationOnce(
      () => new Promise<void>((_, reject) => (deny = reject)),
    );
    document.execCommand = vi.fn(() => true);
    const old = copySilently(ZELDA_ZH);
    await expect(copySilently("星之卡比")).resolves.toBe(true);
    deny(new Error("NotAllowedError"));
    await expect(old).resolves.toBe(false);
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(written).toEqual(["星之卡比"]);
  });

  it("uses the clipboard API when the browser allows it", async () => {
    await expect(copySilently(ZELDA_ZH)).resolves.toBe(true);
    expect(written).toEqual([ZELDA_ZH]);
  });

  it("falls back to a selectable textarea when the API is absent", async () => {
    /* Mobile Safari and Chrome on iOS refuse `navigator.clipboard` inside a
       modal, which is exactly where this runs. */
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    const exec = vi.fn(() => true);
    (document as unknown as { execCommand: () => boolean }).execCommand = exec;

    await expect(copySilently(ZELDA_ZH)).resolves.toBe(true);
    expect(exec).toHaveBeenCalled();
  });

  it("falls back when the clipboard API is present but refuses", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error("NotAllowedError");
        }),
      },
    });
    const exec = vi.fn(() => true);
    (document as unknown as { execCommand: () => boolean }).execCommand = exec;

    await expect(copySilently(ZELDA_ZH)).resolves.toBe(true);
    expect(exec).toHaveBeenCalled();
  });

  it("puts the textarea off-screen rather than hiding it", async () => {
    /*
      An element with `display: none` cannot be selected, which is why the
      obvious version of this trick silently does nothing on Safari. The
      element is checked while it is on the page, since it is removed after.
    */
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    let seen: CSSStyleDeclaration | null = null;
    (document as unknown as { execCommand: () => boolean }).execCommand = () => {
      seen = document.querySelector("textarea")?.style ?? null;
      return true;
    };

    await copySilently(ZELDA_ZH);
    expect(seen).not.toBeNull();
    expect(seen!.display).not.toBe("none");
    expect(seen!.position).toBe("fixed");
    /* And it does not stay behind on the page. */
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("copies nothing when there is nothing to copy", async () => {
    await expect(copySilently("")).resolves.toBe(false);
    expect(written).toEqual([]);
  });
});
