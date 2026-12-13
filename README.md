# :fouR

The :fouR website, in the :fouR look (black, white, heavy letters; `logo.png` and `favicon.png`).

**The website: https://colon-four.netlify.app/** (Netlify deploys this repository by itself after every push to `main`.)

| Address | What it is | Files |
|---|---|---|
| `/` | The landing page: the logo, big, with white labels on it that link to roadmap, contracts, invoices, about us and contact (an email to colonfour@proton.me) | `index.html` |
| `/roadmap/` (also `/pathway`, `/path`) | The road to the dance meet in 3D, coming towards you, ending at :fouR | `roadmap/`, `config.js` |
| `/contract-signer/` (also `/contracts`) | Upload a contract (PDF), sign it with your finger, send it | `contract-signer/` |
| `/about/` (also `/about-us`) | About us: who we are, our question, until 2028 | `about/index.html` |
| `/admin/` | The admin board (password): people, steps, call times, contracts | `admin/index.html` |
| `/username/tickets` | That person's tickets, straight away, over the blurred roadmap (send it to them) | `roadmap/tickets.js` |
| `/invoices/` (also `/invoice`) | How we handle invoices for our dancers (one sentence for now) | `invoices/index.html` |

The old GitHub address shows "Redirecting you to colon-four.netlify.app/roadmap", counts down 5 seconds and goes
there (`redirect.js`). GitHub Pages must stay switched on for that.

## The contract signer (/contract-signer/)

1. **Upload contract** (a PDF, at most 4.5 MB). It shows below; the bar with the file name folds it away and back.
2. **✍️ Sign**: a window with your name and a white box: sign with your finger (or mouse), **Done**.
3. The signature lands on the signature line. **Tap anywhere on the contract to move it.**
4. **Send**: the signed PDF is stored and **the link is emailed** to you (Web3Forms, like everything else). The signer
   can also download it. Under the signature the PDF gets the name and the date and time, small.

**Where the signature lands**, without you doing anything: the page looks in the PDF for, in this order:
1. **`[sign]`** written in the document: the signature goes exactly there, and covers the tag. *(Most exact: type
   `[sign]` where the signature should go before you make the PDF.)*
2. a signature field made in the PDF;
3. the word **Signature** (or "Sign here", "Signed by"): right after it, on that line;
4. a line of underscores `______`.

