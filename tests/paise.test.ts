import { describe, expect, it } from "vitest";
import {
  MAX_AMOUNT_PAISE, bpToPercentString, formatPaise, groupIndian, paiseToInput,
  parsePercentToBp, parseRupees,
} from "@/lib/money";
import { rng } from "./helpers";

const ok = (s: string) => {
  const r = parseRupees(s);
  if (!r.ok) throw new Error(`expected ok for ${JSON.stringify(s)}: ${r.code}`);
  return r.paise;
};

describe("parseRupees valid", () => {
  it.each([
    ["1200", 120000], ["1200.5", 120050], ["1200.50", 120050], ["1,200.50", 120050],
    ["12,00,000", 120000000], ["1,200,000", 120000000], ["₹99.99", 9999], ["₹ 99.99", 9999],
    ["0.01", 1], ["0", 0], ["0.00", 0], ["  42  ", 4200], ["007", 700], ["1,00,000.25", 10000025],
    ["1000", 100000], ["1,000", 100000], ["999,999,999.99", 99999999999],
  ])("%s -> %d paise", (s, p) => expect(ok(s)).toBe(p));

  it("accepts the maximum and rejects one paisa above", () => {
    expect(ok("1000000000")).toBe(MAX_AMOUNT_PAISE);
    expect(parseRupees("1000000000.01")).toMatchObject({ ok: false, code: "TOO_LARGE" });
  });
});

describe("parseRupees invalid", () => {
  it.each([
    ["", "EMPTY"], ["   ", "EMPTY"], ["₹", "EMPTY"],
    ["-1", "NEGATIVE"], ["-0.5", "NEGATIVE"], ["+5", "INVALID"],
    ["NaN", "INVALID"], ["Infinity", "INVALID"], ["-Infinity", "NEGATIVE"],
    ["1e3", "INVALID"], ["1E3", "INVALID"], ["0x10", "INVALID"],
    ["1.234", "TOO_MANY_DECIMALS"], ["0.001", "TOO_MANY_DECIMALS"],
    [".5", "INVALID"], ["5.", "INVALID"], ["1,2,3", "INVALID"], ["1,23", "INVALID"],
    [",100", "INVALID"], ["100,", "INVALID"], ["1 2", "INVALID"], ["12abc", "INVALID"],
    ["1,2345", "INVALID"], ["1..2", "INVALID"], ["1.2.3", "INVALID"], ["٣", "INVALID"],
    ["99999999999999999999", "TOO_LARGE"], ["1000000001", "TOO_LARGE"],
  ])("%j rejected (%s)", (s, code) => {
    expect(parseRupees(s)).toMatchObject({ ok: false, code });
  });

  it("rejects non-strings", () => {
    for (const v of [null, undefined, 5, NaN, {}, []]) expect(parseRupees(v).ok).toBe(false);
  });
});

describe("formatPaise", () => {
  it.each([
    [0, "₹0.00"], [1, "₹0.01"], [99, "₹0.99"], [100, "₹1.00"], [120050, "₹1,200.50"],
    [99999, "₹999.99"], [100000, "₹1,000.00"], [12345600, "₹1,23,456.00"],
    [123456789, "₹12,34,567.89"], [-45000, "-₹450.00"], [-1, "-₹0.01"],
    [MAX_AMOUNT_PAISE, "₹1,00,00,00,000.00"],
  ])("%d -> %s", (p, s) => expect(formatPaise(p)).toBe(s));

  it("headline and plus options", () => {
    expect(formatPaise(45000, { hideZeroPaise: true })).toBe("₹450");
    expect(formatPaise(45050, { hideZeroPaise: true })).toBe("₹450.50");
    expect(formatPaise(45000, { plusSign: true })).toBe("+₹450.00");
    expect(formatPaise(0, { plusSign: true })).toBe("₹0.00");
  });
  it("treats -0 as zero", () => expect(formatPaise(-0)).toBe("₹0.00"));
  it("throws on non-integers / unsafe", () => {
    expect(() => formatPaise(1.5)).toThrow();
    expect(() => formatPaise(NaN)).toThrow();
    expect(() => formatPaise(Infinity)).toThrow();
    expect(() => formatPaise(2 ** 60)).toThrow();
  });
  it("groupIndian", () => {
    expect(groupIndian("1")).toBe("1");
    expect(groupIndian("1234")).toBe("1,234");
    expect(groupIndian("12345")).toBe("12,345");
    expect(groupIndian("1234567")).toBe("12,34,567");
    expect(groupIndian("123456789")).toBe("12,34,56,789");
  });
});

describe("round trips", () => {
  it("format -> parse and input string -> parse over random integers", () => {
    const r = rng(1);
    for (let i = 0; i < 5000; i++) {
      const p = r.int(0, MAX_AMOUNT_PAISE);
      expect(ok(formatPaise(p))).toBe(p);
      expect(ok(paiseToInput(p))).toBe(p);
    }
  });
  it("paiseToInput", () => {
    expect(paiseToInput(120000)).toBe("1200");
    expect(paiseToInput(120005)).toBe("1200.05");
    expect(() => paiseToInput(-1)).toThrow();
  });
});

describe("percent basis points", () => {
  it.each([["33.33", 3333], ["50", 5000], ["100", 10000], ["0", 0], ["12.5", 1250], ["25%", 2500], ["0.01", 1]])(
    "%s -> %d bp", (s, bp) => expect(parsePercentToBp(s)).toEqual({ ok: true, bp }),
  );
  it.each(["", "-5", "100.01", "101", "1.234", "abc", "1e2", ".5", "5."])("rejects %j", (s) => {
    expect(parsePercentToBp(s).ok).toBe(false);
  });
  it("bpToPercentString", () => {
    expect(bpToPercentString(3333)).toBe("33.33");
    expect(bpToPercentString(5000)).toBe("50");
    expect(bpToPercentString(1250)).toBe("12.5");
    expect(bpToPercentString(1)).toBe("0.01");
  });
});
