import { useCallback, useRef, useState, type ReactNode } from "react";

import { ConfirmDialog, type ConfirmOptions } from "./ConfirmDialog";

/**
 * `const { confirm, dialog } = useConfirm();` — render `{dialog}` once, then
 * `if (await confirm({ title: "حذف الكوبون؟", confirmLabel: "حذف" })) …`.
 */
export function useConfirm(): {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  dialog: ReactNode;
} {
  const [state, setState] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const confirm = useCallback((options: ConfirmOptions) => {
    resolver.current?.(false);
    setState(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
  };

  const dialog = (
    <ConfirmDialog
      {...(state ?? { title: "" })}
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) {
          settle(false);
          setState(null);
        }
      }}
      onConfirm={() => {
        settle(true);
      }}
    />
  );
  return { confirm, dialog };
}
