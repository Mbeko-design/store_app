import { describe, expect, it } from "vitest";
import { parseCouponPercentInput } from "./coupons";

describe("parseCouponPercentInput", () => {
  it("parses Arabic digits and percent symbols", () => {
    expect(parseCouponPercentInput("١٢٫٥٪")).toEqual({ ok: true, percent: 12.5 });
  });

  it("rejects zero, values above 100, and malformed values", () => {
    expect(parseCouponPercentInput("0").ok).toBe(false);
    expect(parseCouponPercentInput("100.01").ok).toBe(false);
    expect(parseCouponPercentInput("ten").ok).toBe(false);
  });
});
