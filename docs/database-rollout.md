# Rollout for migrations 045-052

These migrations keep the previous deployment working, so checkout stays up during the rollout.

## Status

Migrations 045-052 were applied to the production database on 2027-01-02. Supabase records them as `045_lock_down_api_writes`, `046_051_database_design_fixes`, and `052_scheduled_maintenance`.

## Before you start

1. Take a database backup.
2. Check the catalog. Migration 047 reads the current service names and descriptions:
   - It removes "Flash Sale X" labels and a repeated "(N menit)" from names.
   - It moves the "Harga Normal" line from the description to a price field.
   - If `announcement_countdown_end_at` is in the future, single treatments in the flash sale become a promotion that ends at that time. Their regular price becomes the "Harga Normal" value.
   - If that time has passed, no promotion is created. The current price stays the regular price and "Harga Normal" becomes the struck-through price.
   - Bundles keep their current price. Their "Harga Normal" becomes the struck-through price.
3. Turn off **Allow new users to sign up** in Supabase Auth settings. Admins are invited from the dashboard.

## Order of work

1. Apply `045_lock_down_api_writes.sql` now. It closes the access gap on `admins` and does not depend on the others.
2. Apply `046` through `051` together in one transaction. Remove the `BEGIN;` and `COMMIT;` lines from each file first. Migration 046 adds a required `customer_id` that only the triggers in 048 and 050 fill, so new orders and members fail between those files. Then apply `052`.
3. Deploy the application. The production build reads the new catalog tables, so it fails on purpose until the migrations are applied. This includes preview builds that use the same database.
4. Open `/admin/services` and `/admin/promotions` and check bundle contents and prices.
5. Check that the jobs exist: `select jobname, schedule from cron.job;`

## What changes in existing data

- `vouchers.amount` on discounted vouchers becomes the price before the discount code.
- Vouchers voided with expiry 2000-01-01 get `voided_at`. Their lost expiry date is rebuilt from the default validity.
- Unused vouchers for bundles get one session per treatment. Fully redeemed bundle vouchers stay as one redeemed session.
- Old order items get the cleaned current service name, because the name at sale time was never stored.
- Pending orders older than 48 hours expire within 15 minutes and release their discount codes.

## Check before deploying

- **Existing bundles.** The database does not know whether a customer already used part of a bundle. Every unused bundle voucher starts with all sessions open. Review them in `/admin/vouchers`.
- **Cashier panel.** One redeem call now uses one session. Until the panel reads `sessions`, `POST /vouchers/price` still reports the value of the whole bundle in `listAmount` and `paidAmount`. Update the panel to use the session amounts. See `docs/panel-api.md`.

## During the rollout window

The previous deployment still works, with these limits:

- The database issues vouchers when an order is paid. If the old status page confirms a payment first, delivery waits for the Scalev webhook or the next status check.
- The old storefront does not show struck-through prices or the New Year surprise envelopes after its cache refreshes.
- The old admin cannot delete vouchers or paid orders.

## Later cleanup

After the new deployment has been stable and no rollback is needed, a follow-up migration can remove the compatibility layer:

1. Move the writes in `transition_order_payment_state` and `create_checkout_order` to `order_payments`, then drop `orders_sync_payment`.
2. Drop the columns marked `DEPRECATED` in their comment. List them with:

   ```sql
   select c.relname, a.attname, d.description
   from pg_description d
   join pg_class c on c.oid = d.objoid
   join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid
   where d.description like 'DEPRECATED%';
   ```

   The membership functions still read `cycle_start` and `base_tier`. Move them to `member_periods` before dropping those columns.

3. Drop the triggers that fill those columns: `discount_redemptions_mirror`, `discount_codes_normalize`, `trigger_services_sync_category_id`, `testimonials_fill_initials`, `delivery_derive_keys`, and the reverse-link update in `vouchers_after_insert`.
4. Drop the `register_unknown_actors` triggers and the legacy branches in `services_apply_price` and `vouchers_before_update`.
5. Drop `hard_delete_voucher` and the `voucher_default_expiration_days` key sync after the settings page writes `app_settings` only.

## Testing the migrations

```bash
PGHOST=/path/to/socket PGPORT=54329 PGUSER=postgres scripts/test-panel-migration-*.sh
```
