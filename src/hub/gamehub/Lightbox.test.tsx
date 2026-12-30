// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lightbox } from "./Lightbox";

let isRtl = true;
vi.mock("@/hub/i18n", () => ({ useI18n: () => ({ isRtl, t: (key: string) => key }) }));

// jsdom lacks the native top layer. Keep the dialog's open state observable.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}

const images = ["one", "two", "three"].map((id) => ({ id, url: `/${id}.jpg`, alt: id }));
const active = () => screen.getByRole("img").getAttribute("src");
const button = (name: string) => screen.getByRole("button", { name });

afterEach(cleanup);

describe("game screenshot viewer", () => {
  it.each([true, false])(
    "keeps physical arrows and logical next/previous in sync (RTL %s)",
    (rtl) => {
      isRtl = rtl;
      const onClose = vi.fn();
      const { rerender } = render(<Lightbox images={images} startId="two" onClose={onClose} />);
      const dialog = screen.getByRole("dialog");
      expect(active()).toBe("/two.jpg");
      expect(dialog.querySelectorAll('img[loading="lazy"][src*="w=160"]')).toHaveLength(3);
      fireEvent.keyDown(dialog, { key: rtl ? "ArrowLeft" : "ArrowRight" });
      expect(active()).toBe("/three.jpg");
      fireEvent.click(button("media.next"));
      expect(active()).toBe("/one.jpg");
      fireEvent.click(button("media.previous"));
      expect(active()).toBe("/three.jpg");

      // The full product may be re-derived after the similar games load.
      rerender(<Lightbox images={[...images]} startId="two" onClose={onClose} />);
      expect(active()).toBe("/three.jpg");
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onClose).toHaveBeenCalledOnce();
      rerender(<Lightbox images={images} startId={null} onClose={onClose} />);
      expect(document.body.style.overflow).toBe("");
    },
  );

  it("advances on a rightward swipe in Arabic, but pans instead when zoomed", () => {
    isRtl = true;
    render(<Lightbox images={images} startId="one" onClose={vi.fn()} />);
    const viewport = screen.getByRole("img").parentElement!;
    viewport.setPointerCapture = vi.fn();
    function pointer(type: string, clientX: number, pointerType = "touch") {
      const event = new MouseEvent(type, { clientX, bubbles: true });
      fireEvent(viewport, Object.assign(event, { isPrimary: true, pointerType }));
    }
    pointer("pointerdown", 50);
    pointer("pointerup", 140);
    expect(active()).toBe("/two.jpg");
    const photo = screen.getByRole("img");
    Object.defineProperty(photo, "clientWidth", { value: 320 });
    fireEvent.click(button("media.zoomIn"));
    expect(photo.style.width).toBe("640px");
    pointer("pointerdown", 200, "mouse");
    pointer("pointermove", 120, "mouse");
    pointer("pointerup", 120, "mouse");
    expect(viewport.scrollLeft).toBe(80);
    expect(active()).toBe("/two.jpg");
    fireEvent.click(button("media.next"));
    expect(screen.getByRole("img").style.width).toBe("");
  });
});
