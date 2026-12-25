import { describe, expect, it } from "vitest";
import { isValidAppPassword, isUnlockedRoute, normalizePasswordInput } from "./password";

describe("app password gate", () => {
  it("accepts only the configured password", () => {
    expect(isValidAppPassword("1012")).toBe(true);
    expect(isValidAppPassword("01013824824")).toBe(false);
    expect(isValidAppPassword("01009814370")).toBe(false);
    expect(isValidAppPassword("01000000000")).toBe(false);
    expect(isValidAppPassword("")).toBe(false);
  });

  it("normalizes spaces, dashes, and Arabic-Indic digits", () => {
    expect(normalizePasswordInput(" 10-1 2 ")).toBe("1012");
    expect(normalizePasswordInput("١٠١٢")).toBe("1012");
    expect(normalizePasswordInput("۱۰۱۲")).toBe("1012");
    expect(isValidAppPassword(" ١٠١٢ ")).toBe(true);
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
