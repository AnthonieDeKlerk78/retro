# Stickies

[Open the feedback board](https://anthoniedeklerk78.github.io/retro/)

Stickies is a Vite and React whiteboard for short feedback sessions. The website runs on GitHub Pages. A separate Supabase database holds live rooms. No one needs to create an account.

## Run a session

1. Choose **Create a session**, enter your name and a title, then pick **Free-form** for an open board. To organize feedback into up to eight areas, pick **Fixed sections** or **Movable sections**.
2. Select the room code to display a QR code or copy an invite link. Guests can also type the code and a nickname on the home page. The invitation can include the built-in theme name. Uploaded images and feedback stay out of the link.
3. Select **New note** or use **Add note** in a section. Use **Badge** to choose an icon and color for your nickname. Pick your ink, lettering, paper and trim. Add a sticker or tap the pencil to draw one. The next note starts with the same badge and styling, with room for a new drawing. Tap a posted note to read it in full. Guests can edit and remove their own notes. Hosts can remove any note or pause posting.
4. In **Fixed sections**, drag the dotted grip to place your note, or focus it and use the arrow keys. Hosts can arrange anyone's notes. The positions adapt to the available space on each screen. Swipe across sections on a phone. The zoom buttons change the note size. Use **Theme** to change the board for everyone, or the palette on a section to give it a separate theme. Choose **Image**, upload a picture, then open its thumbnail and choose **Use as fixed board background**.
5. On **Movable sections** boards, drag open space to pan and pinch to zoom. Hosts can drag handles to move and resize sections and pictures. **Layout** resets the section positions.
6. **New board** creates a separate workspace and switches everyone to it. Use the tabs to revisit earlier boards. **Bring everyone here** takes the group to the selected board and sets it as the default for new arrivals. Notes in progress still go to their original board.
7. Use **Download Markdown** in the host menu to keep a copy of the feedback, then **End session** to delete the boards, notes and images.

### Joining on a phone

Scan the QR code and enter your name. Turn the phone sideways for a wider view. The site requests full screen and landscape when you join on a supported phone. Otherwise the board fills the browser window. Guests see only the board the host has shared. The host can switch the group to another board with **Bring everyone here**.

Tap **+** to write a note, pick a color and post. **Customize** opens the extra lettering, sticker and drawing tools. Pinch to zoom in on the small notes or tap one to read it. Swipe between fixed sections.

On a free-form board, drag the background to explore and drag your own stickies to move them. For a precise spot, tap the background first. The **+** moves there for a few seconds. If the host has enabled headings, tap a heading to read its prompt.

### Free-form boards and TV displays

[Start a free-form session](https://anthoniedeklerk78.github.io/retro/#freeform) or choose **Theme → Free-form** on an existing board. Pick a blank canvas or any backdrop, including **Sailing**.

- **Show sections** starts off. Turn it on to add up to eight floating headings. On the sailing backdrop, the five questions appear by their landmarks. Hosts can drag headings, tap one to edit the prompts, or use **Show sections** and **Hide sections** on the toolbar, including during a presentation. Everyone sees the same headings. When zoomed out, use **Read prompts** to see the full text.
- Headings never collect or move notes. The Markdown export lists visible prompts separately from the feedback. Switching back to a structured view restores the original sections. Notes added in free-form appear in the first section in that view.
- Tap open space and choose **Note here**, double-click a spot, or use **New note** for automatic spacing. Drag a sticky anywhere, holding it near an edge to scroll further. Guests move their own notes and the host can move any note. Arrow keys nudge a focused sticky.
- Drag open space to pan. Pinch or hold Ctrl or Command and scroll to zoom. **Fit board to screen** follows the group as notes spread out. Manual zoom or pan pauses automatic fitting on that device. **List** shows the full messages.
- Choose **Present** or press **F** on the TV computer. The QR code opens the join form with the room code filled in. **Hide QR code** gives the board the entire display. Move the pointer or tap to reveal **Show QR code**, the board tabs and zoom controls. Press **F** or **Esc** to exit. If the browser declines native full screen, presentation fills the browser window.

### Sailing retro

[Start a sailing retro](https://anthoniedeklerk78.github.io/retro/#voyage) or choose **Sailing retro** when creating a session or a new board. Edit the questions before starting. The five areas share [one illustrated backdrop](public/themes/voyage.webp).

| Landmark | Feedback prompt |
| --- | --- |
| Anchor | What’s holding us back? |
| Sun | What do we dream of? |
| Ship | What do we want to take with us? |
| Storm | What could stop us? |
| Island | What’s precious to us? |

On a large screen, use the plus by a landmark to post directly to it. The map shows each area's latest note and a count. Select the landmark to see all its notes. On a phone, tap a landmark to see its notes on the map, then tap **+** to post there. Tap the open map to close the notes.

A host can apply the map to any board with exactly five sections from **Theme**. Existing sections keep their titles and notes and are assigned to the landmarks in the order above. Switch to another theme to add more sections.

### Live pointers

Move your mouse or tap the board to point something out. People viewing the same board see your name next to a colored pointer. On different layouts it indicates the approximate area in the corresponding section. Idle pointers fade away. The pointer toggle hides other people's pointers on your screen. It does not stop sharing yours.

Pointer messages use Supabase Realtime Broadcast on a random topic per board. Local Vite sessions use a temporary WebSocket relay. The app sends the nickname, ephemeral ID and pointing position without sending room tokens, draft text or keystrokes. The app does not store cursor trails. Like display names, pointer identities are unverified. Anyone who obtains a board's random topic can send and receive its pointer messages. Realtime usage increases with the number of participants and their activity.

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

- `npm test` checks local rooms, pointer isolation, layout and Markdown output.
- `npm run test:e2e` runs desktop and phone flows using installed Google Chrome and a temporary local server.
- `tests/rooms.sh` verifies the database permissions and room rules in an isolated PostgreSQL 17 cluster. Requires PostgreSQL command-line tools.
- `npm run build` type-checks and builds the static site in `dist/`. `npm run preview` serves it locally.

## Deploy a separate installation

1. Create a Supabase project. Use the Supabase CLI to run `supabase link --project-ref YOUR_PROJECT_REF` and `supabase db push` from this directory. Make sure the Data API exposes the public schema. Auth signups can be disabled.
2. In the GitHub repository, set Actions variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY`. Use a publishable key beginning with `sb_publishable_`. Never put secret or service-role keys in Vite variables.
3. Select GitHub Actions as the Pages source. Push to `main` to run the workflow. It tests and publishes the frontend. Apply future database migrations separately before deploying dependent changes.

All fonts, icons, artwork and QR generation are bundled locally. Hash links and relative assets keep invitations usable under a GitHub Pages project path.
