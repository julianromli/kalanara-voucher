# Panel API (voucher side)

The cashier panel (panel.kalanaraspa.com, Cloudflare Worker) reads and writes
voucher member data through these endpoints on voucher.kalanaraspa.com. The
panel never gets a Supabase key. The voucher server holds the database access
and exposes only the member operations below.

- Base URL: `https://voucher.kalanaraspa.com/api/panel`
- Body: JSON, at most 32 KB.
- Every request is signed (HMAC-SHA256). Every write also needs an `Idempotency-Key`.
- Code: `lib/panel/*`, `app/api/panel/**`, migrations `lib/supabase/migrations/043_panel_stamp_receipts.sql` and `044_panel_dashboard_and_service_check.sql`, `046_actors_customers_settings.sql` and `050_membership_structure.sql`.

## Environment variables

### Voucher (Vercel)

| Name | Example | Notes |
|---|---|---|
| `PANEL_API_KEYS` | `[{"id":"panel-prod-1","secret":"<64 hex>","scope":"full"},{"id":"panel-admin-1","secret":"<64 hex>","scope":"admin"},{"id":"panel-staging-1","secret":"<64 hex>","scope":"staging"}]` | JSON list. `id`: 1-40 chars `[A-Za-z0-9_.-]`. `secret`: at least 32 chars (use `openssl rand -hex 32`). `scope`: `full`, `admin` or `staging` (see Key scopes). Unset or malformed: every request gets 503 `service_unavailable`. |
| `PANEL_ACTOR_ID` | `8f0c...` (uuid) | Identity of the panel. Each cashier gets their own actor id under it, and that id is written to the `*_by` columns. Not a real admin login. Unset: writes get 503. Generate once with `uuidgen` and never change it. |
| `PANEL_STAGING_TEST_HP` | `081299990000` | The one member a `staging` key may write to. Normalized like every member phone. Unset: staging keys cannot write at all. |

### Panel (Cloudflare Worker secrets)

| Name | Notes |
|---|---|
| `VOUCHER_PANEL_URL` | `https://voucher.kalanaraspa.com` (a plain var is fine) |
| `VOUCHER_PANEL_KEY_ID` | the `id` of this worker's key |
| `VOUCHER_PANEL_SECRET` | the `secret` of this worker's key (`npx wrangler secret put VOUCHER_PANEL_SECRET`) |
| `VOUCHER_PANEL_ADMIN_KEY_ID` | the `id` of the `admin` key (live only) |
| `VOUCHER_PANEL_ADMIN_SECRET` | the `secret` of the `admin` key (live only) |

Live signs cashier calls with the `full` key and admin actions (voids and
corrections) with the `admin` key, and only uses the admin key when the panel
session belongs to a panel admin. Staging (`--env staging`) signs everything
with the `staging` key.
The old `VOUCHER_SB_URL`, `VOUCHER_SB_KEY` and `VOUCHER_ADMIN_ID` are not used.
`VOUCHER_TEST_HP` can stay as a second guard in the panel; the voucher enforces
the same rule with `PANEL_STAGING_TEST_HP`.

## Signing

Headers on every request:

| Header | Value |
|---|---|
| `X-Panel-Key-Id` | key id |
| `X-Panel-Timestamp` | unix time in seconds; more than 60 s off the voucher clock is rejected |
| `X-Panel-Signature` | lowercase hex HMAC-SHA256 of the string below, with the key secret |
| `Idempotency-Key` | writes only (POST and PATCH except lookup and list). 1-120 chars `[A-Za-z0-9_.:-]` |
| `Content-Type` | `application/json` when there is a body |

String to sign (lines joined by `\n`, no trailing newline):

```
<timestamp>
<METHOD in upper case>
<path and query, e.g. /api/panel/members/lookup>
<sha256 of the exact body bytes, lowercase hex; sha256 of "" for GET>
```

Sign the exact string you send as the body. Do not re-serialize it after signing.

A bad key id, bad signature, stale timestamp or changed body all get the same
answer: 401 `{ "ok": false, "code": "unauthorized", "message": "Permintaan panel tidak sah." }`.

