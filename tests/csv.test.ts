import { describe, expect, it } from "vitest";
import { CSV_BOM, buildExpensesCsv, csvCell, csvLine, exportFileName, rupees2, shareHeaders, type CsvExpense, type CsvPerson } from "@/lib/export/csv";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const people: CsvPerson[] = [
  { userId: A, name: "Asha Rao", username: "asha" },
  { userId: B, name: "Bala, Kumar", username: "bala" },
  { userId: C, name: "Chitra", username: "chitra" },
];
const exp = (o: Partial<CsvExpense> = {}): CsvExpense => ({
  description: "Dinner", expense_date: "2026-11-28", category: "food", amount_paise: 120050, paid_by: A,
  split_method: "equal", is_personal: false,
  splits: [{ user_id: A, amount_paise: 60025 }, { user_id: B, amount_paise: 60025 }], ...o,
});

describe("rupees2", () => {
  it("always two decimals, from integer paise", () => {
    expect(rupees2(0)).toBe("0.00");
    expect(rupees2(1)).toBe("0.01");
    expect(rupees2(100)).toBe("1.00");
    expect(rupees2(120050)).toBe("1200.50");
    expect(rupees2(100_000_000_000)).toBe("1000000000.00");
    expect(rupees2(Number.MAX_SAFE_INTEGER)).toBe("90071992547409.91");
  });
});

describe("csvCell", () => {
  it("passes plain text through", () => {
    expect(csvCell("Dinner at the beach")).toBe("Dinner at the beach");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(12)).toBe("12");
  });
  it("quotes commas, quotes and newlines and doubles inner quotes", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("a\r\nb")).toBe('"a\r\nb"');
  });
  it("neutralises formula starters with a leading apostrophe", () => {
    for (const c of ["=", "+", "-", "@", "\t", "\r"]) {
      const out = csvCell(`${c}SUM(A1)`);
      expect(out.replace(/^"/, "").startsWith("'")).toBe(true);
    }
    expect(csvCell("=HYPERLINK(\"http://evil\",\"x\")")).toBe('"\'=HYPERLINK(""http://evil"",""x"")"');
    expect(csvCell("+91 98765")).toBe("'+91 98765");
    expect(csvCell("-5 off")).toBe("'-5 off");
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
  it("only the first character matters, and safe text is left alone", () => {
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell(" =x")).toBe(" =x"); // leading space is not a formula start in Excel/Sheets
    expect(csvCell("5-3")).toBe("5-3");
  });
  it("csvLine joins with commas", () => {
    expect(csvLine(["a", "b,c", "=d"])).toBe("a,\"b,c\",'=d");
  });
});

describe("shareHeaders", () => {
  it("disambiguates duplicate names by username", () => {
    const dup: CsvPerson[] = [
      { userId: A, name: "Sam", username: "sam1" }, { userId: B, name: "Sam", username: "sam2" }, { userId: C, name: "Zed", username: "z" },
    ];
    expect(shareHeaders(dup)).toEqual(["Share: Sam (@sam1)", "Share: Sam (@sam2)", "Share: Zed"]);
  });
});

describe("buildExpensesCsv", () => {
  it("starts with a UTF-8 BOM, uses CRLF, and ends with a newline", () => {
    const out = buildExpensesCsv([exp()], people);
    expect(out.startsWith(CSV_BOM)).toBe(true);
    expect(out.endsWith("\r\n")).toBe(true);
    expect(out.slice(1).split("\r\n")).toHaveLength(3); // header, one row, trailing empty
  });
  it("has the documented columns and values", () => {
    const rows = buildExpensesCsv([exp()], people).slice(1).trimEnd().split("\r\n");
    expect(rows[0]).toBe('Description,Date,Category,Total amount (INR),Paid by,Participants,Share: Asha Rao,"Share: Bala, Kumar",Split method,Personal');
    expect(rows[1]).toBe('Dinner,2026-11-28,Food,1200.50,Asha Rao,"Asha Rao; Bala, Kumar",600.25,600.25,Equally,No');
  });
  it("leaves share cells blank for people not in an expense, and omits people in no expense", () => {
    const only = exp({ description: "Solo", splits: [{ user_id: A, amount_paise: 120050 }] });
    const rows = buildExpensesCsv([exp(), only], people).slice(1).trimEnd().split("\r\n");
    expect(rows[0]).not.toContain("Chitra");
    expect(rows[2]).toBe("Solo,2026-11-28,Food,1200.50,Asha Rao,Asha Rao,1200.50,,Equally,No");
  });
  it("marks personal expenses", () => {
    const personal = exp({ description: "Souvenir", is_personal: true, split_method: "personal", paid_by: C, amount_paise: 99, splits: [{ user_id: C, amount_paise: 99 }] });
    const rows = buildExpensesCsv([personal], people).slice(1).trimEnd().split("\r\n");
    expect(rows[1]).toBe("Souvenir,2026-11-28,Food,0.99,Chitra,Chitra,0.99,Personal,Yes");
  });
  it("is injection-safe in description and in names/headers", () => {
    const evil: CsvPerson[] = [{ userId: A, name: "=cmd|' /C calc'!A0", username: "x" }];
    const out = buildExpensesCsv([exp({ description: "=1+1", splits: [{ user_id: A, amount_paise: 120050 }] })], evil);
    const rows = out.slice(1).trimEnd().split("\r\n");
    expect(rows[1].startsWith("'=1+1,")).toBe(true);
    expect(rows[0]).toContain("Share: =cmd"); // header starts with "Share:", never a formula
    expect(rows[1]).toContain("'=cmd|'");
    for (const row of rows) for (const cell of row.split(",")) expect(/^[=+\-@\t\r]/.test(cell)).toBe(false);
  });
  it("handles unknown people, unknown categories and an empty list", () => {
    const rows = buildExpensesCsv([exp({ paid_by: "99999999-9999-4999-8999-999999999999", category: "zzz" })], people).slice(1).trimEnd().split("\r\n");
    expect(rows[1]).toContain(",Others,");
    expect(rows[1]).toContain(",Unknown,");
    expect(buildExpensesCsv([], people).slice(1).trimEnd().split("\r\n")).toHaveLength(1);
  });
  it("keeps non-ASCII text and the rupee amounts intact", () => {
    const out = buildExpensesCsv([exp({ description: "चाय ₹10 ☕" })], people);
    expect(out).toContain("चाय ₹10 ☕");
  });
});

describe("exportFileName", () => {
  it("is ascii and safe", () => {
    expect(exportFileName("Goa Trip 2026!", "2026-12-01")).toBe("paisa-follows-Goa-Trip-2026-2026-12-01.csv");
    expect(exportFileName('../../etc/passwd"\r\n', "2026-12-01")).toBe("paisa-follows-etc-passwd-2026-12-01.csv");
    expect(exportFileName("गोवा", "2026-12-01")).toBe("paisa-follows-group-2026-12-01.csv");
  });
});
