# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Rift renders in a WebView2 window inside a native Tauri 2 shell (Solid 2, Vite), and ships for Windows only. The design language is web; the window is a desktop app, not a browser tab, and Windows conventions (Segoe UI Variable, title bar, tray-free single window) are the native frame. The in-game overlay is a second, separate transparent always-on-top window.

## Users

Rift serves three groups equally, and no surface should trade one away for another:

- **Every League player** who wants builds, the tier list, champion pages and one-click rune, spell and item-set import in champion select, fast and without ads.
- **Ranked players working to improve**, who use their own games: death review, the one thing to work on, focus goals, pace, matchup journal, tilt guard, Insights and Your year.
- **Competitive grinders** chasing exact numbers: global boards per role, jungle clear and level 4 times, badges and their rarity.

They use Rift around a game: before queueing (home, Play button, tilt guard), in champion select (live picks and bans, draft help, import, opponent notes), on the loading screen (visible players' ranks), in game (the overlay, glanced at for a second), and after the game (review, goals, journal, boards).

## Product Purpose

A light, fast League of Legends companion for Windows: champion win, pick and ban rates by role and rank, builds, champion select help, an overlay, profiles, and the player's own games turned into concrete next steps. It exists because the common companions are heavy, ad-laden, freeze mid-game, run through Overwolf or read game memory. Success is a player who keeps Rift open every session because it is quick, trustworthy and tells them something true about their own play.

## Positioning

Two claims carry equal weight, and Rift stands on the combination:

- **Honest numbers and the player's own games.** Every number on screen is a plain figure, with no ranges, intervals or statistics talk; the care happens behind it: tiers rank by what the games prove, and a figure from too few games is left out rather than shown. Boards hold only Riot's own numbers, never estimates or typed values. Coaching comes from the player's own record, recorded locally.
- **Light, native, clean.** A few-megabyte native app, not a bundled browser or an Overwolf app. No ads, no paid tier, no game memory reads, no injection, open source (AGPL-3.0).

## Operating Context

- Ranked Solo/Duo (queue 420) is the core data source; Arena and Augment win rates are never shown (Riot ban).
- Data: Data Dragon and CommunityDragon for static data (the lane icons are Riot's own position icons from the League client, taken once from CommunityDragon and kept in the app); ability clips played straight from Riot's own CDN (`lol.dyn.riotcdn.net`), never rehosted; the League client (LCU) and the Live Client Data API on port 2999 locally, and the game's Replay API on the same port while a replay runs; Riot's web APIs only through the Rift server (`apps/server`), which holds the API key.
- Without `RIFT_STATS_URL` / `RIFT_SERVER_URL`, stats, builds and profiles are mock data, labelled "Mock stats" in the header. Features that need the server and cannot work without it (boards, Sign in with Riot, putting a game on the boards, server-backed Insights) are disabled, never explained. The app never mentions the server, environment variables or how it is set up.
- The overlay is read in a glance during play, over the game, at any resolution.
- Champion select is time-pressured; imports happen only on a click.
- Development and UI work happen on Linux; League, champion select and the overlay only run on Windows. The browser preview (`pnpm dev`) answers as the server would, so every screen shows its numbers; `?online=0` shows Rift without it and `?form=steady|tired` sets the session form.

## Capabilities and Constraints

- Shipped and working without the server:
  - Home that follows the client: Play with one-click role pickers that start on the player's main and second role (read from their recorded games, the way their champions are), a Play button that wears the session form (a light on its left edge: blue when fresh, white when steady, rose when their own record says they do worse now; never blocking) and names it under the button as FORM / FRESH, STEADY or TIRED, with which game of the session the next one is beside it as its own label (GAME 2 THIS SESSION), Accept and Decline when a match is found (on every page), focus goal, last game, patch changes for your champions; the Now tab follows champion select, loading, in game and after game, and can be left and returned to.
  - Skins: the player's own champion shows in the skin they wear, or in place of the default the skin they wore most in their recorded games (Home's stage and champion cards, their pick, the in-game and after-game stages). Champion select shows teammates in their chosen skins (the client hides enemy skins until the game loads); in game both teams show in the skins they wear. A chroma shows as its skin. The player's own games show every player in the skin the game named at its end; Riot's match history has no skins, so other players' games show the default.
  - Tier list by role and rank with two-way sorting, opening on the player's main role; champion pages: the kit with P/Q/W/E/R tiles playing Riot's clip of the picked ability, the main build and its alternatives (another keystone or first legendary, each with its own win rate and games) with runes and skill order, and the pace (your CS at 10, 15 and 20 minutes on the champion and role beside the usual, or the usual before you have played it); imports only during champion select, from the picked build.
  - Champion select: live picks and bans (who is banning or picking, teammates' hovered bans), ban suggestions for your lane, the build opening on your assigned lane (else your own role), rune, spell and item-set import from the main build or a picked alternative (runes overwrite the selected page when every slot is taken), picks for you from your own champions until you lock one in (each with the win rate behind it: against the likely lane opponent, else in your role), team shapes, opponent notes.
  - In game: your build, focus goal and badge runs, the lane (lane win rate, item times), both teams. The overlay, one label, one number and at most a gap per line: CS/min; the focus goal; CS against the expected CS for the champion and role at this second, the gap blue with an up arrow above the usual and rose with a down arrow below it; for junglers, the first clear camp by camp out of six against their fastest full clear, its time for 20 seconds once the sixth camp is done, then when its camps and buffs come back (Riot's respawn times: 5:00 for a buff, 2:15 for the rest); next skill, skill max order; the next item with gold still missing and its recipe parts, missing ones cheapest first with their price, the ones the gold in hand covers outlined, held ones faint; build path. It fades until Tab is held, then can be dragged, and keeps its position between sessions. The first clear is the first six camps in a row, read from the player's gold: a back, a death or a takedown ends it early, and later camps are not timed, since their gold cannot be told from minions', plates' or wards'. The skill glow: while a skill point waits, a faint red ring sits on League's own Q, W, E or R button for the skill to level, for every player with nothing to set up; Rift places it from the game's window and the player's resolution, window mode and HUD scale, read each time from League's settings, and shows nothing in exclusive fullscreen, where no window can draw over the game.
  - After the game: the result with the player's own line (K / D / A, CS and CS a minute, vision), how the focus goal went in that game (the number it reached, met or missed, and the run of goals met it extends), the badges it earned, both teams' scoreboard with every number the game showed (level, spells, K / D / A, CS, gold, damage, damage taken, vision, wards, items), then the review: the one thing, clips, notes, deaths. Insights; patch notes with earlier patches; player search on your region.
  - Badges without the server: seven badges are proven from the game itself as it is played, from its scoreboard and kill feed: Penta, Immortal, Smiteless, Solo Baron, Down 15 Still Won, Lost an Inhibitor Still Won and Assist Machine (12 assists with no kill or death of the player's between). A recorded game keeps them and shows them after the game and in its detail until Riot's record of it, through the stats server, brings all of its badges. The other badges need Riot's record. A game that earned none shows none, and nothing ever says a game earned no badges.
  - Replays: "Watch from" on a death or a lost lead, and "Make highlight clips", each from one click. Rift turns on the game's Replay API, which League ships off, with `EnableReplayApi=1` under `[General]` in League's `Config/game.cfg` (the setting Riot's Replay API docs name), only while no game runs and changing nothing else in the file; the client downloads the replay when it lacks it, opens it, and the replay jumps to the moment or films it. The line under the button says each step: "Downloading replay…", "Opening…", clips made, or what went wrong. Clips are the player's kill streaks: from the kills, multikills and aces the game announced, kept with the recorded game, the camera following the player; or from Riot's timeline when the stats server has it, the camera closing in over each spot.
  - One game row and one game detail everywhere: Home's recent games, the Games page and every profile's history show the same row (result, champion with level and role, spells, K / D / A, CS, items, length, when, badges), and opening one of the player's recorded games shows its goal and badges, both teams, then its review; any other game shows both teams. A recorded game keeps both teams' scoreboard as the game showed it at the end: the client's end-of-game stats (champion, Riot ID, role, level, K / D / A, CS, gold, damage, damage taken, vision, wards placed and destroyed, items, spells, skin and each team's result); when the client never shows them, the client's own match history once it has filed the game (the same numbers without skins, roles as the history places them); until then, the live game's last scoreboard, which has vision but no gold, damage, damage taken, wards or spells. Whenever the client runs, Rift also fills in from its match history the scoreboard of every recorded game that has none, including games recorded before Rift kept scoreboards, once a session; it never replaces the end-of-game one. Its score, level and teams need no server, and it opens the same on the Games page, from Home and on the player's own profile. Other games' teams are Riot's record, through the stats server. A number Rift does not have is left out: a recorded game's row shows its build only with the stats server, and a game recorded before Rift kept scoreboards shows its deaths, farm and length until the client's match history fills in its scoreboard (or the stats server brings Riot's record of its teams).
  - The player's own profile leads with Your year, Your badges, Your champions and Your patterns, then the same games as the Games page: every game they recorded, then the games Riot holds that Rift did not record (none while the history is made up). Opening a game shows the same thing from either page.
- Built, waiting on the server being deployed: real stats, builds and profiles; global boards; Sign in with Riot; badge rarity.
- Badge rarity is counted on the server from crawled ranked games of the current patch, every rank, and asked once a session. When the stats server answers, every badge plate names its tier (Common within 1 in 10 games, Rare within 1 in 50, Epic within 1 in 500, Legendary rarer) beside a plain share such as "1 in 1,400 games", and the badges still to earn are listed by tier. It is never mocked: with no server, or from fewer than 1,000 games, plates show no rarity.
- Riot policy limits are product constraints: never identify players the game hides (ranked ally names in champ select), never compute MMR or Elo for players, never show information not available through regular gameplay (enemy gold diff waits on Riot), never dictate a decision. Overlays show static pre-game data and the player's own visible numbers, offering two or three options rather than one "buy this now".
- The Riot API key never ships in the desktop app; CI fails if it does. No `unsafe` code. The Riot legal notice stays on screen.
- Free tier is mandatory; no ads anywhere, in or out of game.
- Recorded games stay on the player's computer. Notes name champions, never players. A recorded scoreboard holds only what the end-of-game screen shows every player, names as the game showed them (bots have none); Rift never looks up a name the game hid, and never estimates a number the game did not show.
- Open: enemy gold diff, build overlay with progress, loading-screen stats and LCU import await Riot's answers; Sign in with Riot is untested against real Riot; badge thresholds are estimates until real rarity data arrives; the overlay's live updates, Tab hold and dragging, and where the skill glow lands, are not yet confirmed on Windows (the HUD scale's range is assumed: Riot's data has the button layout but not what the HUD scale slider multiplies it by); the client's end-of-game stats (vision, wards and damage taken among them) and its match history are read in the shape its 16.21 schema gives, not yet checked against a recording (the recorder now keeps the match history's answer for each game); the kill feed's names for structures and stolen monsters are checked against one recorded ranked game, its pentakill event is not; the first clear's camp rules and the buff's gold are checked against one recorded game, a full clear from red; the live game gives CS only in tens, so the overlay's CS and its gap to the expected move in steps of ten; the replay steps (the client's download states, the jump, and the camera following the player by name) are not yet confirmed on Windows.

## Brand Commitments

- Name: **Rift**.
- Voice: plain, exact and factual. Labels and numbers over sentences; a sentence, when needed, says what a number means in plain words. No statistics talk (no ranges, intervals, "likely", sample sizes, "not enough games"), no mention of the server or of names the game hides, no hype, no "AI coach" language, no prediction of the next game. Tilt guard and session form report the past, never block a game.
- Riot's legal notice: Rift isn't endorsed by Riot Games. Riot trademarks and game art are used only as Riot's policies allow.

## Evidence on Hand

- README, PLAN.md and `docs/riot-application.md` describe every feature and its policy reasoning.
- Real champion data from Data Dragon; real stats only when the server is running.
- No users, testimonials, download counts, reviews or press exist yet. No production key, so no public stats. Do not invent any of these.

## Product Principles

1. **Plain and true.** Show a number only when the games behind it support it, and then show it plainly; never make the player read statistics.
2. **Fast and quiet in the moment.** Champion select and in-game surfaces must be readable in a second and never get in the way of playing.
3. **The player decides.** Offer options and reasons; never act without a click and never dictate.
4. **Your own games are the coach.** Advice comes from the player's record and visible data, and stays on their computer.
5. **Inside the rules, visibly.** Every feature works within Riot's policies, and the product never hides how it gets its numbers.

## Accessibility & Inclusion

Good defaults, no formal standard: full keyboard use, readable contrast on the dark theme, color never the only signal (win and loss, buff and nerf, good and bad pace), and reduced motion respected.