### Worker example (WebCrypto)

```js
const enc = new TextEncoder();

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

// voucherApi(env, "POST", "/api/panel/members/lookup", { phone })
// voucherApi(env, "POST", `/api/panel/members/${id}/stamps`, body, { idempotencyKey: `nota-${notaId}-stamp` })
// voucherApi(env, "POST", `/api/panel/stamps/${id}/void`, body, { idempotencyKey, admin: true }) // panel admins only
export async function voucherApi(env, method, path, payload, { idempotencyKey, admin = false } = {}) {
  const keyId = admin ? env.VOUCHER_PANEL_ADMIN_KEY_ID : env.VOUCHER_PANEL_KEY_ID;
  const secret = admin ? env.VOUCHER_PANEL_ADMIN_SECRET : env.VOUCHER_PANEL_SECRET;
  const body = payload === undefined ? "" : JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = await hmacHex(
    secret,
    [timestamp, method.toUpperCase(), path, await sha256Hex(body)].join("\n")
  );
  const headers = {
    "X-Panel-Key-Id": keyId,
    "X-Panel-Timestamp": timestamp,
    "X-Panel-Signature": signature,
  };
  if (body) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const response = await fetch(env.VOUCHER_PANEL_URL + path, {
    method,
    headers,
    body: method === "GET" ? undefined : body,
  });
  // Always JSON: { ok: true, data } or { ok: false, code, message, data? }
  return { status: response.status, ...(await response.json()) };
}
```

Never log the secret, the signature input or member phones on the panel side.

## Response shape

```json
{ "ok": true, "data": { ... } }
{ "ok": false, "code": "reward_changed", "message": "Hadiah sudah diganti. ...", "data": { "rewardName": "..." } }
```

Branch on `code`, show `message` to the cashier. `data` on errors is optional
and documented per endpoint. A 500 never contains database text.

## Actor and roles

Every write body carries the cashier:

```json
{ "actor": { "name": "Sari", "role": "kasir" }, ... }
```

- `name`: 1-60 chars. `role`: 1-20 chars `[a-z_]`, lower-cased.
- `actor` is for the record only. It grants nothing: admin actions depend on
  the signing key's scope (see Key scopes), never on `actor.role`.
- The database keeps one actor per cashier name (case-insensitive) under
  `PANEL_ACTOR_ID`, so `createdByName`, `claimedByName` and `redeemedByName` in
  the member object show the cashier. If that actor cannot be resolved, the
  write gets 503 `service_unavailable` and can be retried. The name and role
  also go to the server audit log, and to profile and stamp-correction audits
  as `panel:<name>` / `panel:<role>`.
- A request signed with the `full` key gets 403 `admin_required` on an admin
  action whatever `actor.role` says.

## Key scopes

| Scope | Reads | Cashier writes | Admin actions (stamp void, claim void, receipt correction after 5 minutes) |
|---|---|---|---|
| `full` | every member | every member | no (403 `admin_required`) |
| `admin` | every member | every member | every member |
| `staging` | every member | test member only | test member only |

The voucher checks the scope of the key that signed the request. The panel
decides who may trigger an admin action: it signs with the `admin` key only
for a logged-in panel admin. Both secrets live in the same Worker, so a leaked
Worker still leaks both; the split stops a panel bug or a cashier session from
reaching admin actions through the body.

## Idempotency

- Writes need `Idempotency-Key`. Use one key per user action, for example
  `nota-<notaId>-stamp`, `nota-<notaId>-batal`, `claim-<memberId>-<milestone>-<date>`.
- A retry with the same key and the same body gets the first answer again with
  header `Idempotent-Replayed: true`. The same key with another body gets 409
  `idempotency_key_reused`.
- Two requests with the same key at the same time run once: the second waits
  for the first and gets its answer (replayed). With another body it gets
  `idempotency_key_reused`.
- This replay cache is per server instance and lasts 10 minutes. 5xx answers
  are never stored, and neither are resumable void failures
  (`admin_required`, `correction_reason_required`, `needs_confirm_claimed` from
  `/stamps/{id}/void` and `/receipts/void`): resend those with the same key,
  adding `reason` or `confirmClaimed`.
