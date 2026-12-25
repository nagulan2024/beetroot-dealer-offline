# Beetroot Dealer

Offline accounts software for a beetroot dealer: buying from farmers, selling to buyers, stock and spoilage, expenses, pending money, profit and loss. It runs on the dealer's own computer and needs no internet after the first start. Phones on the same Wi-Fi can use it too.

## Start it

1. Install **Node.js LTS** from https://nodejs.org (one time).
2. Double-click **`start.bat`** on Windows or **`start.command`** on Mac (on Linux run `./start.command`). The first start needs internet once and takes about a minute.
3. The app opens at http://localhost:3200. Keep the black window open while using it.

To use it on phones, the owner turns on **Settings → Use on phones** on the main computer and opens the address shown there.

To look around first, use **Settings → Add sample entries**. Delete them there before real use.

## Pages

| Page | What it does |
| --- | --- |
| Home | New purchase, new sale, payment and expense buttons, today's entries, what is to receive and pay, stock in hand. |
| Business dashboard | A tab each for sales, purchases, income, expenses and (owner) the cash book, with totals, a chart and the latest entries. |
| Purchases / Sales | Register of bills with totals. Open a bill to read it, receive or pay money, print, edit or delete it. |
| Buyers / Farmers | Buyers and farmers, each with a ledger and pending bills. One payment settles pending bills, oldest first. |
| Expenses, Stock, Day book, Reports | Expenses by type, stock with spoilage, any one day, and reports. The owner can save a full report of a period in one Excel file. |
| Cash and bank (owner) | Opening cash, bank accounts and the money now in each. |
| Cash & Capital (owner) | The owner's own money: capital, credits, deposits and money taken out, with a running balance. It is kept apart from the business. |

On computers the pages are in the side menu. On phones the main ones are at the bottom and the rest under More.

A bill needs only a name, weight, rate, and whether it is paid. Bags, less weight, size, vehicle and rate per bag or ton are under **More details**, and so are the weighbridge weights (loaded lorry − empty lorry), slip number and slip photo. **Add charge** puts lines such as loading or commission on a bill; the owner can set usual ones in Settings. Payments are by cash, bank, UPI or cheque and can name a bank account.

**Keyboard**

| Key | What it does |
| --- | --- |
| F8 / F9 | New sale / new purchase |
| F2 / F4 | Payment / expense |
| Enter | Next field, then Save. The bill date is passed over because it is already today; use Tab to reach it. |
| Up and down, Enter | Move in a list and open the row (press Tab to get into the list first) |

Lists and reports export to PDF, Excel and print. PDF files support English letters only; for Tamil names use **Print → Save as PDF**.

**How amounts are worked out**

- Net weight = weight − less weight. Total = net weight × rate, or bags × rate, plus or minus the charges.
- Profit = sold − bought − expenses. Unsold stock counts as bought.
- Cash book balance = opening cash and bank balances + received − paid to farmers − expenses.
- Money received and paid is counted on the day it changed hands, also for older bills.

## Security

| What protects the data | Where in the code |
| --- | --- |
| Passwords are stored only as salted PBKDF2 hashes (600,000 rounds). At least 8 characters; easy ones are refused. | `server/auth.js`, `server/app.js` |
| Five wrong passwords lock that login on that device for 5 minutes. | `server/security.js` |
| Automatic sign-out after 30 minutes without use, unless "keep me signed in" is ticked (30 days). A new password signs out other devices. | `server/auth.js`, `server/app.js` |
| Phones and other computers are refused until the owner turns them on. The first setup works only on the main computer. | `server/security.js`, `server/app.js` |
| Owner and staff logins. The server never sends staff the owner's capital, opening balances or full bank account numbers, and refuses them deleting, logins, activity, backup, restore and settings for staff. | `server/app.js` |
| Activity list: who added, changed or deleted what, and wrong password tries. | `server/db.js`, `server/app.js` |
| Deleting all entries or loading a backup needs the owner's password again. | `server/app.js` |
| Automatic backup can be set up only on the main computer, and it deletes only backup files that it made. | `server/app.js`, `server/backup.js` |
| Browser rules (CSP) that allow only the app's own files, and a check that refuses other websites. | `server/security.js` |

What it cannot do:

- Between phone and computer the app uses plain HTTP, so use it only on your own Wi-Fi with a password.
- The data file and backup files are not encrypted. Protect the computer with its own password, and do not share backups.
- Profit is hidden from staff on screen, but staff can see bills and expenses, so they could work it out.

## Data and backup

All data is in `data/beetroot-dealer.db` on the main computer. It is never uploaded and never committed to git. Use **Settings → Download backup** often and keep the file on a pen drive or phone, or let **Settings → Automatic backup** save one to a folder every day, week, or 2 or 4 weeks while the app is running. The backup file holds all business data, so keep it private.

## For developers

React 19, TypeScript, Tailwind CSS and Vite in front; Node.js 22.13+ with Express 5 and built-in SQLite behind.

```bash
npm install
npm run build      # build the front end into dist/
npm run server     # app + API on http://localhost:3200
npm run dev        # front end with live reload, /api goes to :3200
npm test           # API tests, in-memory database
npm run lint
```

`PORT` (default 3200) and `DB_FILE` can be set as environment variables. 

**Updating a dealer's computer:** download a backup first. With a new ZIP, copy the old `data` folder into the new folder before the first start. With `git pull`, delete the `dist` folder so the start file builds again.
