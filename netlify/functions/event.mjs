/**
 * netlify/functions/event.mjs   (the pages call it as /api/event.ics)
 * -----------------------------------------------------------------------
 * The event set on the admin board (name, date, time, location, details), for the dancers' calendars:
 *   ?id=e1 = that day; without it, the first day still to come.
 *   GET            -> an .ics file: on an iPhone it opens "Add to Calendar", on Android the calendar app, on a computer
 *                     Outlook / Apple Calendar.
 *   GET ?json=1    -> { event } (null when none is set), with the Google Calendar link
 * -----------------------------------------------------------------------
 */
import { getDatabase } from '@netlify/database';
import { run, tables } from '../shared/tables.mjs';

const db = getDatabase();
const ensureTables = tables(db);
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (date, time) => date.replace(/-/g, '') + (time ? 'T' + time.replace(':', '') + '00' : '');
/** The day after (for an all-day event, which ends the next day) */
const nextDay = (date) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
/** The end: the time set, or two hours after the start */
const endOf = (e) => {
  if (e.end) return e.end;
  const [h, m] = e.start.split(':').map(Number), t = Math.min(23 * 60 + 59, h * 60 + m + 120);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
/** Start and end as calendars write them (a time without a zone = the time where the person is) */
const span = (e) => (e.start ? [stamp(e.date, e.start), stamp(e.date, endOf(e))] : [stamp(e.date), stamp(nextDay(e.date))]);

export default async (req) => {
  try {
    await ensureTables();
    let all = [];
    try { all = JSON.parse((await run(db.sql`SELECT value FROM road_settings WHERE name = 'events'`))[0]?.value || '[]'); } catch {}
    all = (Array.isArray(all) ? all : []).filter((e) => e.date).sort((a, b) => a.date.localeCompare(b.date));
    const url = new URL(req.url), today = new Date().toISOString().slice(0, 10);
    const event = all.find((e) => e.id === url.searchParams.get('id')) || all.find((e) => e.date >= today) || all[all.length - 1] || null;
    if (url.searchParams.has('json')) {
      if (!event) return Response.json({ event: null }, { headers: { 'Cache-Control': 'no-store' } });
      const [a, b] = span(event);
      const google = 'https://calendar.google.com/calendar/render?action=TEMPLATE'
        + `&text=${encodeURIComponent(event.title)}&dates=${a}/${b}`
        + `&details=${encodeURIComponent(event.details || '')}&location=${encodeURIComponent(event.location || '')}`;
      return Response.json({ event, google }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (!event) return new Response('No event yet.', { status: 404 });
    const [a, b] = span(event), allDay = !event.start;
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//fouR//roadmap//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:four-${event.id || event.date}-${event.date}@colon-four`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}`,
      allDay ? `DTSTART;VALUE=DATE:${a}` : `DTSTART:${a}`,
      allDay ? `DTEND;VALUE=DATE:${b}` : `DTEND:${b}`,
      `SUMMARY:${esc(event.title)}`,
      event.location ? `LOCATION:${esc(event.location)}` : '',
      event.details ? `DESCRIPTION:${esc(event.details)}` : '',
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${esc(event.title)} tomorrow`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ].filter(Boolean).join('\r\n') + '\r\n';
    return new Response(ics, { headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="four-event.ics"',
      'Cache-Control': 'no-store',
    } });
  } catch (err) {
    console.error('[EVENT] error:', err);
    return new Response('The event could not be read.', { status: 500 });
  }
};
