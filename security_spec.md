# Security Specification & Test Payloads

## 1. Data Invariants
1. Inventory items must have valid IDs, non-negative prices, and non-negative stock.
2. Invoices must have valid non-empty customer contact info, valid line items, and non-negative totals.
3. IMEIs must be tracked in lists and strings bounded to avoid unbounded document expansion.
4. Settings documents can only be accessed and updated with valid contact fields, currency, and warranty policies.
5. All IDs must be hardened against injection and ID poisoning (`isValidId`).

## 2. The "Dirty Dozen" Payloads
1. Payload 1 (Negative Price Attack): Inventory item with `buyPrice: -50`. (Expected: DENIED)
2. Payload 2 (String Injection in Stock): Stock quantity set to `'one thousand'`. (Expected: DENIED)
3. Payload 3 (Oversized ID Poisoning): Attempting to write document with 2000-character random ID. (Expected: DENIED)
4. Payload 4 (Shadow Fields in Invoice): Injecting unauthorized `adminOverride: true` field. (Expected: DENIED)
5. Payload 5 (Blank Customer Name): Creating invoice with empty string customer name `""`. (Expected: DENIED)
6. Payload 6 (Negative Invoice Total): Invoice total set to `-100`. (Expected: DENIED)
7. Payload 7 (Malformed Category): Writing unknown category to inventory item. (Expected: DENIED)
8. Payload 8 (Oversized Description Attack): Injecting a 2MB payload into `description`. (Expected: DENIED)
9. Payload 9 (Corrupted Settings): Writing settings document missing required `shopName`. (Expected: DENIED)
10. Payload 10 (Delete Catch-all Test): Attempting to delete system configuration path `/system/config`. (Expected: DENIED)
11. Payload 11 (Unauthenticated Injection on Unknown Path): Writing to `/admin_secrets/passwords`. (Expected: DENIED)
12. Payload 12 (Negative Discount Abuse): Invoices with negative discount leading to inflated subtotal. (Expected: DENIED)