When there are several, the **last** one in the document is used (usually the signer's block). Nothing found: the page
asks to tap the spot.

**Name and date, filled in by themselves:** write **`[name]`** on the name line and **`[date]`** on the date line. When
someone signs, the name they typed and today's date are written there (over the tag). Without these tags, the name and
the date and time go small under the signature instead.

**Making a contract that needs no tapping:** type `[sign]`, `[name]` and `[date]` on the signer's lines and make the
text **white** (Word, Google Docs, Pages: font colour white), then save as PDF. The printed contract shows only the empty
lines; the signer still finds the tags. Put them only on the signer's lines, not on yours.

The signed contracts are kept in **Netlify Blobs** (store `contracts`); a link only works with its long random code.
Anyone with the page can upload, so keep the page's address to the people who need it.

# The roadmap (/roadmap/)

## What the page does

- **Several days, one long road:** the road goes through all the steps for the first day and ends that day at its
  date, glowing (e.g. **12 Dec**, with the day's name under it). After it, the same steps again for the next day, up
  to that day's glowing date, and so on. Each card says its day ("Step 3 · 16 Jan"). Everybody is shown on the days
  they are on (ticked on the admin board), so the same person can stand on step 5 of one day and step 1 of the next.
  Things behind the next date show faintly until you pass it. **Tap a date** to see that day: time, place, details,
  who is on it, and **Add to calendar**. Tapping a step makes the page about that step's day (the step windows, the
  calendar pane). A dancer's page opens on their next day still to come; **Next?** and the walkthrough move on to their
  next day once one is done.
  **What carries over and what is per day:** games, food and songs are asked once and count for every day. Free days,
  the video call, agreeing, the contract and tickets are per day.
- **The road in 3D:** the steps stand on a road that runs from the horizon towards you, with who is where
  above every step (videographers have 🎥 after their name). **Next ›**, **‹**, **Play**, or pulling the road down
  moves you along; **tapping a step opens it**: Days opens the calendar with everybody's days, Games the games form,
  and so on.
- **Join** (top right): the username (it must be on the list) and the role, **Dancer** (always on to begin with) or
  **Videographer**.
- **Contract** (before Videographer booked): once a dancer reaches it, **Sign the contract** opens the contract
  signer with your contract (upload it on the admin board) and their name; signing moves them on and you get
  the signed copy by email.


- **The main page is the road**: first the steps the dancer does (days shown, book the video call, games, food
  preference, songs, video call, everybody agreed), then ours (tickets bought, videographer booked); at each stop, the people
  who are there now. What the dancer does moves them on by itself; the video call, tickets and videographer you move
  on the admin board.
  The stop you are at is the big white one (also named in the card at the top); passed stops have a tick.
  No explanations on the page: those are given in the video call.
- **Scrolling pans along the road**: the step in the middle of the screen is full size, the others smaller and fainter,
  and the page settles gently on the nearest step. When the page opens, it pans to the step you are at.
- **The songs** picked to dance to: their album covers peek out at the bottom left, half off the screen, with the
  song and artist under them. With two or more they take turns in front (every 4 seconds). Tap to slide the front
  cover out whole; tap again to tuck it back. **Add a song:** put a square picture in `roadmap/albums/` and a line in
  `ALBUMS` in `config.js`.
- **One step after the other:** after each thing a dancer saves, a small card slides up: a row of dots (their steps,
  filled when done) and **Next?** with the next step (one tap opens it); the next step on the road gets a pulsing
  ring. Few words, never pushy. When only our steps are left (the call itself, tickets, videographer), it says
  **All set for now**. A dancer who comes back with something left to do gets
  the card again.
- **The walkthrough link: https://colon-four.netlify.app/go** (send this to the dancers). It asks for the username
  (or remembers it), skips what is done, and opens each step still to do by itself, each ending with **Next ›**.
  After each one the road pans to where they are now, then the next step opens, until it is our turn. Closing a step
  stops it (the small "Next?" card stays).
- **Songs:** three songs they like to dance to, just the name or a link (all three needed).
- **Tap a step** to see who is there. The dancer's steps (needs their username):
  **Book the video call** (one of the times you set, or they write one; a booked time is greyed for others),
  **Games** (bowling, billiards, darts, or another game), **Food preference** (Max, McDonald's, Burger King, kebab;
  usual order; favourite soda), and **Everybody agreed**: an **I agree** button, once they have had the video call.
  Everyone who agreed is shown on that step with a ✓.
- **The 📅 Days tab** on the right edge slides the side pane in (and out again). In it: December and January, a
  coloured dot on each day somebody is free (one colour per person), and each person's days in words.
- **Anyone can paint days** in the pane: **swipe sideways** across days to paint them, swipe over painted days to
  remove them, or **tap a weekday** (Mon, Tue, ...) for its whole column.
- **Send asks for a username**, and that username is the **code**: it must be in the database. A name that is not is
  refused and nothing is saved. With a name on the list, the days are saved, everyone sees them at once, and "You" on
  the road becomes that username.

## The database (Netlify)

- The people are in the **database**: their username, their days, how many steps they have finished, their games
  and food answers, and their note. The page reads it every time it loads, so everyone always sees the same.
- Every Send is saved in the database **and** emailed to you as a copy (Web3Forms).
- The first time the site runs, the database is filled with the three people that were in the old `data.json`
  (`netlify/shared/tables.mjs`). After that, the database is what counts.
- **Hidden people:** `bisaje_navarrete` is never shown to guests (anyone who has not typed a username) nor to the
  username `navarrete_aiide` (who can log in, added once by `netlify/shared/tables.mjs`): not on the road, the calendar or the agree step. The server leaves them out, so they are
  not in the page at all. Everybody else who typed their username sees them as usual. Change the lists in `HIDDEN` in
  `netlify/functions/road.mjs`.
- People who have not started (no days, step 0) are not shown to others, and their usernames are never sent to
  visitors.

### The admin board (/admin/)

Password: **password** for now. **Change it:** in Netlify, Site configuration → Environment variables → add
`ADMIN_KEY` with a password of your own → Deploys → Trigger deploy. From then on only that works (here and when copying from the old site).

- **Days:** each day of the event: name, date, time, location, details. **+ Add a day** adds one; the road gets a new
  run of steps ending at its date. **Remove the day** deletes what people did for that day (their games, food and songs
  stay); there is always at least one day. "Try it" adds the day to your own calendar.
- **People:** add a dancer or a videographer (they go on the next day to come). On each person's row, **tick the days
  they are on**; next to each ticked day, the step they are on that day (change it to move them). **Edit** changes
  everything: role, games, food, songs, note and their own **contract to sign** (otherwise they sign the one for
  everybody), then for each of their days: free days, video call, agreed, the signed contract (open it, or clear it)
  and tickets. **Remove** takes them off the list.
- **Tickets:** in a person's **Edit**, under the day they are for, upload their tickets (pictures or PDFs, several at
  once; with several days each ticket shows its day), remove one with ×,
  and copy **their tickets link** (`/username/tickets`) to send them. The link opens the roadmap on the Tickets step
  with their name above it and their tickets in a carousel on top (swipe or ‹ ›; PDFs show page by page; **tap a
  ticket for full screen**, double-tap there to zoom in); ✕ closes
  it and the road shows where they are. A signed-in dancer also finds **🎫 Your tickets** on the Tickets step. The first time someone's tickets are opened on a phone,
  they are blurred behind a **View tickets** button; after that first look a card offers to add that ticket's day to their
  calendar.
  Anyone with a person's link can see their tickets, so send it only to them.
