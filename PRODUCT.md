# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Rift renders in a WebView2 window inside a native Tauri 2 shell (Solid 2, Vite), and ships for Windows only. The design language is web; the window is a desktop app, not a browser tab, and Windows conventions (Segoe UI Variable, title bar, tray-free single window) are the native frame. The in-game overlay is a second, separate transparent always-on-top window.

## Users

Rift serves three groups equally, and no surface should trade one away for another:

- **Every League player** who wants builds, the tier list, champion pages and one-click rune, spell and item-set import in champion select, fast and without ads.
- **Ranked players working to improve**, who use their own games: death review, the one thing to work on, focus goals, pace, ghost, matchup journal, tilt guard, Insights and Your year.
- **Competitive grinders** chasing exact numbers: global boards per role, jungle clear and level 4 times, badges and their rarity.

They use Rift around a game: before queueing (home, Play button, tilt guard), in champion select (live picks and bans, draft help, import, opponent notes), on the loading screen (visible players' ranks), in game (the overlay, glanced at for a second), and after the game (review, goals, journal, boards).

## Product Purpose

A light, fast League of Legends companion for Windows: champion win, pick and ban rates by role and rank, builds, champion select help, an overlay, profiles, and the player's own games turned into concrete next steps. It exists because the common companions are heavy, ad-laden, freeze mid-game, run through Overwolf or read game memory. Success is a player who keeps Rift open every session because it is quick, trustworthy and tells them something true about their own play.

## Positioning

Two claims carry equal weight, and Rift stands on the combination:

- **Honest numbers and the player's own games.** Every win rate shows its 95% interval; tiers rank by what the games prove, and thin samples say so instead of guessing. Boards hold only Riot's own numbers, never estimates or typed values. Coaching comes from the player's own record, recorded locally.
- **Light, native, clean.** A few-megabyte native app, not a bundled browser or an Overwolf app. No ads, no paid tier, no game memory reads, no injection, open source (AGPL-3.0).

## Operating Context

- Ranked Solo/Duo (queue 420) is the core data source; Arena and Augment win rates are never shown (Riot ban).
- Data: Data Dragon and CommunityDragon for static data; the League client (LCU) and the Live Client Data API on port 2999 locally; Riot's web APIs only through the Rift server (`apps/server`), which holds the API key.
- Without `RIFT_STATS_URL` / `RIFT_SERVER_URL`, stats, builds and profiles are labelled mock data. Design must keep mock data visibly labelled.
- The overlay is read in a glance during play, over the game, at any resolution.
- Champion select is time-pressured; imports happen only on a click.
- Development and UI work happen on Linux; League, champion select and the overlay only run on Windows.

## Capabilities and Constraints

- Shipped: tier list by role and rank, champion pages (kit, build, runes, skill order, pace), champion select (picks, bans, import, draft help from the player's pool, lane plan, team shapes), loading-screen ranks, overlay (build path, next skill, CS/min, pace, ghost, focus goal), profiles and match history by Riot ID, patch notes for the player's champions, Your games, Insights, Your year, death review with replay jump, highlight clips, jungle clear timer, global boards, badges, Sign in with Riot, Play button with session form.
- Riot policy limits are product constraints: never identify players the game hides (ranked ally names in champ select), never compute MMR or Elo for players, never show information not available through regular gameplay (enemy gold diff waits on Riot), never dictate a decision. Overlays show static pre-game data and the player's own visible numbers, offering two or three options rather than one "buy this now".
- The Riot API key never ships in the desktop app; CI fails if it does. No `unsafe` code. The Riot legal notice stays on screen.
- Free tier is mandatory; no ads anywhere, in or out of game.
- Recorded games stay on the player's computer. Notes name champions, never players.
- Open: enemy gold diff, build overlay with progress, loading-screen stats and LCU import await Riot's answers; Sign in with Riot is untested against real Riot; badge thresholds are estimates until real rarity data arrives.

## Brand Commitments

- Name: **Rift**.
- Voice: plain, exact and factual. Short sentences that state what a number means and how sure it is; no hype, no "AI coach" language, no prediction of the next game. Tilt guard and session form report the past, never block a game.
- Riot's legal notice: Rift isn't endorsed by Riot Games. Riot trademarks and game art are used only as Riot's policies allow.

## Evidence on Hand

- README, PLAN.md and `docs/riot-application.md` describe every feature and its policy reasoning.
- Real champion data from Data Dragon; real stats only when the server is running.
- No users, testimonials, download counts, reviews or press exist yet. No production key, so no public stats. Do not invent any of these.

## Product Principles

1. **Show the margin.** A number without its certainty is unfinished; a sample too small to say anything says that.
2. **Fast and quiet in the moment.** Champion select and in-game surfaces must be readable in a second and never get in the way of playing.
3. **The player decides.** Offer options and reasons; never act without a click and never dictate.
4. **Your own games are the coach.** Advice comes from the player's record and visible data, and stays on their computer.
5. **Inside the rules, visibly.** Every feature works within Riot's policies, and the product never hides how it gets its numbers.

## Accessibility & Inclusion

Good defaults, no formal standard: full keyboard use, readable contrast on the dark theme, color never the only signal (win and loss, buff and nerf, good and bad pace), and reduced motion respected.