- The durable guarantees come from the database: `receiptKey` for stamps
  (forever), and the unique rules for claims, birthday, registration
  (`member_exists`) and voids (`already_voided`).
- Retry that reaches another instance (or comes after a restart):
  - claim and birthday: if the same cashier wrote the claim or redemption in
    the last 10 minutes, with the same reward name and service, the
    answer is the original success with `replayed: true`. Otherwise
    `reward_already_claimed` / `birthday_already_redeemed`.
  - claim void: the void deletes the claim, so a retry gets 404
    `claim_not_found`. On a retry of a void, treat `claim_not_found` as done.

## Staging scope

A `staging` key may read every member, but it may write only to the member
whose phone is `PANEL_STAGING_TEST_HP`. Registering or changing a phone is
allowed only when the new phone is that number too. Anything else gets 403
`staging_write_forbidden`. This is enforced by the voucher server, not by the panel.

## Endpoints

`{id}` is a member, stamp or claim uuid. Bad ids or bodies get 400 `invalid_request`.
Member objects (`member` below) are the voucher member summary:

```json
{
  "id": "uuid", "name": "Rina", "phone": "6281234567890", "birthDate": "1990-05-01",
  "waConsent": true, "memberCode": "KSP123", "source": "cashier", "createdAt": "...",
  "cardUrl": "https://voucher.kalanaraspa.com/m/<token>",
  "stampCount": 3, "baseTier": 0, "effectiveTier": 0, "cycleStart": "2026-01-01",
  "tierName": "Member", "benefitLabel": null,
  "rolledCycles": 0, "tierBefore": null, "resetOn": "2027-01-01",
  "birthday": { "eligible": false, "redeemed": false, "occurrence": "...", "windowStart": "...", "windowEnd": "...", "birthdayYear": 2027 },
  "lastTreatment": null,
  "rewards": [ { "milestone": 5, "name": "...", ... } ],
  "stamps": [ { "id": "uuid", ... } ],
  "claims": [ { "id": "uuid", ... } ],
  "birthdayRedemptions": [ ... ]
}
```

Phones are stored as `62...`. Send any common form (`0812...`, `+62 812...`, `62812...`).

### Reads (no Idempotency-Key, no actor)

| Panel function | Request | `data` |
|---|---|---|
| `vcLayanan` | `GET /services` | `{ services: [{ id, name, duration }] }` (active only) |
| `memberCek`, `statusCustomer` | `POST /members/lookup` `{ phone }` | `{ found: false }` or `{ found: true, member }`. Errors: `invalid_phone` |
| `memberDetail` | `GET /members/{id}` | `{ member, receipts: [{ receiptKey, stampIds, createdAt }] }` (last 100). Errors: `member_not_found` |
| `memberList` | `POST /members/list` `{ q?, page?, pageSize? (max 50, default 50), tier? "all"/"0".."3" }` | `{ members: [{ id, name, phone, effectiveTier, stampCount, lastVisitAt, createdAt, nextMilestone, nextRewardName, waConsent }], page, pageSize, total, totalPages }` |
| `memberDash` | `GET /members/dashboard` (needs migration 044) | `{ levels: { total, byTier: { "0".."3": n } }, followUp: { nearReward: [...], frequent: [...] }, today: { stamps, claims, newMembers, newMemberList: [{ id, name, phone, source, createdAt }] } }` |
| `cekVoucher` | `POST /vouchers/price` `{ code }` | `{ code, listAmount, paidAmount }`. `paidAmount` is what the buyer paid after discount, or `null` when no order is linked. A staging key may read it. Errors: `voucher_not_found` |

### Writes (Idempotency-Key and actor required)