- **Contract link:** in a person's **Edit**, copy **their contract link** (`/username/contract`) to send them. It opens
  the roadmap as them, at the start, speeds along the road to the Contract step of their day, opens that step, and
  then opens the contract signer with their contract (the signature, name and date land on their lines by themselves).
  Already signed: it stops on the Contract step with ✓ Signed. Like the tickets link, anyone with it can open it as
  that person, so send it only to them.
- **Active / Inactive:** the switch on each person's row. Inactive = gone from the roadmap (road, calendar, agree
  list) and their username does not work; their video call time is free for others. Everything else they gave is
  kept, so switched on again they are back on the same step (if someone took their call time meanwhile, they book a
  new one).
- **Moving people:** the step dropdown next to each day on a person's row moves them at once. Uploading tickets for a
  day moves them past the Tickets step of that day by itself.
- **Steps:** rename a step or change its picture, **↑ ↓** change the order, **add** a step anywhere (it is one of
  ours: you move people past it), **remove** a step. Steps are the same for every day. Everybody stays on the step they are on.
- **Call times & contract:** the times people can book a video call (a booked time is taken for everybody, on every
  day) and the contract for everybody. After a dancer signs the contract for a day, the Sent window offers **Add to
  calendar** for that day (an iPhone asks "Add to Calendar", Android opens the calendar app;
  `/api/event.ics?id=<day>`) and **Google Calendar**; the Contract step on the roadmap shows the same once signed.

### Moving to another Netlify project

On the **new** site's admin board → Call times & contract → **🚚 Copy everything from the old site**: type the old
site's address and its admin password, press Copy. The new site fetches the people (with everything they gave), the
steps, call times, the days, every contract and every ticket from the old one (the old site needs no new code, it
only has to be online) and **replaces** what is on the new site. Signed-contract links are pointed at the new site.
You can press it again; it simply copies again.

### The organiser's shortcut (secret)

Open the 📅 Days pane and **keep any Sunday pressed for 5 seconds**: it opens the admin board.

## Settings

- `config.js`: `WEB3FORMS_KEY` (where the email copies go), `MONTHS_SHOWN` (the months on the calendar), `HOME_URL`
  and `REDIRECT_SECONDS` (the redirect from the old address), `STEPS` (the steps of the road: picture, name, and the
  questions of the games and food steps), `TITLE`. If the steps move, change `STEP` in
  `netlify/functions/road.mjs` too.
- `netlify/functions/road.mjs`: the function behind `/api` (reads and saves the people).
- `netlify/functions/contract.mjs`: the function behind `/api/contract` (stores and hands out signed contracts).
- `contract-signer/lib/`: the PDF tools (pdf.js to show a PDF, pdf-lib to write the signature in), kept here so the page needs no other website.
- `netlify.toml`: tells Netlify where the page and the function are.

## Testing a change before it goes live (local preview)

```bash
npm install
```

```bash
npm run preview
```

Opens the whole site on http://localhost:8888 with the real function but a **test database** that starts fresh every
time. Nothing touches the live site. Organiser key in the preview: `password`. To see the redirect screen, add `?away=1`
to the address. Signed contracts are kept in memory there too.
