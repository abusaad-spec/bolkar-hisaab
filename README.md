# बोलकर हिसाब (Bolkar Hisaab)

A voice-first hisaab-kitab (accounts) web app for Indian kirana (small grocery)
shop owners. The shopkeeper just speaks — *"Ramesh ko 500 ka udhaar diya"* —
and the app records it, reminds about pending udhaar, and reads out the
end-of-day totals. No typing, no reading, no app to learn.

Built for the **Scaler × Wispr Flow hackathon, Round 2** (voice-first tools
for India, Small business track).

## How to run

### Option 1 — Docker (recommended)

```bash
docker compose up
```

Then open **http://localhost:8080** in Chrome or Edge.

### Option 2 — open directly

Just open `index.html` in Chrome or Edge. No build step, no server needed.
(Chrome/Edge is required for voice input — see the note below.)

## Features

- **Voice entry** — one big microphone button. Speak the entry in Hindi or
  Hinglish; the app shows the live transcript as you speak.
- **Hindi number words** — understands *"paanch sau"* (500), *"do hazaar"*
  (2000), *"ek sau"* (100), Devanagari digits, and plain digits.
- **Spoken confirmation before saving** — the app speaks back in Hindi,
  e.g. *"Ramesh ka 500 ka udhaar darj ho gaya. Sahi hai?"* and shows it in
  large text. Tap **"सही है"** to save or **"गलत है — दोबारा बोलो"** to
  re-record. If recognition confidence is low, it asks explicitly,
  *"Kya aapne 500 kaha?"*, so a wrong amount never gets saved silently.
- **Today's summary** — total sales, udhaar given, udhaar collected, and
  pending udhaar, with a **"दिन का हिसाब सुनो"** button that reads the full
  day's totals aloud in Hindi.
- **Udhaar reminders** — a list of who owes how much, with a **"याद दिलाओ"**
  button that speaks the reminder.
- **History** — a clean daily list (date, person, amount, type), searchable
  by customer name, with delete on every entry.
- **Works offline, data stays on the device** — all entries are stored in the
  browser's `localStorage`. Nothing is uploaded anywhere.
- **Typed fallback** — if the browser has no speech recognition, a simple
  typed-entry form appears instead.

## Example voice commands

| Say | What happens |
| --- | --- |
| *Ramesh ko 500 ka udhaar diya* | Records ₹500 udhaar for Ramesh |
| *Aaj 2000 ki bikri hui* | Records ₹2000 sale |
| *Ramesh se 500 vasool hue* | Records ₹500 udhaar collected |
| *300 ka kharcha hua* | Records ₹300 expense |
| *Do hazaar ka saaman kharida* | Records ₹2000 stock purchase |

On first run the app seeds 2–3 example entries (Ramesh ₹500 udhaar, and two
more), clearly marked **उदाहरण**. Delete them one by one, or all at once with
the **"उदाहरण हटाएँ"** button.

## How it works (tech)

- Pure static site: `index.html` + `styles.css` + `app.js`. No framework,
  no build step, no backend.
- Speech input/output use **only the browser's built-in Web Speech API**
  (`SpeechRecognition` with `lang: 'hi-IN'`, falling back to `'en-IN'`, and
  `speechSynthesis` with `lang: 'hi-IN'`). **No API keys, no paid services,
  no network calls to any API.** (Note: in Chrome, the browser's own speech
  recognition service may need internet — that is the browser's service, not
  this app calling an API.)
- Entry parsing (amount, person, type) is plain JavaScript in `app.js`:
  Hindi/Roman number words, Devanagari digits, and keyword matching for
  udhaar / bikri / kharcha / stock / vasool.
- Served by `nginx:alpine` via the included `Dockerfile`; `docker-compose.yml`
  maps it to port 8080 so `docker compose up` starts it with one command.

## Project structure

```
bolkar-hisaab/
├── index.html          # Hindi-first UI: mic button, summary, udhaar list, history
├── styles.css          # Mobile-first, large touch targets, high contrast
├── app.js              # Speech recognition, parsing, confirmation, storage
├── Dockerfile          # nginx:alpine, serves the static files on port 80
├── docker-compose.yml  # one service, 8080:80
└── README.md
```
