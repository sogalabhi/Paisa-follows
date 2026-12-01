import { MAX_AMOUNT_PAISE, paiseToInput } from "./paise";

/** encodeURIComponent leaves !'()* alone; encode them too so every param is fully escaped. */
function enc(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Truncate to `max` Unicode code points (never splits a surrogate pair). */
export function truncateCodePoints(s: string, max: number): string {
  const cps = Array.from(s);
  return cps.length <= max ? s : cps.slice(0, max).join("");
}

export interface UpiLinkInput {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note: string;
}

/** upi://pay?pa=..&pn=..&am=<rupees 2dp>&cu=INR&tn=.. with every value percent-encoded. */
export function buildUpiLink({ upiId, payeeName, amountPaise, note }: UpiLinkInput): string {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > MAX_AMOUNT_PAISE) {
    throw new RangeError("amount must be a positive integer number of paise");
  }
  const rupees = paiseToInput(amountPaise);
  const am = rupees.includes(".") ? rupees : `${rupees}.00`;
  const tn = truncateCodePoints(note.trim(), 50);
  return (
    `upi://pay?pa=${enc(upiId.trim())}&pn=${enc(payeeName.trim())}` +
    `&am=${am}&cu=INR&tn=${enc(tn)}`
  );
}
