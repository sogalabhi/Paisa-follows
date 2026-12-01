import { formatPaise } from "@/lib/money";
import { cn } from "@/lib/cn";

type Tone = "owe" | "owed" | "neutral";

/** Tone for a net balance: negative = you owe (red), positive = you're owed (green). */
export function toneOf(netPaise: number): Tone {
  return netPaise < 0 ? "owe" : netPaise > 0 ? "owed" : "neutral";
}

/** Every money amount in the app renders through this component (Geist Mono, tabular numbers). */
export function Money({
  paise, tone = "neutral", hideZeroPaise, plusSign, className,
}: { paise: number; tone?: Tone; hideZeroPaise?: boolean; plusSign?: boolean; className?: string }) {
  return (
    <span
      className={cn("money", tone === "owe" && "text-owe", tone === "owed" && "text-owed", className)}
    >
      {formatPaise(paise, { hideZeroPaise, plusSign })}
    </span>
  );
}
