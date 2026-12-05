import { randomInt as cryptoRandomInt } from "node:crypto";

export const VOUCHER_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const VOUCHER_CODE_RANDOM_LENGTH = 8;

/** Matches the vouchers.chk_voucher_code_format database constraint. */
export const VOUCHER_CODE_PATTERN = /^KSP-[0-9]{4}-[A-Z0-9]{8}$/;

type RandomInt = (min: number, max: number) => number;

/**
 * KSP-YYYY-XXXXXXXX with 8 uniform draws from a 36-character alphabet
 * (~41 bits of CSPRNG entropy). crypto.randomInt uses rejection sampling, so
 * every character is equally likely. Public lookups are rate limited, which
 * keeps guessing a live code infeasible.
 */
export function generateVoucherCode(
  now: Date = new Date(),
  randomInt: RandomInt = cryptoRandomInt
): string {
  let randomPart = "";
  for (let index = 0; index < VOUCHER_CODE_RANDOM_LENGTH; index += 1) {
    randomPart += VOUCHER_CODE_ALPHABET[randomInt(0, VOUCHER_CODE_ALPHABET.length)];
  }

  return `KSP-${now.getFullYear()}-${randomPart}`;
}
