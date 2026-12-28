<p align="center">
  <img src="src/pamela/static/pamela.svg" alt="Pamela logo: a sun hat whose crown is a rising sun and whose brim is a leaf" width="128">
</p>

# pamela

Personal physical activity and macro tracker app.

A small local web app: a FastAPI backend with SQLite storage and a framework-free
HTML/CSS/JS frontend (no build step, no npm). It's made for desktop browsers
(Firefox and Chromium), with the window at full width (1920px) or half width (~960px).

## Quick start

Pamela runs on your own computer, from a copy of this repository. You need Git and Python
3.10 or newer.

### Windows

No WSL, Docker or `make` needed.

1. **Install Git and Python**, once (skip this if you have them). Open **PowerShell** and run:

   ```powershell
   winget install Git.Git Python.Python.3.13
   ```

2. **Get Pamela.** Close PowerShell and open it again. It starts in your user folder, a good
   place for Pamela (avoid *Documents* if OneDrive syncs it). Run:

   ```powershell
   git clone https://github.com/trOOnies/pamela.git
   ```

3. **Start it.** In the new `pamela` folder, double-click **`Start Pamela.bat`**. The first time
   it installs Pamela (a minute or so). Then Pamela opens in your browser.

Leave the black window open while you use Pamela: **Exit**, at the top right of the app, stops
Pamela and closes the window. Closing the window instead loses nothing you've logged, but skips
that day's backup.

- **Next time**, just double-click `Start Pamela.bat`. For a shortcut on the desktop,
  right-click it and pick *Send to* > *Desktop (create shortcut)*.
- **To update**, close Pamela and double-click **`Update Pamela.bat`**.
- **If another program uses its port**, `Start Pamela.bat` says so: start it from PowerShell, in
  the `pamela` folder, with `& '.\Start Pamela.bat' --port 8001`.
- **To look around with demo data** before logging your own, run
  `.venv\Scripts\python -m pamela.seed` in the `pamela` folder, after the first start.
- **Your data** is in the `local` and `info` folders inside `pamela`. Updates don't touch them,
  but **deleting the `pamela` folder deletes your data**: download a backup from
  *Settings › Global* now and then.

### Linux (and WSL)

