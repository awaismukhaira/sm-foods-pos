# SM Food's POS — Permanent Storage + Online QR Ordering (setup guide)

## 1. What changed (files)

**New files**
| File | Purpose |
|---|---|
| `pos-data-store.cjs` | Electron main-process database file: atomic saves, backups, migration |
| `electron-preload.cjs` | Safe bridge page ⇄ main process |
| `desktop-storage.js` | Restores / copies / mirrors localStorage into the permanent data folder |
| `online-orders.js` | Polling (5 s), popup, Confirm/Reject, retry, ledger, Settings cards |
| `blogger-online-order-page.html` | Customer page for Blogger (not part of the installer) |

**Modified files**
`electron-main.cjs`, `electron-builder.json`, `Code.gs`, `secure-sync.js`, `app.js`, `app-part2.js`, `admin.html`, `cashier.html`, `staff.html` (script tags only).

## 2. Existing architecture (what I found)
* Electron only wraps web pages (`admin/cashier/staff.html`). There is **no database**: data lives in `localStorage` (+ optional File-System-Access folder mode, + Google Sheets via `Code.gs`).
* Orders are plain objects (`id ORD-####`, `items[]`, `status pending/paid`, `kdsStatus`, `orderType Dine In/Take Away/Delivery`). KDS = `renderKDS()` reading `APP.orders`.
* There is **no separate kitchen-printer function**; printing = `showOrderReceipt()` → `printReceipt()` (80 mm). Online orders use exactly that.
* `Code.gs` was fully open ("Anyone" can `getAll`, `replace`, `saveAll`). Putting that URL on a public Blogger page would expose customers/salaries — so v3.1 locks it behind a key (see §4).

## 3. Feature 1 – permanent storage (automatic)
* Folder: `%APPDATA%\<app name>\pos-data\` (`app.getPath('userData')`). Created automatically; the user is never asked.
* Existing data: on first launch everything already in localStorage is **copied** into `pos-store.json` (nothing deleted or replaced). If localStorage is ever empty (origin change, cache clear) it is restored from the folder before the app starts.
* Safety: atomic write → `.bak` → daily backup (30 days) in `backups\` → pre-reset copy if you press "Reset all data". Corrupt file → recovers from `.bak`/backup. Never empties data on startup.
* Update / reinstall / uninstall: data is outside the install folder; `deleteAppDataOnUninstall: false` is set. **Do not add `productName` to package.json** (it would change the AppData folder name; the app searches common old names, but don't risk it).
* Only one POS window can run (second launch just focuses the first) so two copies never overwrite each other.
* Settings page shows the path, size, "Open data folder", "Backup now".

## 4. Google Apps Script (do this in order)
1. Open your Google Sheet → Extensions → Apps Script → replace everything with the new `Code.gs` → Save.
2. Select function **`setupOnlineOrdering`** → ▶ Run → authorize. Open *Execution log* and copy the **POS API KEY**.
   It creates sheets `OnlineOrders`, `OnlineSettings`, `OnlineDeals`, adds 3 columns to `Orders` (Source, OnlineOrderID, Notes) and locks the old API behind the key.
3. Deploy → Manage deployments → ✏️ Edit → Version **New version** → Deploy (Execute as *Me*, access *Anyone*). The `/exec` URL stays the same.
4. In the POS: Admin → Settings → **Online Ordering** → paste the key → *Save & Test*. (The Google Sheets URL is the same one already in Settings.)
   Until the key is pasted, normal Sheets sync is paused (changes are kept and sync afterwards).

### Sheet columns – `OnlineOrders`
`Order ID | Order Date | Customer Name | Customer Phone | Order Type | Delivery Address | Items | Item Quantities | Item Prices | Subtotal | Delivery Charge | Total | Special Instructions | Order Status | Payment Status | Confirmation Time | Rejection Time | Source | POS Order ID | Handled By | Client Token | Rev | Updated At | Items JSON`
Order Status / Payment Status start as **Pending**. Order IDs look like `ON-261110-0007`.

### Owner controls (sheet `OnlineSettings`)
`OrdersOpen` (Yes/No), `RestaurantName`, `DeliveryFee`, `MinOrder`, `ClosedMessage`, `HiddenCategories` (comma list), `ShowDeals`. Deals are edited in `OnlineDeals`. Menu/prices come from the `Menu` sheet (POS → Settings → upload to Sheets); if that sheet is empty the official menu built into Code.gs is used. The server always re-prices the order — browser prices are ignored.

## 5. Blogger page + QR
1. Blogger → Pages → New page → switch to **HTML view** → paste `blogger-online-order-page.html`.
2. Replace `PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE` with your `/exec` URL. Publish.
3. Make a QR code of the page address (any QR generator) and print it. Never put the POS API key in this page.

## 6. How an order flows
Customer submits → row in `OnlineOrders` (Pending) → POS polls every 5 s (Settings: 3–5 s) → popup + sound → **CONFIRM**: sheet = Confirmed + time → new normal POS order (`source: ONLINE`, payment **pending**) → KDS → receipt printed once. **REJECT** (asks "are you sure"): sheet = Rejected + time, nothing else. "Decide later" keeps working; a pill shows waiting orders. Stay on the Admin or Cashier dashboard to receive orders (Staff/KDS-only screen does not poll).
Duplicates: the page sends one token per order; the server returns the same order for a retry. The POS keeps a ledger and the server only lets the first terminal confirm.

## 7. Test checklist
- [ ] Delete the data folder? **No** – instead: start app, check `pos-data` exists, close, restart → data still there.
- [ ] Place an order on Blogger → row appears Pending in `OnlineOrders`.
- [ ] Within ~5 s popup appears with all details; double-click Confirm adds one order only.
- [ ] Confirmed order is in Orders/Pending (ONLINE badge), KDS (with note), printed once, payment Pending.
- [ ] Reject another order → sheet Rejected, nothing added/printed.
- [ ] Unplug internet, confirm an order → still added locally; plug back → sheet updates, no second print.
- [ ] Restart POS with a Pending order → popup returns; already-confirmed order does not.

## 8. Build the installer
```
npm install
npm install --save-dev electron electron-builder      (only if not already installed)
npm run build
npx electron-builder --win
```
Installer + portable appear in `dist-electron/`. Install over the old version → data stays.

## 9. Honest limitations
* I could not run real Electron, Google Apps Script or a printer here. Logic was verified with automated simulations (Code.gs: 91 checks, storage: 21, polling/confirm/reject/offline: 18) — do the test checklist on your PC.
* `portable` build stores data in the same AppData folder, so it shares data with the installed version.
* Print uses the existing 80 mm receipt (there is no separate kitchen ticket in the project).


---
# UPDATE 2 — Blogger Theme (XML) + Table QR codes

## A. Files
| File | Purpose |
|---|---|
| `sm-foods-order-theme.xml` | The ordering app as a **Blogger theme** (whole blog = order page) |
| `table-qr-generator.html` | Makes a printable QR sheet, one QR per table (works offline, open it in any browser) |
| `blogger-online-order-page.html` | Same app as a normal Blogger Page (alternative to the theme) |
| `Code.gs` (updated) | Adds **Dine In / Table** orders + `Table` column |
| POS files (updated) | Popup shows the TABLE, table is marked occupied, receipt/KDS show the table |

## B. Install the theme
1. Open `sm-foods-order-theme.xml` in Notepad, find `PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE`, put your `/exec` URL there, save.
2. Blogger → **Theme** → small arrow ▼ next to *Customize* → **Restore** → **Upload** → choose the XML.
3. If Blogger shows an error, send me the exact message (I could not test inside Blogger itself).
4. Run `setupOnlineOrdering` again in Apps Script and redeploy `Code.gs` as a **New version** (adds the `Table` column).

## C. Table QR codes
1. Open `table-qr-generator.html` → type your Blogger address (e.g. `https://smfoods.blogspot.com/`) → tables (`1-12` or `1-8,VIP1`) → Generate → Print / Save PDF.
2. Each QR opens `https://yourblog.blogspot.com/?table=5`. The page then shows "Table 5", hides Delivery/Pickup, and name/phone become optional.
3. Stick the QR on the matching table. (All generated QR codes were decode-tested.)

