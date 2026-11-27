import { COUPON_STORE_LABEL, type DiscountCoupon } from "../shop/types";
import { COUPONS_PER_A4_PAGE } from "../shop/coupons";
import { formatEgp } from "./format";

export function reserveCouponsPrintWindow(): Window | null {
  return window.open("", "_blank", "popup,width=1000,height=800");
}

function offerText(coupon: DiscountCoupon): string {
  return coupon.discountType === "fixed"
    ? `خصم ${formatEgp(coupon.discountPiastres)}`
    : `خصم ${coupon.discountPercent}%`;
}

export async function printCoupons(printWindow: Window, coupons: DiscountCoupon[]): Promise<void> {
  if (coupons.length === 0) throw new Error("empty_coupon_batch");
  const { default: JsBarcode } = await import("jsbarcode");
  const document = printWindow.document;
  document.open();
  document.write("<!doctype html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\"><title>كوبونات الخصم</title></head><body></body></html>");
  document.close();

  const style = document.createElement("style");
  style.textContent = `
    @page { size: A4 portrait; margin: 7mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; color: #000; background: #fff; font-family: Arial, sans-serif; }
    .sheet {
      width: 196mm; height: 283mm; margin: 0 auto;
      display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(4, 1fr);
      gap: 4mm; break-after: page; page-break-after: always;
    }
    .sheet:last-child { break-after: auto; page-break-after: auto; }
    .coupon {
      min-width: 0; min-height: 0; padding: 3mm; overflow: hidden;
      display: flex; flex-direction: column; align-items: center; justify-content: space-between;
      border: 0.4mm solid #000; text-align: center; break-inside: avoid;
    }
    .store { margin: 0; font-size: 13pt; font-weight: 700; }
    .heading { margin: 1mm 0 0; font-size: 9pt; }
    .offer { margin: 2mm 0; font-size: 17pt; font-weight: 700; }
    .barcode { display: block; width: 100%; max-height: 18mm; }
    .code { margin: 1mm 0 0; font-size: 8pt; font-family: monospace; letter-spacing: 0.4mm; }
    @media screen {
      body { display: flex; flex-direction: column; align-items: center; gap: 12px; background: #ddd; }
      .sheet { flex: 0 0 283mm; background: #fff; box-shadow: 0 1px 5px #777; }
    }
  `;
  document.head.append(style);

  for (let offset = 0; offset < coupons.length; offset += COUPONS_PER_A4_PAGE) {
    const sheet = document.createElement("main");
    sheet.className = "sheet";
    for (const coupon of coupons.slice(offset, offset + COUPONS_PER_A4_PAGE)) {
      const card = document.createElement("article");
      card.className = "coupon";
      const store = document.createElement("h1");
      store.className = "store";
      store.textContent = COUPON_STORE_LABEL[coupon.store];
      const heading = document.createElement("p");
      heading.className = "heading";
      heading.textContent = "كوبون خصم";
      const offer = document.createElement("p");
      offer.className = "offer";
      offer.textContent = offerText(coupon);
      const barcode = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      barcode.classList.add("barcode");
      barcode.setAttribute("aria-label", `باركود كوبون ${coupon.code}`);
      JsBarcode(barcode, coupon.code, {
        format: "CODE128",
        width: 1.2,
        height: 52,
        displayValue: false,
        margin: 0,
      });
      const code = document.createElement("p");
      code.className = "code";
      code.textContent = coupon.code;
      card.append(store, heading, offer, barcode, code);
      sheet.append(card);
    }
    document.body.append(sheet);
  }

  printWindow.opener = null;
  printWindow.focus();
  printWindow.setTimeout(() => printWindow.print(), 300);
}
