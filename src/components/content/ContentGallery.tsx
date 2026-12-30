"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { filledImages, type ContentImage } from "@/lib/content";
import { ContentFigure } from "./ContentFigure";
import { tr } from "@/i18n";

/**
 * The pictures of one step, and nothing at all when there are none.
 *
 * The empty state is the requirement. Every step of every guide carries a slot
 * so the shop owner knows where a screenshot belongs, and until one is
 * uploaded a customer must see no placeholder, no broken image and no gap
 * where a figure would be — the element is simply absent, and the step reads
 * as if it never had a picture.
 */
export function ContentGallery({
  images,
  legacy,
  legacyAlt,
  priority = false,
}: {
  images: ContentImage[] | undefined;
  legacy?: string;
  legacyAlt?: string;
  priority?: boolean;
}) {
  const [zoomed, setZoomed] = useState<ContentImage | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const modal = useRef<HTMLDivElement | null>(null);
  const filled = filledImages(images, legacy, legacyAlt);

  // The admin preview opens inside an editor sheet. In WebKit, a quick
  // Escape can reach that sheet before the nested layer has registered.
  useEffect(() => {
    if (!zoomed) return;
    function closeImage(event: KeyboardEvent) {
      if (event.key !== "Escape" || !modal.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      setZoomed(null);
    }
    window.addEventListener("keydown", closeImage, true);
    return () => window.removeEventListener("keydown", closeImage, true);
  }, [zoomed]);

  if (filled.length === 0) return null;

  return (
    <>
      <div className={`mt-3 grid gap-3 ${filled.length > 1 ? "sm:grid-cols-2" : "grid-cols-1"}`}>
        {filled.map((image, index) => (
          <ContentFigure
            key={image.id + image.url}
            image={image}
            onOpen={(selected, button) => {
              trigger.current = button;
              setZoomed(selected);
            }}
            priority={priority && index === 0}
          />
        ))}
      </div>

      {zoomed && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open) setZoomed(null);
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/85" />
            <Dialog.Content
              ref={modal}
              className="fixed top-1/2 left-1/2 z-[101] max-h-[95dvh] w-[min(95vw,1100px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-card p-3 shadow-xl"
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                trigger.current?.focus();
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                <Dialog.Title className="line-clamp-2 min-w-0 text-sm font-bold [overflow-wrap:anywhere]">
                  {zoomed.caption || zoomed.alt || tr("صورة موسّعة")}
                </Dialog.Title>
                <Dialog.Close
                  aria-label={tr("إغلاق")}
                  className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted"
                >
                  <X className="size-5" aria-hidden />
                </Dialog.Close>
              </div>
              <img
                src={zoomed.url}
                alt={zoomed.alt || ""}
                className="mx-auto max-h-[calc(95dvh-5rem)] max-w-full rounded-xl object-contain"
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