## D. What the admin sees
Popup: big orange **TABLE 5** banner (+ items, notes, total, payment Pending) → Confirm → order goes to Orders/KDS/print with type **Dine In**. If a table with the same number exists in POS → Tables, it becomes *occupied* automatically; if not, the table number is still printed on the receipt and in the customer name ("Table 5").
Owner switch: sheet `OnlineSettings` → `DineInEnabled` = No to stop table orders.
Limit: max 5 pending orders per table in 15 minutes (spam guard).


---
# UPDATE 3 — bug fix, VIP cards, discounts, admin password, clock

* **Bug "(c.name || '?').charAt is not a function"**: Google Sheets turns a name/phone like `786` into a *number*; the POS then crashed while drawing the customer list. Fixed in two places: values coming from Sheets are converted to text on load, and the list now converts again before using `.charAt`. (Customers/employees.)
* **Opens on Cashier**: the software now starts on the Cashier dashboard (`electron-main.cjs`).
* **Admin password every time**: opening the Admin dashboard (menu, shortcut, link, reload) always shows the password screen. A Cashier/Staff login can no longer open Admin (sessions are now separate per dashboard; the old shared "logged in" flag was the hole).
* **Password not changing – what was wrong**: (1) spaces typed by accident were saved but login ignored spaces, so the new password never matched; (2) the Refund/Delete approval check ignored the changed password and always accepted `1234`; (3) the new password was also being sent in plain text to Google Sheets. All three fixed; the password is now saved, read back and verified.
* **Clock**: live time + date in the top bar of every dashboard.
* **Discount Settings** (Admin → Settings): automatic discount % for every customer; default VIP discount %; option to add VIP on top of the automatic one (otherwise the higher one applies).
* **VIP Cards** (Admin → sidebar "VIP Cards"): create card (name, phone, address, own discount %), number like `VIP-482915`, preview, print on card size, edit, block/unblock, delete, usage + Rs. saved. In Checkout (Admin + Cashier) type the number → name/phone/address fill in and the discount applies; the order and receipt show the VIP card number.
* VIP cards and discount settings are stored on this PC (and in the permanent data folder). If you use a second PC, create cards on the PC where the cashier works.
* New file `pos-extras.js`; `Code.gs` gets a `VipCard` column in Orders (run `setupOnlineOrdering` once more after pasting the new Code.gs).


