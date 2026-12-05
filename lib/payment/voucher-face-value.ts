/**
 * Face value printed on a voucher is the service list price, not the
 * post-discount amount the buyer paid. Paid totals stay on the order
 * (`total_amount`, `final_unit_price`) for revenue reporting.
 */
export function voucherFaceValue(item: {
  original_unit_price?: number | null;
  unit_price?: number | null;
}): number {
  if (
    typeof item.original_unit_price === "number" &&
    item.original_unit_price > 0
  ) {
    return item.original_unit_price;
  }

  return typeof item.unit_price === "number" ? item.unit_price : 0;
}

export function voucherFaceValueFromOrder(order: {
  subtotal_amount?: number | null;
  total_amount: number;
}): number {
  if (typeof order.subtotal_amount === "number" && order.subtotal_amount > 0) {
    return order.subtotal_amount;
  }

  return order.total_amount;
}
