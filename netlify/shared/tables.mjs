/**
 * netlify/shared/tables.mjs
 * -----------------------------------------------------------------------
 * The DATABASE table, and the people it starts with.
 *   road_people: one row per person: who (the username in small letters = the code), name (the username as shown),
 *                done (how many steps of the road they finished), days (their free days, as JSON text),
 *                food / games / call / songs (their answers to those steps, as JSON text; call = the video call time they booked),
 *                agreed (they pressed "I agree"), note (what they wrote with their days),
 *                role ('dancer' or 'videographer', chosen when they join), contract (the link to the contract they signed)
 *   road_settings: settings saved in the organiser's window, e.g. call_times (the times to book a video call)
 *   road_part  : one row per person per day (several days): their step, free days, call, agreed, signed contract
 *   road_meta  : which one-time jobs already ran (the first fill)
 * Not a function itself: it is outside netlify/functions, and Netlify bundles it into the function that imports it.
 * -----------------------------------------------------------------------
 */

// The steps the road starts with (the admin board adds and removes steps after that; they are kept in road_settings).
// kind = what the step is: the dancer's own steps (days, call, games, food, songs, agree, contract) move them on by
// themselves; any other kind (videoCall, tickets, videographer, custom) you move them past on the admin board.
export const FIRST_STEPS = [
  { kind: 'days', icon: '📅', title: 'Days shown' },
  { kind: 'call', icon: '🗓️', title: 'Book the video call' },
  { kind: 'games', icon: '🎳', title: 'Games' },
  { kind: 'food', icon: '🍔', title: 'Food preference' },
  { kind: 'songs', icon: '🎵', title: 'Songs' },
  { kind: 'videoCall', icon: '📞', title: 'Video call' },
  { kind: 'agree', icon: '🤝', title: 'Everybody agreed' },
  { kind: 'tickets', icon: '🎫', title: 'Tickets bought' },
  { kind: 'contract', icon: '✍️', title: 'Contract' },
  { kind: 'videographer', icon: '🎥', title: 'Videographer booked' },
];

