# Stickies

[Open the feedback board](https://anthoniedeklerk78.github.io/retro/)

Stickies is a Vite and React whiteboard for short feedback sessions. The website runs on GitHub Pages. A separate Supabase database holds live rooms. No one needs to create an account.

## Run a session

1. Open **Create a session**, enter your name and title, and customize up to eight sections.
2. Start the session. Select the code at the top to show a QR code or copy an invitation. Guests can also open the home page and enter the code and a nickname.
3. Choose **Present** on the display. Use **+** and **−** to zoom, the percentage to reset, and the corners icon to fit all sections. Scroll or drag the background to move around. Select any note to enlarge it.
4. Guests can add notes in any section, choose a color, and edit or remove their own notes. The host can remove any note or pause posting in the session menu.
5. Use **Download Markdown** in the host menu to keep a copy, then **End session** to delete the board.

## Access and storage

- Anyone with the code can join, read and post. Names are unverified. Keep codes in the group, use nicknames and avoid personal or sensitive information. New notes appear without pre-approval.
- The server issues a random per-member token, kept in the browser tab's session storage. Reloading the tab keeps access. Keep the original host tab open to retain host controls. Sharing a room link shares only the room code.
- A board expires after 24 hours or when its host ends it. Hosted cleanup runs every 10 minutes. A board allows 250 joins including the host and up to 500 notes of 240 characters each. The joined count is cumulative.
- Exports include authors and messages. Keep downloads private. They are not committed to GitHub.
- The client polls the board every 1.5 seconds while visible, requesting only a change check when possible. Database operations go through one restricted function. No database password or server secret is needed by the browser.
- This is designed for small, supervised groups. Anyone can create rooms. For broader traffic, add rate limiting and review the hosting account's usage and retention settings.

## Local development

Use Node.js 24 and npm. Run `npm ci`, then `npm run dev`. With no environment settings, Vite hosts a temporary in-memory PostgreSQL database through PGlite. Restarting the server clears its rooms. For phone testing on a trusted local network, run `npm run dev -- --host` and open the printed network URL on both devices.

To connect locally to a hosted backend instead, copy `.env.example` to `.env.local` and set the project URL and the Supabase **publishable** key. Use a separate test project if working with real sessions.

## Check changes

- `npm test` checks the local room server and Markdown output.
- `npm run test:e2e` runs a desktop and phone flow using installed Google Chrome and a temporary local server.
- `tests/rooms.sh` verifies the database permissions and room rules in an isolated PostgreSQL 17 cluster. Requires PostgreSQL command-line tools.
- `npm run build` type-checks and builds the static site in `dist/`. `npm run preview` serves it locally.

## Deploy a separate installation

1. Create a Supabase project. Use the Supabase CLI to run `supabase link --project-ref YOUR_PROJECT_REF` and `supabase db push` from this directory. Make sure the Data API exposes the public schema. Auth signups can be disabled.
2. In the GitHub repository, set Actions variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`. Use a publishable key beginning with `sb_publishable_`. Never put secret or service-role keys in Vite variables.
3. Select GitHub Actions as the Pages source. Push to `main` to run the workflow. It tests and publishes the frontend. Apply future database migrations separately before deploying dependent changes.

All fonts, icons, artwork and QR generation are bundled locally. Hash links and relative assets keep invitations usable under a GitHub Pages project path.
