import { describe, expect, it } from "vitest";
import { isValidAppPassword, isUnlockedRoute, normalizePasswordInput } from "./password";

describe("app password gate", () => {
  it("accepts either configured password only", () => {
    expect(isValidAppPassword("01013824824")).toBe(true);
    expect(isValidAppPassword("01009814370")).toBe(true);
    expect(isValidAppPassword("01000000000")).toBe(false);
    expect(isValidAppPassword("")).toBe(false);
  });

  it("normalizes spaces, dashes, and Arabic-Indic digits", () => {
    expect(normalizePasswordInput(" 0101-382 4824 ")).toBe("01013824824");
    expect(normalizePasswordInput("٠١٠٠٩٨١٤٣٧٠")).toBe("01009814370");
    expect(normalizePasswordInput("۰۱۰۱۳۸۲۴۸۲۴")).toBe("01013824824");
    expect(isValidAppPassword(" 0100 981 4370 ")).toBe(true);
  });

  it("keeps only POS and returns accessible without a password", () => {
    expect(isUnlockedRoute("/shop/pos")).toBe(true);
    expect(isUnlockedRoute("/shop/pos/")).toBe(true);
    expect(isUnlockedRoute("/shop/returns")).toBe(true);
    expect(isUnlockedRoute("/shop/returns/")).toBe(true);
    expect(isUnlockedRoute("/")).toBe(false);
    expect(isUnlockedRoute("/shop")).toBe(false);
    expect(isUnlockedRoute("/shop/sales")).toBe(false);
    expect(isUnlockedRoute("/shop/pos-extra")).toBe(false);
    expect(isUnlockedRoute("/accounts")).toBe(false);
  });
});
