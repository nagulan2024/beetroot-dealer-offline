# Beetroot Dealer

Offline accounts software for a beetroot dealer: buying from farmers, selling to buyers, stock and spoilage, expenses, pending money, profit and loss. It runs on the dealer's own computer and needs no internet after the first start. Phones on the same Wi-Fi can use it too.

## Start it

1. Install **Node.js LTS** from https://nodejs.org (one time).
2. Double-click **`start.bat`** on Windows or **`start.command`** on Mac (on Linux run `./start.command`). The first start needs internet once and takes about a minute.
3. The app opens at http://localhost:3200. Keep the black window open while using it.

On a phone, open the address shown in **Settings → Use on phones**.

To look around first, use **Settings → Add sample entries**. Delete them there before real use.

## Pages

| Page | What it does |
| --- | --- |
| Day book | One day on one page: bought, sold, expenses, money in and out, stock, profit. Step back to any day. Six-month chart and biggest pending amounts below. |
| Buying / Selling | Bills with size (mixed, big, medium, small), bags, weight, less weight, rate per kg, bag or ton. Net weight, total and pending are worked out. Pay or receive later. Print or PDF bill. |
| Expenses | Lorry, labour, bags and packing, market fee, other. |
| Stock | Beetroot in hand = bought + added − sold − spoiled. Spoiled weight and selling price by size. |
| People | Farmers and buyers, with pending bills and a running account for each. |
| Reports | Daily, monthly, sales income, buyers who owe, farmers to pay, profit and loss. |
| Settings | Business details, phone address, backup, logins, password. |

Lists and reports export to PDF, Excel and print. PDF files support English letters only; for Tamil names use **Print → Save as PDF**.

**How amounts are worked out**

- Net weight = weight − less weight. Total = net weight × rate, or bags × rate.
- Profit = sold − bought − expenses. Unsold stock counts as bought.
- Money received and paid is counted on the day it changed hands, also for older bills.

**Logins.** Owner can do everything. Staff can add and change entries. The server refuses deleting, user management, business details, backup and restore for staff. Profit is hidden from staff on screen, but staff can see bills and expenses, so they could work it out.

## Data and backup

All data is in `data/beetroot-dealer.db` on the main computer. It is never uploaded and never committed to git. Use **Settings → Download backup** often and keep the file on a pen drive or phone. The backup file holds all business data, so keep it private.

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

`PORT` (default 3200) and `DB_FILE` can be set as environment variables. After pulling new code on the dealer's computer, delete the `dist` folder so the start file builds again.
