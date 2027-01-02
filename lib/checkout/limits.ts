/** Limits the database enforces on an order (migration 048). */
export const CHECKOUT_NAME_MAX_LENGTH = 120;
export const CHECKOUT_MESSAGE_MAX_LENGTH = 1000;
export const CHECKOUT_MAX_ITEMS = 50;

export const CHECKOUT_TOO_MANY_ITEMS_MESSAGE = `Maksimal ${CHECKOUT_MAX_ITEMS} voucher dalam satu pesanan. Kurangi isi keranjang, lalu coba lagi.`;

/** Counts characters like Postgres char_length, so an emoji counts as one. */
export function exceedsLength(value: string, max: number): boolean {
  return value.length > max && Array.from(value).length > max;
}