// The people the database starts with (what was in data.json). They are put in ONCE, the first time the site runs
// with an empty database. After that, change people in the organiser's window on the page, not here.
const FIRST_PEOPLE = [
  { name: 'amelicgr', done: 1, days: ['2026-12-20', '2026-12-21', '2026-12-22', '2027-01-09', '2027-01-10', '2027-01-16', '2027-01-17', '2027-01-24', '2027-01-30', '2027-01-31'] },
  { name: 'bisaje_navarrete', done: 1, days: ['2026-12-11', '2026-12-12', '2026-12-13', '2027-01-15', '2027-01-16', '2027-01-17'] },
  { name: 'maawan_', done: 1, days: ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-20', '2026-12-21', '2026-12-22', '2027-01-15', '2027-01-16', '2027-01-17'] },
];

/** Runs a db.sql query and always returns an array of rows. */
export async function run(query) {
  const res = typeof query.execute === 'function' ? await query.execute() : await query;
  return Array.isArray(res) ? res : res?.rows ?? [];
}

/** Creates the tables (and does the first fill). Returns a function to call before each request. */
export function tables(db) {
  let ready = null;
  return () => {
    if (!ready) {
      console.log('[ROAD DATABASE] Ensuring the tables exist.');
      ready = (async () => {
        await run(db.sql`
          CREATE TABLE IF NOT EXISTS road_people (
            who TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            days TEXT NOT NULL DEFAULT '[]',
            food TEXT,
            note TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS games TEXT`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS call TEXT`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS songs TEXT`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'dancer'`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS contract TEXT`);
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true`); // false = switched off on the admin board
        await run(db.sql`ALTER TABLE road_people ADD COLUMN IF NOT EXISTS agreed BOOLEAN NOT NULL DEFAULT false`);
        await run(db.sql`CREATE TABLE IF NOT EXISTS road_settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)`);
        await run(db.sql`CREATE TABLE IF NOT EXISTS road_meta (name TEXT PRIMARY KEY, done_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        // Only the request that manages to write the name does the first fill, even if two start at the same moment
        const won = await run(db.sql`INSERT INTO road_meta (name) VALUES ('first-people') ON CONFLICT DO NOTHING RETURNING name`);
        if (won.length) {
          for (const p of FIRST_PEOPLE) {
            await run(db.sql`
              INSERT INTO road_people (who, name, done, days) VALUES (${p.name.toLowerCase()}, ${p.name}, ${p.done}, ${JSON.stringify(p.days)})
              ON CONFLICT DO NOTHING`);
          }
          console.warn(`[ROAD DATABASE] First fill done: ${FIRST_PEOPLE.length} people put in.`);
        }
        // One time: let navarrete_aiide in (Nov 2026). They do not see bisaje_navarrete: HIDDEN in netlify/functions/road.mjs.
        // Only once, so removing them later in the organiser's window sticks.
        const added = await run(db.sql`INSERT INTO road_meta (name) VALUES ('add-navarrete_aiide') ON CONFLICT DO NOTHING RETURNING name`);
        if (added.length) {
          await run(db.sql`INSERT INTO road_people (who, name, done, days) VALUES ('navarrete_aiide', 'navarrete_aiide', 0, '[]') ON CONFLICT DO NOTHING`);
          console.warn('[ROAD DATABASE] navarrete_aiide added.');
        }
        // One time: the steps were put in a new order (Nov 2026). Old step number -> new step number:
        //   old 1 Days, 2 Games, 3 Day explained, 4 Video call, 5 Food, 6 Tickets, 7 Videographer, 8 Agreed
        //   new 1 Days, 2 Book the call, 3 Games, 4 Food, 5 Video call, 6 Agreed, 7 Tickets, 8 Videographer
        const moved = await run(db.sql`INSERT INTO road_meta (name) VALUES ('steps-2026-11') ON CONFLICT DO NOTHING RETURNING name`);
        if (moved.length) {
          await run(db.sql`UPDATE road_people SET agreed = true WHERE done >= 8`);
          await run(db.sql`UPDATE road_people SET done = CASE WHEN done <= 1 THEN done WHEN done <= 3 THEN 1 WHEN done <= 5 THEN 5 WHEN done = 6 THEN 7 ELSE 8 END`);
          console.warn('[ROAD DATABASE] Steps renumbered for the new order.');
        }
        // One time: a Songs step came in after Food (Nov 2026), so the video call and everything after it moved one on.
        const songs = await run(db.sql`INSERT INTO road_meta (name) VALUES ('steps-2026-11-songs') ON CONFLICT DO NOTHING RETURNING name`);
        if (songs.length) {
          await run(db.sql`UPDATE road_people SET done = done + 1 WHERE done >= 5`);
          console.warn('[ROAD DATABASE] Steps renumbered for the Songs step.');
        }
        // One time: a Contract step came in before Videographer booked (Dec 2026): that step moved one on.
        const contract = await run(db.sql`INSERT INTO road_meta (name) VALUES ('steps-2026-12-contract') ON CONFLICT DO NOTHING RETURNING name`);
        if (contract.length) {
          await run(db.sql`UPDATE road_people SET done = done + 1 WHERE done >= 9`);
          console.warn('[ROAD DATABASE] Steps renumbered for the Contract step.');
        }
        // Several days (Dec 2026): progress is kept per person per day (road_part). One time: everybody so far goes on the
        // first day, which is the event that was set until now.
        await run(db.sql`
          CREATE TABLE IF NOT EXISTS road_part (
            who TEXT NOT NULL, event TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, days TEXT NOT NULL DEFAULT '[]',
            call TEXT, agreed BOOLEAN NOT NULL DEFAULT false, contract TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            PRIMARY KEY (who, event)
          )`);
        const days = await run(db.sql`INSERT INTO road_meta (name) VALUES ('days-2026-12') ON CONFLICT DO NOTHING RETURNING name`);
        if (days.length) {
          let ev = null;
          try { ev = JSON.parse((await run(db.sql`SELECT value FROM road_settings WHERE name = 'event'`))[0]?.value || 'null'); } catch {}
          const first = { id: 'e1', title: ev?.title || 'Dance meet', date: ev?.date || '', start: ev?.start || '', end: ev?.end || '', location: ev?.location || '', details: ev?.details || '' };
          await run(db.sql`INSERT INTO road_settings (name, value) VALUES ('events', ${JSON.stringify([first])}) ON CONFLICT (name) DO NOTHING`);
          await run(db.sql`
            INSERT INTO road_part (who, event, done, days, call, agreed, contract)
            SELECT who, 'e1', done, days, call, agreed, contract FROM road_people ON CONFLICT DO NOTHING`);
          console.warn('[ROAD DATABASE] Days: everybody is on the first day now.');
        }
      })().catch((err) => { ready = null; throw err; });
    }
    return ready;
  };
}
