# Toca Madera Wine Tower

Staff copy of the wine tower map: where every wine sits, how many are on hand, and what needs restocking.

- `index.html` is the app.
- `wines.js` holds the slot map.
- `counts.js` is rewritten by the weekly Bevager pull. A Bevager count never overwrites a slot that was counted in the app after the audit date. The audit is stamped 5 AM the next morning, however late the email comes. An entry with `n` also renames the slot.

Staff address: https://tocamaderawine.github.io

## Ordering from the Reorder list

Managers type bottle counts and check wines right on the Restock page. `order-list.js` holds the rules.

- **Send to Claude** opens a new Claude chat with the checked wines filled in (and copies the same text). Claude builds a draft order in Bevager. It never sends or submits an order; Ben does that.
- Sent wines, and checked ones marked **On order** or **Don't need**, leave the list. They stay hidden behind **Show** at the bottom, where **Put back** returns them. Each wine on order has its amount in the row (change it if only some came). One tap on **Received** puts the whole order in the wine's slots (split evenly) and the building count, and clears On order. The number buttons on a wine raise the building count whenever the slot holds more than the building had, on order or not. A manager counting the bottles in by hand, in the slot or the building count, does the same; fewer bottles than ordered leaves the rest on order.
- The reorder sheet can't put a wine back to To order while the app has it on order or not needed.
- Each number is in bottles or cases; tap the word under it to switch. By-the-glass wines (three slots) start in cases. Case sizes are in `order-list.js`. An order is saved in bottles (`q`) with its case size (`p`), and shows as cases when it comes out whole.
- A typed number or check lapses after 14 days, or when another wine takes the slot.

## Bevager sales

`bevsync.json` is what **Sync with Bevager** reads. The morning job adds the finished day from Bevager's 9 AM email (`entries`). During service, `today` holds that night's sales so far, from Bevager's Depletion Summary report, up to `asof`. Each sync updates the same line for a wine and day, so a later pull never counts a bottle twice, and a line that changed after it was approved goes back in Review. `tools/bevsync.mjs` writes both; its header lists the fields.

## Updates

An open copy of the app checks `sw.js` when it's brought back to the front and every 5 minutes. When the number in it goes up, the app reloads itself once nobody is typing, saving or looking at a wine. Bump that number with every change to the app.

## Tests

`npm test` checks the count math, the order list, the QR labels, and the relay's wine key. `npm run test:rules` checks `firebase-rules.json` in the Firebase emulator. See `test/README.md`.

## Contests

The staff contest hub lives at its own address so it installs as its own app: https://toca-contests.github.io (repo: toca-contests/toca-contests.github.io). `contests/` here only forwards the old link. It uses this site's live database; its rules are the `contests` section of `firebase-rules.json`.