You need [uv](https://docs.astral.sh/uv/). It installs the right Python for you.

```bash
make install        # uv sync
make serve          # http://127.0.0.1:8000 (auto-reloads on code changes)
```

Or without `make`: `uv run pamela` (options: `--open` to open it in the browser, `--reload`,
`--host`, `--port`).

To look around before logging real data, run `make seed` first: it fills an empty
database with about two months of mock foods, meals, activities and check-ins
(`uv run python -m pamela.seed --days N` for a different length). It refuses to touch a database
that already has data; delete `local/pamela.sqlite3` to go back to an empty one.

### Both on the same computer

A copy on Windows and one in WSL each have **their own data**. To move it from one to the other,
close both with *Exit*, then copy `local/pamela.sqlite3` and `info/config.toml` across, replacing
the ones there. Don't make both use the same database file: SQLite can't share it safely between
Windows and WSL.

Windows also sees what runs in WSL: if the WSL copy is already running on the same port,
`Start Pamela.bat` opens that one. Use another port to run both at once.

### Closing it

To close Pamela, press **Exit** (top right) in the app: it waits for pending saves,
folds the SQLite WAL back into `local/pamela.sqlite3` and stops the server, reloader
included. Ctrl+C in the terminal still works too. Closing the browser tab saves what's still
being typed (a note, steps…), and asks first while a meal draft or a new cart isn't saved yet.

## Features

- **Day**: log food from your catalog (type to search, `↑`/`↓`, `Enter`, type the amount, `Enter`)
  or use *Quick add* to enter the macros directly. Click an amount to edit it, or the pencil to change a logged food or meal as it was logged (nothing changes until *Update*).
  On a past day, *↻ today* on a meal logs its foods again today at the same amounts (what was
  eaten from a meal in stock is left out). Log activities;
  if you leave kcal empty, it's estimated from the activity's MET value and your body weight.
  The summary shows kcal and macros against your targets, plus burned and net kcal.
  Burned kcal and active time include the day's steps (as easy walking, ~100 steps a minute
  at 3.5 MET), minus the steps that logged on-foot activities already account for (their
  type's steps per minute x minutes), so a logged walk isn't counted twice. History does the same.
  Meals named Breakfast, Lunch, Dinner and Snack show 🌅 ☀️ 🌙 🍪.
  Foods with a serving or package size offer quick portions (*1 serving*, *½ pack*…), and a
  food in stock offers *All that's left*. Logging more of a food than is left in stock (on its
  own or in a meal, where each food also offers *All that's left*) shows an amber warning and asks first; it's still allowed, since
  the stock isn't always up to date.
  *Meal* mode loads a meal as an editable draft that is only logged when you
  press *Log*; the log then shows it as one group (its foods under it, foldable) that can be
  deleted whole. Or press *🍱 Keep in stock* to keep what you made for later, as so many
  servings (in a Fridge sector, with an optional expiry date): a homemade one takes its foods
  from the stock right then, one that isn't (takeaway, leftovers) takes nothing. Meals in stock
  come first in the same picker; eating some of one logs its servings (each food's share)
  without taking anything more from the stock. The *Check-in* card holds daily steps, sleep, body weight (kg), body fat (%)
  and mood (with feelings), plus any ailments (from food, activity or the weather: diarrhea,
  sore muscles, shivers…); *Notes* holds a few optional words on how the day went.
  Calorie estimates for activities use the latest weight logged on or before that day.
  Activity types are grouped by category, recently used first.
  The top bar shows the weekday and the date (always `YYYY-MM-DD`); *Today* is highlighted
  and disabled on today, and future days can't be opened or logged (the API refuses them too).
  On today, at most two warnings sit on top: a red one naming the foods in stock close to
  (or past) the expiry date entered for them, and an orange one naming those expected to be,
  when no date was entered, from how long the food usually lasts. Close means the last third
  of the time between buying it and that date, or the last quarter from two weeks up.
  *Ignore for today* hides a warning until the next day.
  Keys `[` / `]` move to the previous or next day. Left open past midnight, the Day tab moves
  on to the new day by itself (a day opened by its date stays where it is).
- **Foods**: catalog of foods with macros per *N* units (e.g. per 100 g, per 1 slice),
  optional serving and package sizes, how long it usually lasts once bought (days, weeks,
  months or years), and diet tags (vegetarian, vegan, kosher, lactose-free,
  peanut-free, TACC-free). Type or scan a barcode (EAN) and press *Look up*: it's searched in
  the catalog, then on [Open Food Facts](https://world.openfoodfacts.org) (only the barcode is
  sent), and the form is filled in for you to review. Foods are saved with their barcode.
  Foods you log often are listed first. Editing a food updates every log entry of it, on
  any day; deleting a food leaves its entries with their last values.
- **Stock** menu (*Fridge*, *Stock* and *Carts* tabs): your groceries. *Carts* holds what
  you bought, one cart per trip to the shops; *Stock* shows what's left (*In stock*), what
  ran out and what was taken out, with the tiles on top. A cart has a day,
  an optional store, and per food the amount or number of packs, an optional expiry date and
  price. A cart can also hold other items that aren't food (name, amount, unit, price):
  they only count towards its total, never in Foods or the stock. A discount (an amount
  or a %) comes off the subtotal, and an optional delivery fee is added after it, so the
  total matches the receipt. A cart can be marked as a gift: then it has no prices, discount
  or delivery fee, and costs nothing. Carts can be edited (day, store, discount, delivery fee, items
  added, changed or removed) or deleted.
  Logging a catalog food in the Day tab takes it out of the stock, soonest expiry first;
  editing or deleting the entry (or clearing the day) puts it back. A cart entered late
  also covers what was logged since its day. Mark an item (or part of it) as *Expired* to
  take it out, with an undo. Expiry dates turn amber three days ahead and red once past;
  *Ran out* lists finished foods with *Buy again*, and tiles sum up what's expiring, what was
  spent and what was thrown out in the last 30 days. *In stock* shows where each food is in
  Fridge. Foods past their date get a red warning on top of Stock and Fridge, linking to
  their row in *In stock*.
  *Meals in stock* (on top of Stock) lists the meals you made and kept for later, with the
  servings left, when they were made, where they are and when they expire: eat one (opens the
  Day tab), edit it (name, servings, sector, expiry), throw out some or all of what's left (with an undo), or
  delete one made by mistake, which puts its foods back.
- **Fridge**: sectors that mirror where you keep food at home (shelves, door, freezer
  drawers, pantry…), in your own order. Put each food in stock in a sector, all of it or
  part: a food can be split over several sectors, each with its share. New purchases land in
  *Not in a sector* until you put them away. What's eaten comes out of the sectors in your
  order, and deleting (or shrinking) that entry puts it back where it came from; what's thrown
  out comes from *Not in a sector* first, then the newest shares. A food that runs out leaves
  its sectors. Tick foods as you check them against the real fridge (ticks are kept in the
  browser until *Start a new check*, and a tick goes by itself once the amount there changes).
  Meals in stock sit in a sector (or none) too, and move whole. 🗑️ next to a food (or a meal)
  throws out some of what's in that sector, or says someone else ate it, with the same dialog
  as *Take out* in Stock: it leaves that sector, and the carts used first (soonest expiry, then
  oldest).
  The form for new sectors is at the bottom.
- **Meals**: fixed mixes of catalog foods (or *☆ save* a meal from the Day tab),
  each with an optional recipe as free text. Each meal says whether your stock holds enough of
  every food, and what's missing and how much; *+ Buy missing* puts that in the cart, and
  *Only what I can make now* filters the list.
- **History**: daily kcal, protein, steps and sleep charts against your targets, body weight
  and body fat line charts, vitamin B12 / vitamin D and caffeine charts (summed from the logged
  foods that have a value), averages, and a per-day table with mood, ailments and notes (click a day
  to open it). Each chart has its own color.
- **Settings** menu (*Targets* tab, with exercise types and reminders too, and *Global*, with
  the profile, weight references, *Your data* and the Danger Zone): your profile (gender, default *Prefer not to say*, height in cm, used
  for BMI, and an optional date of birth, for your age), daily targets (kcal, macros, steps, sleep, vitamin B12, vitamin D and a caffeine limit; the
  last three start at 4 µg, 15 µg and 400 mg, or 5.7 mg per kg under 70 kg), each either one value for all
  history or custom periods ("from this date on"), so past days keep the target they had.
  Going back to a single value resets the periods after a confirmation. Targets are positive
  whole numbers; sleep is at most 24 h. Also the exercise types (about 75 built in, with MET
  values and, for those done on foot, steps per minute), editable.
- **API**: opens the interactive API docs (`/docs`) in a new browser tab.
- **Help**: how each tab works, keyboard shortcuts, and your current settings from
  `info/config.toml` (targets and meals), and a note that Pamela gives no health advice,
  one page per section (all at `#/help`), with a contents list and previous / next buttons.
  Press `?` to open it.

## Folders

| Folder   | What it holds | In git? |
|----------|---------------|---------|
| `local/` | `pamela.sqlite3`, the database (created on first run), and `backups/` | no |
| `info/`  | `config.toml`, settings you edit by hand (created from a template on first run) | no |
| `src/pamela/` | the app: `api.py` (routes), `db.py` (schema + migrations), `config.py`, `static/` (frontend) | yes |

You can point them somewhere else with the `PAMELA_LOCAL_DIR` / `PAMELA_INFO_DIR` env vars.

### Backups and exports

*Settings › Global › Your data* downloads a backup (the whole database, one file) and the food
log or the daily history as CSV files. Pamela also keeps copies in `local/backups/`: one per day
for the last 14 days (`pamela-YYYY-MM-DD.sqlite3`, written when it closes) and one right before
the Danger Zone deletes anything (`before-delete-…`, the last 5). To go back to a copy, close
Pamela and put it in place of `local/pamela.sqlite3`.

### Security

Pamela has no login, so it only takes requests from you, on this computer:

- It only answers to this computer's own names (`localhost`, `127.0.0.1`, `::1`) and the
  address given with `--host`. That blocks DNS rebinding, where another website points its
  own name at your computer to read your data. To open Pamela from another device (with
  `--host 0.0.0.0`), list the names or addresses you'll use in `PAMELA_ALLOWED_HOSTS`
  (comma-separated), e.g. `PAMELA_ALLOWED_HOSTS=192.168.1.20 pamela --host 0.0.0.0`.
- Requests that other websites make your browser send (forms, images, scripts) are refused;
  a plain link to Pamela still opens it. *Exit* is a POST, so no link can close Pamela.
- Its pages only run Pamela's own scripts (a Content-Security-Policy) and can't be shown
  inside another site's frame.

### `info/config.toml`

Holds the meal names and a fallback body weight, used for calorie estimates until you log
a weigh-in. Daily targets and
activity types used to live here; they are now in the database (Settings tab). An old
`[targets]` table or `[[activity_types]]` list is imported once on the first start after
upgrading and ignored afterwards, so you can delete them.
Changes are picked up without restarting: switch back to the browser tab and the page
reloads them. If the file has a mistake, a red banner shows what's wrong. The template is
`src/pamela/defaults/config.toml`.

These settings will gradually move into the app. When one does, it moves out of `info/`
and into the database.

## Development

```bash
make test     # pytest with coverage
make lint     # ruff check --fix
make format   # ruff format
make check    # all of the above, without modifying files
```

GitHub Actions runs them on Linux and Windows, with Python 3.10 and 3.13
(`.github/workflows/tests.yml`). The `.bat` files are checked out with Windows line endings,
which `cmd` needs, whatever the system (`.gitattributes`).

- **API**: the JSON API is under `/api`; interactive docs are at `/docs`.
- **Schema changes**: append a new SQL script to `MIGRATIONS` in `src/pamela/db.py`.
  Never edit one that has already shipped. `PRAGMA user_version` tracks which migrations
  have run.
- **Frontend**: the frontend is three files in `src/pamela/static/`. Edit them and reload
  the page.

## License

Pamela is free software under the [GNU General Public License v3.0](LICENSE) or any later version.