| Panel function | Request | `data` on success | Error codes |
|---|---|---|---|
| `memberDaftar` | `POST /members` `{ name (1-40), phone, birthDate "YYYY-MM-DD", waConsent, actor }` | `{ memberId, member }` | `invalid_phone`, `member_exists` (`data.memberId`), `staging_write_forbidden` |
| `memberUbah` | `PATCH /members/{id}` `{ name, phone, birthDate, waConsent, actor }` (full profile) | `{ status: "ok"/"unchanged", fields, member }` | `member_not_found`, `phone_taken`, `invalid_phone`, `staging_write_forbidden` |
| `vcStampNota` | `POST /members/{id}/stamps` `{ serviceId, count (1-30), receiptKey, actor }` | `{ receiptKey, requested, added, capped, stampIds, count, tierBefore, tierAfter, openedRewards, resetOn, replayed, member }` | `invalid_service`, `receipt_conflict`, `member_not_found` |
| `memberTukar` | `POST /members/{id}/rewards/claim` `{ milestone (5,10,...,30), expectedName, serviceId?, serviceName?, actor }` | `{ claimId, rewardName, replayed, member }` | `reward_not_reached`, `reward_not_configured`, `reward_changed` (`data.rewardName`), `reward_already_claimed`, `invalid_service` |
| `memberUltah` | `POST /members/{id}/birthday/redeem` `{ serviceId?, serviceName?, actor }` | `{ redemptionId, birthdayYear, replayed, member }` | `birthday_not_in_window`, `birthday_already_redeemed`, `invalid_service` |
| `memberBatal` (stamp) | `POST /stamps/{id}/void` `{ reason?, confirmClaimed?, actor }` admin key only | `{ stampId, via: "void"/"correction", member }` | `admin_required`, `stamp_not_found`, `already_voided`, `correction_reason_required`, `needs_confirm_claimed` (`data.claims`) |
| `memberBatal` (claim) | `POST /claims/{id}/void` `{ actor }` admin key only | `{ claimId, member }` | `admin_required`, `claim_not_found`, `claim_void_window_passed` |
| `vcBatalNota` | `POST /receipts/void` `{ receiptKey, reason?, confirmClaimed?, actor }` | `{ receiptKey, memberId, stamps: [{ stampId, status: "ok"/"already_voided", via }] }` | `receipt_not_found`, `admin_required`, `correction_reason_required`, `needs_confirm_claimed` (`data` has `failedStampId`, `voided`, `claims`) |
| `vtJalan` (redeem) | `POST /vouchers/redeem` `{ code, receiptKey, redeemedAt (ISO, receipt time), actor }` | `{ code, redeemedAt, replayed }` | `voucher_not_found`, `voucher_already_redeemed` (`data.redeemedAt`), `voucher_expired`, `staging_write_forbidden` |
| `vtJalan` (cancel) | `POST /vouchers/restore` `{ code, receiptKey, redeemedAt, actor }` | `{ code, replayed }` | `voucher_not_found`, `voucher_redemption_mismatch` (`data.redeemedAt`), `staging_write_forbidden` |

Notes:

- **Minimum age.** A member must be at least 12 years old (the
  `member_min_age_years` setting; 12 is the default). `PATCH /members/{id}`
  checks this only when `birthDate` changes. A younger member gets 400
  `invalid_request` with a readable `message` and
  `data: { reason: "member_too_young", minAge: 12 }`. `data.reason` can also be
  `invalid_birth_date`.
- **Service on claims and birthday.** Send `serviceId` from `GET /services`.
  An unknown or inactive id gets `invalid_service`. `serviceName` alone still
  works, and the voucher server then looks up the service by name. With both,
  `serviceId` links the service and `serviceName` is the label stored.
- **Stamps from a receipt.** Send the whole receipt in one call: `count` =
  floor(normal price before discount / 250000). All stamps land in one database
  transaction, or none do. `receiptKey` is the panel's nota id. Sending it again
  returns the stored result with `replayed: true` and adds nothing, so the panel
  can retry freely. The same key for another member is `receipt_conflict`. At the
  30-stamp cap the call still succeeds with `capped: true` and `added` lower than
  `requested` (can be 0). `serviceId` must be an active voucher service (see `GET /services`).
  There is no same-day prompt: the panel's stamps always confirm.
