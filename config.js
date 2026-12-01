// ============================== SETTINGS: CHANGE HERE ==============================

// The Web3Forms access key (free at https://web3forms.com: type the email address that should receive the
// copies, and the key arrives in that inbox). Every Send is saved in the database AND emailed to that address.
const WEB3FORMS_KEY = "2fd09af2-d997-42d9-ae86-189446376e29";

// The months on the calendar: "year-month".
const MONTHS_SHOWN = ["2026-12", "2027-01"];

// THE PEOPLE ARE IN THE DATABASE (Netlify): who is on the road, their days, their step, their food answers.
// Their usernames are also the CODE: only a username that is in the database can send.
// You change them in the organiser's window on the page: open 📅 Days and hold any Sunday for 5 seconds.

// The email address shown on the landing page (bottom right) is in index.html.
// The redirect from the old GitHub address is set in redirect.js.

// The questions of the dancer's steps, by kind of step (answered with a tap on the step; needs their username):
//   picks = the choices to tick (for the call: the times set on the admin board), pickKey = under which name they are
//   saved, fields = the boxes to write in, one = only one choice, all = every box must be filled.
const STEP_FORMS = {
  call: { key: "call", pickKey: "times", picks: "callTimes", one: true,
          fields: [{ id: "other", label: "None of these times? Write one", hint: "e.g. Tuesday after 6 pm" }] },
  games: { key: "games", pickKey: "games", picks: ["Bowling", "Billiards", "Darts"],
           fields: [{ id: "other", label: "Another game", hint: "e.g. table tennis" }] },
  food: { key: "food", pickKey: "places", picks: ["Max", "McDonald's", "Burger King", "Kebab"],
          fields: [{ id: "order", label: "Usual order", hint: "e.g. cheeseburger meal" },
                   { id: "soda", label: "Favourite soda", hint: "e.g. Fanta" }] },
  songs: { key: "songs", all: true, // three songs they like to dance to: just the name (or a link)
           fields: [{ id: "song1", label: "Song 1", hint: "Name or link" },
                    { id: "song2", label: "Song 2", hint: "Name or link" },
                    { id: "song3", label: "Song 3", hint: "Name or link" }] },
};

// The steps of the road are kept in the DATABASE: add, remove and rename them on the admin board (/admin/).
// Kinds: days, call, games, food, songs, agree, contract = the dancer's own steps (they move on by themselves);
// videoCall, tickets, videographer, custom = ours (you move people past them).
/** A step with its questions (form), and whether it is the agree or the contract step. */
const stepWith = (s) => ({ ...s, form: STEP_FORMS[s.kind], agree: s.kind === "agree", contract: s.kind === "contract" });
// What the page shows until the database answers (the same as the database starts with)
let STEPS = [
  { kind: "days", icon: "📅", title: "Days shown" }, { kind: "call", icon: "🗓️", title: "Book the video call" },
  { kind: "games", icon: "🎳", title: "Games" }, { kind: "food", icon: "🍔", title: "Food preference" },
  { kind: "songs", icon: "🎵", title: "Songs" }, { kind: "videoCall", icon: "📞", title: "Video call" },
  { kind: "agree", icon: "🤝", title: "Everybody agreed" }, { kind: "tickets", icon: "🎫", title: "Tickets bought" },
  { kind: "contract", icon: "✍️", title: "Contract" }, { kind: "videographer", icon: "🎥", title: "Videographer booked" },
].map(stepWith);

// The name: the title of the browser tab, the top of the page and the email subject.
const TITLE = ":fouR";

// The songs picked to dance to: the album covers peeking out at the bottom left of the roadmap.
// With two or more they take turns in front. image = a square picture in roadmap/albums/ (about 480 x 480).
const ALBUMS = [
  { image: "/roadmap/albums/odeal-my-heart.jpg", title: "My Heart", artist: "Odeal" },
];