---
# UPDATE 4 — online orders status dialog, delete approval, VIP card images/print

* **Online orders not showing**: the POS side was tested end-to-end in a real browser (fake Google server): popup, confirm → POS order + KDS + print, reject — all work. So the cause is almost always setup: API key missing/wrong, `Code.gs` not re-deployed as a *New version*, or the deployment is not "Anyone". The POS now tells you exactly which one: click the **"Online orders…" pill (bottom-left)** → status window with URL/key check, last error in plain words, and "Save & Test" (works on Cashier too; Cashier needs the Admin password to change the key). A red message also pops up once if something is wrong.
* **One password for all dashboards**: tested in a real browser — Admin, Cashier and Staff passwords are independent. The likely cause was the old shared "logged in" flag (after logging into Admin, Cashier/Staff opened without asking, which looks like "same password"). That flag is gone; each dashboard has its own session. Rebuild the app from this zip to get it.
* **Cashier deleting an order**: Admin password typed → order is deleted immediately. Left empty → "Send for Admin Approval": a request appears in Admin → Approvals (red number on the sidebar + a popup message). Admin presses Approve → order deleted (restores stock), Reject → nothing. Same request is not sent twice.
* **VIP cards**: preview shows FRONT and BACK. Buttons: Print, Save Front, Save Back, Save Front + Back (one PNG), Copy number. Also a download icon in the card list.
* **VIP card print fixed**: it now prints exactly like receipts (same print window method), on normal page size so it works on A4/laser AND an 80 mm receipt printer; both sides are printed. If your default printer is a thermal printer, choose another printer in the print dialog or use "Save Front + Back" and print the image.
* Online order popup: long item lists are no longer cut off.

---
# UPDATE 5 — Forgot password

* Every login screen (Admin, Cashier, Staff) now has **"Forgot password?"**.
* It asks for the **Creator password**. If it is correct you choose the dashboard (Admin / Cashier / Staff), type the new password twice and it is reset. The old password stops working immediately.
* The Creator password is **not stored as readable text** in the app — only a salted hash. Wrong attempts are limited: 5 wrong → locked 60 s (doubles each time).
* Every reset is logged on this PC (`sm_password_reset_log_v1`).
* Change the creator password later: `node scripts/make-creator-hash.cjs "NewCreatorPassword"` → paste the printed `var CREATOR = {...};` line over the old one in `dashboard-security.js`, then rebuild.
* Honest limit: the hash is inside the app files, so a technical person with the files could try to guess a *weak* creator password offline. Keep it long and do not share the app source.

---
# UPDATE 6 — Admin login OTP (WhatsApp) + graphical Analytics

## Admin login OTP
* Flow: Admin password → **6-digit OTP is sent on WhatsApp** to the same number + TextMeBot key used for the order-delete / approval alerts (Settings → WhatsApp) → type the OTP → dashboard opens.
* OTP is valid 5 minutes, 3 wrong tries, resend every 30 s (max 5 per 10 min). The code is never stored — only a hash, in memory.
* If the message cannot be sent (no internet / WhatsApp service problem) the dialog says so and you can continue with the **Creator password** (same lock-out rules as Forgot password).
* Only the Admin dashboard uses OTP. Cashier and Staff do not.
* Switch it on/off and send a test message: Admin → Settings → **Admin Login OTP (WhatsApp)**. If no WhatsApp number/key is set, login continues without OTP and shows a warning.
* Honest limits: TextMeBot cannot always confirm delivery to the app, so the dialog may say "confirm nahi ho saka" — use Resend or the Creator password. The WhatsApp number and TextMeBot key are stored inside the app's settings (they were already there for the other alerts) — treat the app files as private. OTP protects against someone who only knows/guesses the password; it does not protect against someone who has full control of the PC.

## Analytics (Admin → sidebar "Analytics")
Works **offline** (own SVG charts — no internet library). Period: Today / Yesterday / 7 Days / 30 Days / This Month / Custom. Shows:
KPI cards with ▲▼ change vs the previous period (Net Sales, Orders, Average order, Discounts, Online + Table-QR share, After expenses) · sales trend (hourly for one day, daily otherwise) · busiest hours · week heat-map · category / order-type / payment donuts · where orders come from (POS / Online / Table QR) · top items (Rs. or Qty) · staff performance · VIP savings · sales vs expenses per day. Hover a point/bar for exact numbers. **CSV** export and **Print** buttons.
Rules: cancelled and refunded orders are not counted as sales (same as Reports). The old Reports charts need internet (Chart.js); when offline they now show a button that opens Analytics.

Other small improvements in this update: the "online orders not working" red message no longer appears for shops that never set up online ordering; long online-order item lists are not cut off.
