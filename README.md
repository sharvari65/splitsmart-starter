# SplitSmart — starter

The starter app for the **deepEntra Academy · Build & Ship It** course. It's a basic
expense-splitter (one group, a list of expenses, a running total). Over the course you'll
give it an **AI brain** (Hour 3) and a **real database with logins** (Hour 5), then polish
and ship it to your own domain (Hours 7–8).

This is the **"My Group"** app you see on the course slide — the basic version you deploy in
Hour 2, before you add the magic.

<p align="center"><b>SplitSmart · My Group</b><br/>🍽️ Dinner — paid by Aisha — ₹1,800<br/>🚕 Cab — paid by Raj — ₹400<br/><b>Total ₹2,200</b></p>

---

## Hour 2 — get it on your laptop & ship it

### 1. Fork this repo
Click **Fork** (top-right) → you get your own copy under your GitHub account.

### 2. Clone your fork and open it
Ask your AI assistant: *"Clone my fork and open it in VS Code."* Or, in a terminal:

```bash
git clone https://github.com/<your-username>/splitsmart-starter.git
cd splitsmart-starter
```

### 3. Install the app's parts
```bash
npm install
```

### 4. Run it
```bash
npm run dev
```
Open **http://localhost:3000** — SplitSmart is alive on your laptop. 🎉

### 5. Make one tiny change
Ask your AI: *"Change the title to 'Raj's SplitSmart' and keep the button deepEntra blue."*
Save → the browser updates instantly. Then snapshot it:

```bash
git add -A
git commit -m "My first change"
git push
```

### 6. Put it on the internet — Vercel 🚀

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/maheshbaxi/splitsmart-starter)

- Import your fork into **[Vercel](https://vercel.com/new)** (it finds your GitHub repo).
- Click **Deploy** → ~1 minute → you get a live `…vercel.app` link. Open it on your phone and
  text it to a friend.
- From now on, **every `git push` redeploys your live site automatically.**

> 🔒 **Keep your API keys private** — never paste them into a screenshot, a commit, or a shared
> doc. Secrets go in Vercel's **Environment Variables** (and in `.env.local` locally, which is
> git-ignored). See `.env.example`.

---

## What's inside

| | |
| --- | --- |
| **Framework** | [Next.js](https://nextjs.org) (App Router) + React |
| **The app** | `app/page.js` — the whole SplitSmart UI (one file to start) |
| **Styles** | `app/globals.css` + inline styles (deepEntra blue) |
| **Data** | Supabase Auth for accounts and Postgres for profiles and expenses |

## Scripts
```bash
npm run dev     # local dev → http://localhost:3000
npm run build   # production build
npm run start   # run the production build
```

## User registration

Run [`supabase/schema.sql`](./supabase/schema.sql) in your Supabase project's SQL Editor. If
you already ran an earlier version, run the updated file again to create or refresh the
profiles table, its validation constraints, and the signup trigger.
For group expenses, also run [`supabase/schema_hour6.sql`](./supabase/schema_hour6.sql) after
`schema.sql`. If you rerun `schema.sql`, rerun `schema_hour6.sql` afterward to restore the
group-scoped expense permissions. The latest `schema_hour6.sql` also installs the secure
`create_group` function, which creates the group and adds its creator as the first member in
one operation. The latest version also lets the group creator remove members or delete the
group; these admin-only actions are enforced by database functions.

Signup requires a first and last name, a 10-digit Indian mobile number, email, and password.
The phone field displays the `+91` country code and accepts digits only. Supabase Auth stores
the name and `+91`-prefixed number as signup metadata. A database trigger copies those values
into `public.profiles` when the account is created; rerunning the updated schema also backfills
existing accounts with a valid display name. Phone numbers remain required during signup, but
legacy profiles without one can still be displayed. Database constraints validate names and
any stored phone number. Row-level security limits profile access to the owner and shared
group members. Group members can read names for expense attribution; mobile numbers are not
granted to app users.

The group creator is the group admin. Admins can remove other members or delete the group from
the Members tab; deleting a group also deletes its expenses. Rerun `supabase/schema_hour6.sql`
to install the protected admin operations.

## Group invitations

Select a group and choose **Share invite** to send a referral message containing a join link.
Recipients who open the link are added to the group after signing in or creating an account.
If email confirmation is enabled, the invite link is preserved through confirmation. In Supabase
Authentication → URL Configuration, allow your app URL as a redirect URL.

## Expense management

Add expenses from the chat composer at the bottom of the group screen. Include the amount and,
optionally, a category in the message (for example, `Food: Dinner 1200` or `Travel cab 450`).
Supported categories are Travel, Food, Entertainment, Stationery, and Other. Clear transport
expenses such as bus, cab, and train fares are categorized as Travel; other uncategorized
expenses are filed under Other. On the Home tab, use **Search by category** to filter expenses.

Choose the group members who share the expense. The selected members split it equally, with
any leftover paise assigned one at a time in member-list order. The top summary shows total
spending and the selected member's share. Expense messages show each member's allocation.
Rerun `supabase/schema.sql` and then `supabase/schema_hour6.sql` to add
split storage and allow members to view the group's member list. Expense cards also show the
category, contributor's profile name, and creation date/time. Only the user who added an
expense can edit or delete it; Supabase row-level security enforces this for group members,
not just the controls in the app.

---

Made for **deepEntra Academy** · [academy.deepentra.ai](https://academy.deepentra.ai)