- **Voids.** Inside 5 minutes of the stamp or claim, the normal void runs.
  After 5 minutes (or when a claimed reward depends on the stamp), a stamp void
  becomes a correction: admin key only, `reason` (1-200 chars) required, and
  `confirmClaimed: true` to go ahead when claimed rewards stay recorded
  (`needs_confirm_claimed` lists them). The correction is recorded in the
  voucher's stamp audit with `panel:<name>`.
- **Claim voids** only work inside 5 minutes. The voucher has no claim
  correction, so later ones get `claim_void_window_passed`; fix those in the
  voucher admin.
- **Cancelled receipt.** `/receipts/void` voids the receipt's stamps newest
  first. Inside 5 minutes any key may do it. After that it needs the admin key
  and a reason. If it stops halfway, `data.voided` lists what was done; sending
  it again finishes the rest (already voided stamps count as done). It is
  not a database transaction across stamps.
- **Vouchers.** `redeemedAt` is the receipt's own time. It is stored as
  `vouchers.redeemed_at` and identifies the redemption: the same time again is a
  replay, and `/vouchers/restore` undoes only a redemption with that exact time,
  never one made in the voucher admin. It may be at most 30 days old (late
  retries), and expiry is checked against it. A staging key cannot change any
  voucher. No migration is needed. Checking a code stays on the public
  `GET /api/vouchers/public-lookup`.
- **Not supported:** "tandai hadiah lama" (marking an old reward as claimed). Do it in the voucher admin.

## Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `unauthorized` | 401 | bad key id, signature or timestamp |
| `service_unavailable` | 503 | voucher env not configured, or the cashier actor could not be resolved |
| `rate_limited` | 429 | too many requests |
| `payload_too_large` | 413 | body over 32 KB |
| `invalid_request` | 400 | body, id or actor invalid, or member too young (`data.reason`) |
| `invalid_phone` | 400 | not an Indonesian mobile number |
| `idempotency_key_required` | 400 | write without a valid Idempotency-Key |
| `idempotency_key_reused` | 409 | same key, different request |
| `admin_required` | 403 | admin action signed with a key that is not `admin` (or `staging`) |
| `staging_write_forbidden` | 403 | staging key writing outside the test member |
| `member_not_found` / `stamp_not_found` / `claim_not_found` / `receipt_not_found` | 404 | |
| `member_exists` | 409 | phone already a member (`data.memberId`) |
| `phone_taken` | 409 | new phone belongs to another member |
| `invalid_service` | 422 | service missing or inactive |
| `receipt_conflict` | 409 | receiptKey used for another member |
| `reward_not_reached` / `reward_not_configured` / `reward_changed` / `reward_already_claimed`, `invalid_service` | 409 | |
| `birthday_not_in_window` / `birthday_already_redeemed` | 409 | |
| `already_voided` | 409 | |
| `correction_reason_required` | 422 | void after 5 minutes without a reason |
| `needs_confirm_claimed` | 409 | resend with `confirmClaimed: true` |
| `claim_void_window_passed` | 409 | claim older than 5 minutes |
| `voucher_not_found` | 404 | |
| `voucher_already_redeemed` / `voucher_expired` / `voucher_redemption_mismatch` | 409 | |
| `server_error` | 500 | retry; details are only in the voucher logs |

## Rate limits

- In the app (per server instance, a backstop only): 120 requests a minute per
  key id, 300 a minute per IP.
- Real limit: add a Vercel Firewall rule (Project > Firewall > Add rule), not
  created by this PR:
  - If: request path starts with `/api/panel/`
  - Then: Rate limit, fixed window 60 s, 120 requests, keyed by IP; action Deny (429).
  - Cloudflare Workers egress from many IPs, so the per-IP rule mainly stops floods; keep it generous.

## Logging

Every authenticated request (a valid signature) writes exactly one
`[Admin Audit]` line, reads and refused requests included:

- `actorId`: the cashier's actor id on writes (`PANEL_ACTOR_ID` when refused
  before the actor is resolved), `null` on reads (and on a write refused
  before `PANEL_ACTOR_ID` is read).
- `actorEmail`: `panel:<cashier name>` once a write's `actor` is parsed,
  otherwise `panel:<key id>`.
