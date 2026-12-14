import { forwardRef } from "react";

import { TextInput, type TextInputProps } from "@/components/admin/kit";
import { cn } from "@/lib/utils";

/**
 * A number/code field with a unit: «$» before it, «%» or «د.ع» after it.
 *
 * Works around a kit gap: TextInput places `start`/`end` by the page's
 * direction (RTL) but pads the input by its own (`dir="ltr"`), so a unit on
 * an LTR field sits on top of the digits. Running the whole field LTR keeps
 * the unit and the padding on the same side.
 */
export const LtrInput = forwardRef<
  HTMLInputElement,
  TextInputProps & { wrapperClassName?: string }
>(function LtrInput({ wrapperClassName, ...rest }, ref) {
  return (
    <div dir="ltr" className={cn("min-w-0", wrapperClassName)}>
      <TextInput ref={ref} dir="ltr" {...rest} />
    </div>
  );
});
