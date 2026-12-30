# Task 3: Data Import and Front-Desk Day Sheet

This program reads the desk register, cleans it, saves it in SQLite and shows a day sheet for one venue and date.
You need Node.js 22.13 or newer and nothing else to install.
Start it with `npm run import -- data/register-sample.csv --fresh`, then `npm run demo`, and open http://localhost:3000/desk.html.
Venues are written as VN, RAU and PL, and dates as YYYY-MM-DD.
Of the 42 rows, 28 are clean, 12 could not be read and 2 are cancelled.
The unread rows and their reasons are in [docs/unread-rows.csv](docs/unread-rows.csv).
The clean rows give 30 imported one-hour slots; the other slots are duplicates, clashes, past or closed times, as listed in `output/register-sample-report.csv`.
Running the import a second time adds no rows.

## Day sheet (Vijay Nagar, Saturday 19 December 2026)

![Day sheet](docs/screenshot-daysheet.png)

The sheet also shows website bookings. Check-in and desk payments belong to the optional full task and are not built.
