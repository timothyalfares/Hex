import { z } from "zod";

export const CurrencyCodeSchema = z.enum(["USD", "AUD", "EUR", "GBP", "CAD", "SGD"]);
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const MoneySchema = z.object({
  amountMinor: z.number().int().safe(),
  currency: CurrencyCodeSchema,
});
export type Money = z.infer<typeof MoneySchema>;

export class InvalidMoneyAmountError extends Error {
  constructor(value: number, context = "amountMinor") {
    super(`Invalid monetary value for ${context}: ${value}. Must be a safe integer.`);
    this.name = "InvalidMoneyAmountError";
  }
}

export class CurrencyMismatchError extends Error {
  constructor(expected: CurrencyCode, received: CurrencyCode) {
    super(`Currency mismatch: expected ${expected}, received ${received}.`);
    this.name = "CurrencyMismatchError";
  }
}

export function assertMinorUnits(value: number, context = "amountMinor"): number {
  if (!Number.isSafeInteger(value)) {
    throw new InvalidMoneyAmountError(value, context);
  }
  return value;
}

export function money(amountMinor: number, currency: CurrencyCode): Money {
  assertMinorUnits(amountMinor);
  return { amountMinor, currency };
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new CurrencyMismatchError(a.currency, b.currency);
  }
}

export function addMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor + b.amountMinor, a.currency);
}

export function subtractMoney(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amountMinor - b.amountMinor, a.currency);
}

export function multiplyMoney(amount: Money, multiplier: number): Money {
  assertMinorUnits(amount.amountMinor);
  if (!Number.isFinite(multiplier)) {
    throw new InvalidMoneyAmountError(multiplier, "multiplier");
  }
  return money(Math.round(amount.amountMinor * multiplier), amount.currency);
}

/**
 * Computes tax in integer minor units from an integer basis-point rate.
 * Example: taxRateBps = 1000 represents 10.00% (1000 / 10000).
 */
export function calculateTaxMinor(subtotalMinor: number, taxRateBps: number): number {
  assertMinorUnits(subtotalMinor, "subtotalMinor");
  assertMinorUnits(taxRateBps, "taxRateBps");
  if (taxRateBps < 0 || taxRateBps > 10_000) {
    throw new RangeError(`taxRateBps must be between 0 and 10000, received ${taxRateBps}.`);
  }
  return Math.round((subtotalMinor * taxRateBps) / 10_000);
}

export interface LineItemAmount {
  quantity: number;
  unitPriceMinor: number;
}

export function sumLineItems(items: readonly LineItemAmount[], currency: CurrencyCode): Money {
  let totalMinor = 0;
  for (const item of items) {
    assertMinorUnits(item.unitPriceMinor, "unitPriceMinor");
    if (!Number.isFinite(item.quantity) || item.quantity < 0) {
      throw new InvalidMoneyAmountError(item.quantity, "quantity");
    }
    const lineTotal = Math.round(item.unitPriceMinor * item.quantity);
    assertMinorUnits(lineTotal, "lineTotal");
    totalMinor += lineTotal;
  }
  return money(totalMinor, currency);
}

export function formatMoney(amount: Money, locale = "en-US"): string {
  assertMinorUnits(amount.amountMinor);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: amount.currency,
  }).format(amount.amountMinor / 100);
}