- `actorRole`: `panel:<actor.role>` once a write's `actor` is parsed, otherwise `null`.
- `action` (`panel.*`), `target` (an id or receipt key, when known), and
  `details` with `keyId`, `scope`, `result` (`ok` or the error code),
  `replayed: true` for an idempotent replay, and per-endpoint fields.

Member phones appear only as the last 3 digits (`…890`). Member names and
search text are never logged. Requests that fail before the signature check
(413, 503 missing keys, per-IP 429, 401) are not audited.

A handler exception also logs `[Panel API] handler failed` with `action`, `keyId` and
`error`: `db:<code>` for a database error, otherwise the error's name. No
error message text is logged.

## Key rotation

1. Generate a new secret: `openssl rand -hex 32`.
2. Vercel: add a new entry with a new `id` to `PANEL_API_KEYS` (keep the old
   one), redeploy.
3. Panel: `npx wrangler secret put VOUCHER_PANEL_KEY_ID` and
   `npx wrangler secret put VOUCHER_PANEL_SECRET` (add `--env staging` for staging;
   `VOUCHER_PANEL_ADMIN_KEY_ID` / `VOUCHER_PANEL_ADMIN_SECRET` for the admin key).
4. Check a request works, then remove the old entry from `PANEL_API_KEYS` and redeploy.

To cut the panel off at once: remove its entry from `PANEL_API_KEYS` and redeploy.

## Local tests

- `bunx vitest run app/api/panel lib/panel-stamp-receipts-migration.test.ts`:
  every endpoint through its route handler, with the Supabase client faked.
- `scripts/test-panel-migration-local.sh`: applies all migrations to a
  throwaway local Postgres (Supabase roles stubbed) and runs every
  `test/sql/*.test.sql`. It refuses anything
  but a Unix socket or loopback connection.

## Voucher sessions

A voucher has one session per treatment. A single treatment has one session
and a bundle has several. The voucher endpoints keep their existing fields and
add the ones below. Code: `lib/panel/vouchers.ts`, migration
`lib/supabase/migrations/049_voucher_lifecycle.sql`.

| Request | Response `data` | Errors |
|---|---|---|
| `POST /vouchers/redeem` `{ code, receiptKey, redeemedAt, sessionId?, actor }` | `{ code, redeemedAt, replayed, sessionId, sessionName, remainingSessions, totalSessions }` | `voucher_not_found`, `voucher_already_redeemed` (`data.redeemedAt`), `voucher_expired`, `receipt_conflict`, `invalid_request`, `staging_write_forbidden` |
| `POST /vouchers/restore` `{ code, receiptKey, redeemedAt, actor }` | `{ code, replayed, sessionId, sessionName, remainingSessions, totalSessions }` | `voucher_not_found`, `voucher_redemption_mismatch` (`data.redeemedAt`), `staging_write_forbidden` |
| `POST /vouchers/price` `{ code }` (read) | `{ code, listAmount, paidAmount, sessions: [{ sessionId, position, sessionName, duration, listAmount, paidAmount, redeemed }] }` | `voucher_not_found` |

- Redeem uses one session: `sessionId` from the price response, or the next
  unused session when it is left out. An unknown `sessionId` gets 400
  `invalid_request` with `data.reason: "session_not_found"`.
- One `receiptKey` covers one session of a voucher. Sending the same key again
  returns the first result with `replayed: true`. The same key with another
  `sessionId` gets 409 `receipt_conflict` (`data.sessionId` is the session
  already used). To use two sessions on one receipt, send a distinct key per
  session, for example `OG-261231-010:2`.
- Restore undoes the session of that `receiptKey`. Redemptions recorded before
  receipt keys were stored still match on `redeemedAt`. On a replayed restore,
  `sessionId` and `sessionName` are `null`.
- A cancelled or refunded voucher gets 409 `voucher_expired` with
  `data: { voided: true }`.
- Session amounts add up to the voucher's `listAmount` and `paidAmount`.
  `paidAmount` is `null` when no order is linked.
- The cashier in `actor` is recorded in the voucher history.
