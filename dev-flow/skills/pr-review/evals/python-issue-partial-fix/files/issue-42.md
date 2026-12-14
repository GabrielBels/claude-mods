# #42 Weekly digest lists the same item two or three times

**State:** open · **Labels:** bug, customer:acme · **Author:** carla-support

Acme reported that the digest e-mail repeats items. Example from user 1187 on 2026-10-12:
"Audit due: Warehouse B" appeared three times, "Permit expiring: Hot work" twice.

They see it in the Monday digest that arrives automatically, and also when our support
team uses **Send now** in the admin panel to resend a digest.

## Comments

**bruno-dev** (2026-10-14): Found it. `Store.pending_items` joins `item_tags`, so an item
with N tags comes back N times. Every caller of `pending_items` is affected.

**paula-po** (2026-10-15): Thanks. Acceptance criteria for the fix:
1. Neither the automatic Monday digest nor Send now may list an item more than once.
2. Every pending item must still be sent exactly once; nothing may be silently skipped.
3. Add a test that reproduces the multi-tag case.
