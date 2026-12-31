# Stickies

[Open the feedback board](https://anthoniedeklerk78.github.io/retro/)

Stickies is a Vite and React whiteboard for short feedback sessions. The website runs on GitHub Pages. A separate Supabase database holds live rooms. No one needs to create an account.

## Run a session

1. Open **Create a session**, enter your name and title, and choose up to eight sections in columns, rows, or a grid.
2. Select the room code to show a QR code or copy an invitation. Guests can also open the home page and enter the code and a nickname.
3. On the canvas, use **Section** to add a question and **Image** to upload a picture. You can also drop an image onto the canvas. Drag the grip or four-way arrow to move an item and drag its lower-right corner to resize it. Focus these handles and use arrow keys for small adjustments. Sections grow with the notes inside them. **Layout** resets the section positions.
4. Drag the canvas or scroll to pan in any direction. Use a pinch gesture, Ctrl/Command and scroll, or the zoom controls. Select the percentage to reset zoom, or the corners icon to fit the board. **Present** fills the display. A phone starts in **List** view for easy reading and posting. Switch to **Canvas** for the spatial layout.
5. **New board** creates a separate workspace in the same session and switches everyone to it. Use the tabs to revisit earlier boards. **Bring everyone here** takes the group to your selected board and sets it as the default for new arrivals. Notes in progress still go to their original board.
6. Guests can add colored notes in any section and edit or remove their own notes. Hosts can remove any note, select a picture to remove it, and pause posting across the whole session.
7. Use **Download Markdown** in the host menu to keep a copy of the feedback, then **End session** to delete all boards and images.

## Access and storage

- Anyone with the code can join, read and post. Names are unverified. Keep codes in the group, use nicknames and avoid personal or sensitive information. New notes appear without pre-approval.
- The server issues a random per-member token, kept in the browser tab's session storage. Reloading the tab keeps access. Keep the original host tab open to retain host controls. Sharing a room link shares only the room code.
- A session expires after 24 hours or when its host ends it. Hosted cleanup runs every 10 minutes. A session allows 12 boards, 20 images, 250 joins including the host, and up to 500 notes of 240 characters each. The joined count is cumulative.
- JPEG, PNG, and WebP images are resampled to JPEG in the browser, with white behind transparent pixels. The longest edge is at most 1600 pixels and each compressed file is at most 675 KB. A private database table holds the image data. Only room members can fetch it through the room API. Photos are loaded separately from the live note updates.
- Exports include all boards, authors, messages, and image descriptions. The image files themselves are omitted. Keep downloads private. They are not committed to GitHub.
- The client polls the board every 1.5 seconds while visible, requesting only a change check when possible. Database operations go through one restricted function. No database password or server secret is needed by the browser.
- This is designed for small, supervised groups. Anyone can create rooms. For broader traffic, add rate limiting and review the hosting account's usage and retention settings.

## Local development

With Node.js 24 and npm installed, run `./start.sh` from the project root. It installs dependencies on first use and when the lockfile changes, then starts Vite. Open the URL printed in the terminal. Press Ctrl+C to stop.

For phone testing on a trusted Wi-Fi network, run `./start.sh --host` and open the printed network URL on both devices. With no environment settings, Vite hosts a temporary in-memory PostgreSQL database through PGlite. Restarting the server clears its rooms.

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
