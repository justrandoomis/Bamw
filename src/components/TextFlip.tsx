import { useEffect, useState } from "react";
import { m, AnimatePresence } from "motion/react";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/**
 * Cycles a short list of words in place, used for the market's animated
 * headline. Replaces the external container-text-flip dependency.
 */
export default function TextFlip({
  words,
  interval = 2000,
  className = "",
}: {
  words: string[];
  interval?: number;
  className?: string;
}) {
  const [index, setIndex] = useState(0);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || words.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % words.length), interval);
    return () => clearInterval(id);
  }, [words.length, interval, reduced]);

  return (
    <span className={`relative inline-flex h-[1.4em] items-center overflow-hidden ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={words[index]}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={{ duration: 0.45, ease: "easeOut" }}
          className="block"
        >
          {words[index]}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
