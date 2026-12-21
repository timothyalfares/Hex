import { describe, expect, it } from "vitest";
import {
  CurrencyMismatchError,
  InvalidMoneyAmountError,
  addMoney,
  calculateTaxMinor,
  formatMoney,
  money,
  multiplyMoney,
  subtractMoney,
  sumLineItems,
} from "../money";

describe("money utilities", () => {
  it("adds and subtracts matching currencies", () => {
    const a = money(1500, "AUD");
    const b = money(450, "AUD");
    expect(addMoney(a, b)).toEqual({ amountMinor: 1950, currency: "AUD" });
    expect(subtractMoney(a, b)).toEqual({ amountMinor: 1050, currency: "AUD" });
  });

  it("rejects mismatched currencies", () => {
    expect(() => addMoney(money(100, "USD"), money(100, "AUD"))).toThrow(CurrencyMismatchError);
    expect(() => subtractMoney(money(100, "EUR"), money(100, "GBP"))).toThrow(
      CurrencyMismatchError,
    );
  });

  it("rejects non-integer minor unit amounts", () => {
    expect(() => money(10.5, "USD")).toThrow(InvalidMoneyAmountError);
    expect(() => money(Number.NaN, "USD")).toThrow(InvalidMoneyAmountError);
  });

  it("multiplies and rounds to nearest minor unit", () => {
    expect(multiplyMoney(money(1000, "USD"), 1.5)).toEqual({ amountMinor: 1500, currency: "USD" });
    expect(multiplyMoney(money(333, "USD"), 0.5)).toEqual({ amountMinor: 167, currency: "USD" });
  });

  it("calculates tax using integer basis points", () => {
    expect(calculateTaxMinor(10_000, 1_000)).toBe(1_000); // 10% GST on $100.00
    expect(calculateTaxMinor(999, 825)).toBe(82); // 8.25% on $9.99
    expect(() => calculateTaxMinor(1_000, 12_000)).toThrow(RangeError);
  });

  it("sums line items accurately", () => {
    const total = sumLineItems(
      [
        { quantity: 2, unitPriceMinor: 12_500 },
        { quantity: 1.5, unitPriceMinor: 10_000 },
      ],
      "USD",
    );
    expect(total).toEqual({ amountMinor: 40_000, currency: "USD" });
  });

  it("formats money cleanly", () => {
    expect(formatMoney(money(123456, "USD"), "en-US")).toBe("$1,234.56");
  });
});
