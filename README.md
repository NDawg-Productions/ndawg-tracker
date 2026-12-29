# Ndawg Tracker

Private, phone-first tracker for meals, Retatrutide shots, and weight. It is a static site. All logs stay in the browser on the device (IndexedDB). Nothing is sent to a server.

This app only records what you log. Targets and dosing are set by you and your prescriber.

Live site: https://ndawg-productions.github.io/ndawg-tracker/

## Run locally

```bash
npm install
npm run dev
```

Open the URL Vite prints. With the GitHub Pages base path, that is usually `http://localhost:5173/ndawg-tracker/`.

For a production build:

```bash
npm run build
npm run preview
```

The build output folder is `site-dist/`. Preview serves it at `http://127.0.0.1:4173/ndawg-tracker/`.

## What it stores

- Daily macros versus editable targets (protein default 130 g; calories, carbs, fat, and fiber start empty)
- Factor Canada meals from `data/factor-meals.json`, plus your own saved foods
- This week's Factor box, including remaining counts
- Weekly Retatrutide shots, with an editable dose schedule (default: shots 1–2 at 2 mg, shot 3 onward at 4 mg)
- Dose calculator inputs (vial mg, water mL, syringe) and an optional current vial
- Weight in lb, with starting weight 385 and goal 305 confirmed on first run

Export, import, and clear-all live in Settings. Import asks for confirmation. Clear all asks twice.

## This week's box

On Meals, tap **This week's box** and multi-select the Factor meals that arrived, with a quantity for each. The same shortcut is on Today. Saved meals appear at the top of **Log a meal** and in a Today strip for 1-tap logging. Logging one meal lowers its remaining count. **New week** clears the box. After 7 days the box is labeled as last week's and stays usable.

## Weekly box import link

A future weekly feed can open the app with a URL fragment. The fragment stays in the browser. It is never sent to a server.

Format:

```text
https://ndawg-productions.github.io/ndawg-tracker/#box=<base64url JSON>
```

The JSON is:

```json
{
  "week": "YYYY-MM-DD",
  "meals": [
    { "id": "<factor meal id from data/factor-meals.json>", "qty": 1 },
    { "name": "...", "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "qty": 1 }
  ]
}
```

On load the app parses the fragment, asks for confirmation (`Add 6 meals to this week's box?`), saves the box on the device, then removes the fragment with `history.replaceState`. A meal `id` that is not in the Factor library is kept, shown by name, and marked **needs macros**. Macros are never guessed. The same happens for a saved box entry whose id is no longer in the catalog.

Meal ids are formed from the exact Factor Canada meal name:

1. Lowercase the name.
2. Remove accents (`Beurre Monté Chicken` becomes `beurre monte chicken`).
3. Drop apostrophes.
4. Write `&` as `and`.
5. Replace any other punctuation or spaces with hyphens.

Examples: `Smoky BBQ Chicken Breast` → `smoky-bbq-chicken-breast`. `Homestyle Chicken & Cavatappi` → `homestyle-chicken-and-cavatappi`. `Beurre Monté Chicken` → `beurre-monte-chicken`. A weekly routine can match a Factor meal name to its id with those steps, then look the id up in `data/factor-meals.json`.

Example payload:

```json
{
  "week": "2027-01-05",
  "meals": [
    { "id": "smoky-bbq-chicken-breast", "qty": 2 },
    { "id": "roasted-garlic-chicken", "qty": 1 },
    { "name": "Custom tray", "calories": 420, "protein": 32, "carbs": 28, "fat": 18, "fiber": 8, "qty": 1 }
  ]
}
```

Print a link from a JSON file:

```bash
node scripts/make-box-link.mjs path/to/box.json
```

The script prints a link for `https://ndawg-productions.github.io/ndawg-tracker/`.

## Dose calculator

The Shot tab has a Calculator. Enter vial mg, bacteriostatic water mL, desired dose (prefilled from the next scheduled shot), and syringe size. It shows concentration, draw volume, U-100 units, whole doses left, and about how many weeks the vial lasts on the titration schedule, with the math written out. It flags a draw larger than the syringe, fewer than 1 dose left, a draw under about 2 units, and blank or non-positive inputs. Double-check mixing and dose with a pharmacist or prescriber. The calculator only does the math.

## Deploy to GitHub Pages

The site is published from `main` by `.github/workflows/deploy.yml`.

1. Push to `main`, or run the workflow manually.
2. The workflow installs dependencies, builds `site-dist/`, and deploys that folder with the official Pages actions.
3. The published URL is `https://ndawg-productions.github.io/ndawg-tracker/`.

Vite `base`, the manifest, the service worker, icons, and `data/factor-meals.json` all use the `/ndawg-tracker/` path.

The GitHub Pages URL is public. Anyone who has the link can open the app shell. Health logs stay on each person's device.

## Alternative: Cloudflare Pages (direct upload)

1. Build the static files:

   ```bash
   npm install
   npm run build
   ```

2. Upload `site-dist/` with Wrangler:

   ```bash
   npx wrangler pages deploy site-dist --project-name ndawg-tracker
   ```

A `pages.dev` link is unlisted, but it is not access-controlled. Anyone who has the URL can open the site. Optional Cloudflare Access can lock the hostname to one email address. Cloudflare's notes for that flow are on the Pages [known issues](https://developers.cloudflare.com/pages/platform/known-issues/) page.

## Factor meal data

Meal macros were copied from Factor Canada recipe pages on factormeals.ca on 2026-12-29, for the weekly menus covering January 2–22, 2027. Canadian recipes can differ from recipes with the same name on other Factor sites, so every number comes from factormeals.ca. The Canadian GLP-1 preference tag is **GLP-1 Balance**. Each meal record stores its factormeals.ca `source` URL and `verified_on` date. If a future meal is added without confirmed numbers, leave the missing macro fields blank and set `unverified: true`. The Meals screen shows those as "needs macros" until they are filled in, then remembers the values on the device.
