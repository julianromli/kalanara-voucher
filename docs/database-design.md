# Database design

## Mission

The Kalanara database keeps an accurate record of every voucher sale, every voucher use, and every member's loyalty progress, so that staff and customers can trust what the system shows.

## Objectives

- Record what each customer bought, at the price and terms in effect at checkout.
- Track each payment from checkout to completion, failure, or refund.
- Make sure each treatment on a voucher is redeemed once, and record who redeemed it.
- Let staff run time-boxed promotions and sell bundles of treatments.
- Recognize one customer across purchases and membership.
- Keep a history of changes to sales, vouchers, and member records.

## Tables

Every table has a description in the database (`COMMENT ON TABLE`). The main groups:

| Area | Tables |
|---|---|
| People | `customers`, `admins`, `actors` |
| Catalog | `services`, `service_categories`, `service_locations`, `service_components`, `promotions`, `promotion_prices` |
| Sales | `orders`, `order_items`, `order_item_components`, `order_payments`, `order_status_events`, `order_status_sessions`, `scalev_webhook_events` |
| Discounts | `discount_codes`, `discount_code_redemptions` |
| Vouchers | `vouchers`, `voucher_sessions`, `voucher_events`, `voucher_delivery_outbox`, `voucher_delivery_resends`, `reviews` |
| Membership | `members`, `member_periods`, `member_visits`, `member_stamps`, `member_rewards`, `member_reward_claims`, `member_claim_voids`, `member_birthday_redemptions`, `member_followups`, `member_signup_qr`, `member_profile_audit`, `member_stamp_audit`, `panel_stamp_receipts` |
| Validation | `payment_providers`, `delivery_channels`, `delivery_methods`, `delivery_method_channels`, `member_tiers`, `followup_stages` |
| Settings and content | `app_settings`, `site_settings`, `testimonials` |

## Views

| View | Purpose |
|---|---|
| `service_catalog` | Services with the price in effect now |
| `order_overview` | Orders with payment and discount |
| `voucher_overview` | Vouchers with status, list price, and paid price |
| `voucher_history` | Voucher events with actor names |
| `customer_overview` | Customers with totals and membership |
| `member_status` | Current period, stamps, and tier per member |

## Business rules enforced in the database

- An order, its items, and its discount reservation are created together (`create_checkout_order`).
- Payment status moves only `PENDING → COMPLETED | FAILED` and `COMPLETED → REFUNDED`. An expired order may also move `FAILED → COMPLETED`.
- Completing an order issues its vouchers and confirms its discount in the same transaction. Failing an order releases the discount.
- Refunding an order voids every voucher that is not fully redeemed.
- A voucher has one session per treatment. `is_redeemed` is true when all sessions are redeemed.
- `vouchers.amount` is the selling price before any discount code. The paid price is `order_items.final_unit_price`.
- `vouchers.source_order_item_id` is the only link between an order and a voucher.
- The effective price is the lowest active promotion price below `base_price`, otherwise `base_price`.
- A review needs a voucher with at least one redeemed session.
- A per-customer discount limit counts uses by the same customer or the same email.
- New members must meet `app_settings.member_min_age_years`.
- Report days follow Asia/Jakarta.

## Deletion rules

- Paid and refunded orders and all vouchers cannot be deleted. Archive them instead. Archived records are left out of default lists and dashboard totals.
- Unpaid orders can be deleted with their items and reservation.
- Records that history depends on (customers, actors, services, discount codes in use, members with history) are protected with `RESTRICT`.

## Accepted duplication

- `orders` keeps the contact details given at checkout.
- `order_items` and `vouchers` keep the service name, duration, and price at sale time.
- Stored totals and `vouchers.is_redeemed` are kept for speed and are guarded by constraints or triggers.
- Webhook payloads and audit rows are raw snapshots.

## Access

Application writes use the service role after a permission check in server code. Signed-in users can only read through the API, except CMS content, which managers edit directly.

## Migrations

Files in `lib/supabase/migrations/` are the single source of schema changes. Add a new numbered file for every change, including changes first tried in the SQL editor, and add a test in `test/sql/`.
