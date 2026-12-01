import type { ExpenseCategory } from "@/lib/validation/schemas";

/**
 * One fixed grey per category (colour follows the entity, never its rank). Plain greys on purpose: no rainbow.
 * Greys cannot pass the categorical colour validator on their own, so identity is never colour-only: the
 * donut is paired with a table (swatch + name + amount + %), slices have a 2px surface gap, and the ranked
 * bar chart beside it uses one ink colour with the name on the axis.
 * Lives outside the "use client" chart module so server components can import it.
 */
export const CATEGORY_SHADES: Record<ExpenseCategory, string> = {
  food: "#1C1C1A", transport: "#4D4D49", stay: "#77776F", shopping: "#9D9A92", activities: "#BFBBB2", others: "#D8D4CB",
};
