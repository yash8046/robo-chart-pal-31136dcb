# Admin panel audit

All 22 pages under `/admin`, checked one by one in December 2026: function, access, look, phone width, light and dark. How the panel is built: [ARCHITECTURE.md](ARCHITECTURE.md#admin).

> **The pages are not live yet.** Their database and function part is live on the own project only. They work together with migration `20261223110000_admin_repairs.sql` and the new `admin-*` functions. Release order: database, functions, app. See [PROJECT_AUDIT_REPORT.md](PROJECT_AUDIT_REPORT.md#release-order).

- [How it was checked](#how-it-was-checked) · [Changes on every page](#changes-on-every-page)
- [Overview](#overview) · [Product](#product) · [Revenue](#revenue) · [Operations](#operations)
- [Server side](#server-side) · [Remaining points](#remaining-points)

## How it was checked

| Check | How | Result |
|---|---|---|
| Behaviour | Code of page, database function and edge function read together, compared with the live structure | Findings below |
| Rendering | All 22 pages in the browser at 1280px, light and dark, with prepared test data | No crash, no cut-off content, no button without a name, contrast fine |
| Loading, empty, error | Answers withheld or failing | Each page shows its own state and a retry |
| Database part | Migration on a throwaway Postgres with the live definitions, applied twice | All checks passed |
| **Not checked** | A real staff account saving changes in production | Open |

## Changes on every page

| Problem | Now |
|---|---|
| If the roles could not be loaded, staff read "Admin access required" | Error with retry |
| The menu showed pages that the server refuses | Menu, routes and server use the same roles |
| "Saved" was shown although the database had refused the change | 0 changed rows count as a failure (`src/lib/adminRequests.ts`) |
| Browser pop-ups for confirmation; Cancel sometimes went ahead | One confirmation dialog (`useConfirm`), with a reason or typed text where it matters |
| Errors hidden, 0 shown while loading | `AdminError`, dash for unknown values |
| Slow answers replaced newer ones | Late answers are ignored |
| Six different headers and paddings, lines invisible in the light theme | `AdminPageHeader`, tokens instead of fixed colours |
| Plan keys such as `starter_plus` | Plan names |
| Pages kept polling in the background | Polling stops when the tab is hidden |

The visual identity (cards, colours, side menu) is unchanged.

## Overview

### Dashboard — `/admin` · all staff

- **Found:** a card called "AI Insight" that was not AI and said "All systems healthy" before anything had loaded; fixed "Live" label; order errors read from a field the server never sent; renewals missing from revenue.
- **Changed:** the card lists real warnings only; order errors and renewals come from the server; revenue only for roles that may see it.

### Analytics — `/admin/analytics` · admin, analyst

- **Found:** age groups were sent but not shown; empty values looked like 0.
- **Changed:** age groups added; dash for missing values; correct day limits for India.

### Statistics — `/admin/statistics` · admin, analyst

- **Found:** revenue counted the number of credits as rupees and left out renewals, so it did not match the dashboard; failed leaderboards said "No trades yet"; rows could not be used by keyboard.
- **Changed:** same revenue rule as the dashboard; real error states; rows are buttons; waiting orders are labelled.

### Users — `/admin/users` · admin, moderator, support

- **Found:** 5,000 users were downloaded to count plans; the plan filter looked at the first 1,000 only; an unknown age was shown as 18; success messages were raw data; suspending had no confirmation; the balance text named a wrong amount.
- **Changed:** search, filter and counts on the server; sections by role; suspending, plan change, balance reset and deletion ask first; deletion needs the typed address; a warning appears when a person still pays through a store.

## Product

### Feature flags — `/admin/flags` · admin

- **Found:** no warning before switching off a feature for everybody; a slider for gradual rollout that no code reads; no check of the key.
- **Changed:** the confirmation says what users will notice; slider removed; key and values are checked; a flag that no code reads (`experimental_ui`) is marked "Not used" and cannot be switched. Several switches now work on the server too, see [AGENTS.md](../AGENTS.md#business-rules).

### F&O controls — `/admin/fno` · admin

- **Found:** numbers were saved unchecked; holidays were removed with one click.
- **Changed:** limits are checked; contracts can be searched and show "Due for a check" when their review date has passed; removing a holiday asks first.

### AI usage — `/admin/ai` · admin, analyst

- **Found:** quick changes of the period mixed up the numbers.
- **Changed:** only the latest answer counts; error and empty states.

### AI models — `/admin/ai-models` · super admin

- **Found:** the page offered a choice of models that the server ignores by rule.
- **Changed:** read-only page that shows the fixed model and says where it is defined.

### Experiments — `/admin/experiments` · admin

- **Found:** editing erased start and end; 0% traffic became 100%; failed results loaded forever; exposure tracking crashed.
- **Changed:** dates kept, 0% possible, errors shown, saved versions cannot be renamed, tracking repaired.
- **Remaining:** no part of the app uses an experiment yet.

### App updates — `/admin/updates` · admin

- **Found:** each edit moved the activation time by 5½ hours; scheduling a release switched the current one off at once; a forced update had no warning.
- **Changed:** correct local time; the current release stays active until the new one starts; store address is checked; confirmation for forced updates.

## Revenue

### Revenue — `/admin/revenue` · admin, analyst

- **Found:** income of Apple and the website was counted as Google; the label for test income was wrong when it was included; failed parts were invisible.
- **Changed:** split by store; clear labels; test purchases separate; amounts are no longer cut off.

### Credits — `/admin/credits` · admin, grants only super admin

- **Found:** **the search never found anybody**, because the answer had another shape than expected; "Active users" were users with a balance.
- **Changed:** search works; correct label; plan names; giving and taking credits has its own form with a reason for the audit log.

### Regional prices — `/admin/pricing` · admin

- **Found:** the page called itself the source of prices, but stores and Razorpay decide what is charged; no check of the amounts.
- **Changed:** a notice says that only displayed prices change; amounts are checked; currency is read-only; credit packs and sales by country added.

### Ads — `/admin/ads` · admin

- **Found:** **each staff device copied its own ad settings to all users in the background;** sliders went live while being moved; test mode gave rewards to everyone without a warning.
- **Changed:** a draft with one Save button; a warning if someone else saved in the meantime; confirmation for risky switches.

### Promos — `/admin/promos` · admin

- **Found:** saving while typing; chosen people shown as "Unknown user"; a promo could target nobody or end before it started.
- **Changed:** one editor with Save; names are shown; targeting and dates are checked.

## Operations

### Broadcasts — `/admin/notifications` · admin, support; sending only super admin

- **Found:** **every push after the first one was silently skipped,** because all messages had the same internal key; no confirmation before writing to all users.
- **Changed:** own key for each message; confirmation with the expected reach; a failed push can be repeated and reaches only those who missed it.

### Notification schedules — `/admin/notification-schedules` · super admin

- **Found:** hours were shown in Indian time but days in UTC; schedules with several minutes or intervals were changed without notice when saved.
- **Changed:** correct conversion including the day; schedules the form cannot represent are read-only. Tested in `src/test/adminSchedules.test.ts`.

### Security — `/admin/security` · admin, moderator, support

- **Found:** the log filter needed an exact name and searched on every key; nothing beyond 200 entries; cancelling the reason still closed the report.
- **Changed:** list of real actions; paging; resolve and dismiss are separate; margin changes are readable; accounts can be restored here.

### Account deletions — `/admin/deletions` · admin, moderator, support

- **Found:** the button to keep an account looked like deleting; a failed action looked successful.
- **Changed:** "Keep account" with a reason; tabs Waiting and Stopped. Finished deletions are in the audit log, because the request disappears with the account.

### System health — `/admin/health` · admin

- **Found:** "Operational" before anything was loaded; AI totals stopped at 1,000 rows; "active" meant the last sign-in; no sign when orders were no longer being filled.
- **Changed:** unknown until loaded; correct totals; order job has its own warning.

### API keys — `/admin/api-keys` · super admin

- **Found:** all secrets were sent to the browser when the page opened; half of the listed keys were read by nothing; the AI check tested another path than the app uses.
- **Changed:** a secret is loaded one at a time after a confirmation; only keys in use; server-only secrets are shown as Set or Missing; https is required; the check uses the same address and key as the features.

### Order diagnostics — `/admin/diagnostics` · admin

- **Found:** raw data under the title "Temporary".
- **Changed:** waiting orders, last runs and errors as readable lists.

## Server side

| Function | Changed |
|---|---|
| `admin-reset-password` | The recovery email is really sent now (before, only a link was created); staff accounts can be reset by a super admin only; entry in the audit log |
| `admin-user-ban` | Uses the permission `users.ban`; end date must be in the future |
| `admin-user-delete`, `purge-account-deletions` | Cancel a website subscription first, clear all personal tables, stop on an error; payment records stay |
| `admin-api-health` | Returns no keys and no provider data |
| `admin-api-settings-env` | Short secrets are fully hidden |
| Database | Rights of staff functions corrected, audit log written by the server, statistics corrected, plan filter and waiting orders added |

All `admin-*` functions share `serveAdmin` in `_shared/auth/adminCaller.ts`.

## Remaining points

| Point | Suggestion |
|---|---|
| No second approval for large actions such as credits or broadcasts | Consider it when more people get access |
| Two-step sign-in is not required for staff | Enable it for staff accounts in Supabase Auth |
| Leaderboards and user details count short positions like holdings | Fixed in migration `20261224140000`: live on the own project, open on Lovable Cloud |
| A duplicated purchase claimed later still counts as revenue | Check by hand; production records were not changed |
| Older staff app versions do not know the new functions | Update the app of staff first |
