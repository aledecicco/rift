---
name: Crit
description: A light League of Legends companion that runs the player's session like an esports broadcast.
colors:
  ground: "#0c0d12"
  bar: "#16171f"
  raise: "#1e202b"
  raise-hover: "#282b38"
  line: "#2b2d3b"
  line-hover: "#3d4052"
  text: "#f4f4f6"
  dim: "#9c9eae"
  on-air-red: "#ff2d55"
  on-air-red-hot: "#ff4d6d"
  ally-blue: "#4c8dff"
  ally-blue-ink: "#8db5ff"
  enemy-rose: "#ff6b81"
  mock-amber: "#f5c84b"
typography:
  display:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "clamp(56px, 8vw, 96px)"
    fontWeight: 700
    lineHeight: 0.85
    letterSpacing: "0.01em"
  figure:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "52px"
    fontWeight: 700
    lineHeight: 0.85
  headline:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "0.02em"
  title:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "0.02em"
  third:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.04em"
  body:
    fontFamily: "Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Saira Condensed, Bahnschrift, Arial Narrow, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.06em"
rounded:
  square: "0px"
  control: "2px"
  tally: "50%"
spacing:
  stack: "2px"
  bar-gap: "4px"
  tight: "8px"
  card: "14px"
  panel: "16px"
  gap: "20px"
  stage: "32px"
components:
  button-play:
    backgroundColor: "{colors.on-air-red}"
    textColor: "{colors.text}"
    typography: "{typography.display}"
    rounded: "{rounded.square}"
    padding: "0 36px 0 28px"
    height: "72px"
  button-play-hover:
    backgroundColor: "{colors.on-air-red-hot}"
  button-play-ready:
    backgroundColor: "{colors.ally-blue}"
  button-play-form-light:
    backgroundColor: "{colors.text}"
    width: "14px"
  button-play-form-light-good:
    backgroundColor: "{colors.ally-blue}"
  button-play-form-light-bad:
    backgroundColor: "{colors.enemy-rose}"
  button-next-game:
    backgroundColor: "{colors.on-air-red}"
    textColor: "{colors.text}"
    rounded: "{rounded.square}"
    padding: "10px 20px"
  button-accept:
    backgroundColor: "{colors.ally-blue}"
    textColor: "{colors.text}"
    typography: "{typography.third}"
    rounded: "{rounded.square}"
    padding: "8px 22px"
  button-default:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
    height: "34px"
  button-default-hover:
    backgroundColor: "{colors.raise-hover}"
  segmented:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.dim}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "34px"
  segmented-edge:
    backgroundColor: "{colors.line}"
    width: "1px"
  segmented-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
  portrait-picker-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "3px 12px 3px 3px"
  input-field:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
    height: "34px"
  region-tag:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.dim}"
    typography: "{typography.label}"
    padding: "0 8px 0 10px"
  region-grid:
    backgroundColor: "{colors.line}"
    rounded: "{rounded.control}"
  third-label:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.third}"
    rounded: "{rounded.square}"
    padding: "7px 10px"
  third-value:
    backgroundColor: "{colors.bar}"
    textColor: "{colors.text}"
    typography: "{typography.third}"
    rounded: "{rounded.square}"
    padding: "7px 12px"
  score-bug:
    backgroundColor: "{colors.bar}"
    height: "52px"
  score-bug-brand:
    backgroundColor: "{colors.on-air-red}"
    textColor: "{colors.text}"
    height: "52px"
    margin: "0 14px 0 0"
  nav-tab:
    textColor: "{colors.dim}"
    typography: "{typography.label}"
    rounded: "{rounded.square}"
    padding: "0 14px"
  nav-tab-active:
    textColor: "{colors.text}"
  ready-check-bar:
    backgroundColor: "{colors.bar}"
    padding: "10px 24px"
  panel:
    backgroundColor: "{colors.bar}"
    rounded: "{rounded.square}"
    padding: "16px"
  standings-row:
    backgroundColor: "{colors.bar}"
    typography: "{typography.third}"
    rounded: "{rounded.square}"
    height: "48px"
  tier-block:
    typography: "{typography.figure}"
    size: "32px"
  game-row:
    backgroundColor: "{colors.bar}"
    typography: "{typography.third}"
    rounded: "{rounded.square}"
    padding: "8px 12px"
    height: "56px"
  kit-key:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "6px"
  kit-key-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
  build-tab:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 10px"
  build-tab-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
  verdict-tile:
    backgroundColor: "{colors.bar}"
    typography: "{typography.figure}"
    rounded: "{rounded.square}"
    padding: "14px 14px 16px"
  call-better:
    backgroundColor: "{colors.ally-blue}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    padding: "4px 8px"
  call-worse:
    backgroundColor: "{colors.enemy-rose}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "4px 8px"
  plate-title:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    rounded: "{rounded.square}"
    padding: "18px 14px 12px"
  plate-body:
    backgroundColor: "{colors.bar}"
    textColor: "{colors.dim}"
    padding: "10px 14px 12px"
  run-chip:
    backgroundColor: "{colors.ally-blue}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    padding: "3px 7px"
  badge-chip:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "1px 6px"
  rarity-common:
    textColor: "{colors.dim}"
    typography: "{typography.label}"
    padding: "3px 7px"
  rarity-rare:
    backgroundColor: "{colors.line}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    padding: "3px 7px"
  rarity-epic:
    textColor: "{colors.text}"
    typography: "{typography.label}"
    padding: "3px 7px"
  rarity-legendary:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "3px 7px"
  earlier-patch-head:
    backgroundColor: "{colors.bar}"
    typography: "{typography.third}"
    padding: "0 14px"
    height: "44px"
  timeline-row:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.square}"
    padding: "6px 10px"
    height: "40px"
  timeline-call:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "2px 6px"
  respawn-label:
    backgroundColor: "{colors.enemy-rose}"
    textColor: "{colors.ground}"
    typography: "{typography.third}"
    padding: "7px 10px"
  pace-track:
    backgroundColor: "{colors.bar}"
    padding: "14px 16px"
  overlay:
    backgroundColor: "{colors.ground}"
    padding: "8px 10px"
  skill-glow:
    backgroundColor: "{colors.on-air-red}"
    rounded: "{rounded.square}"
    width: "2px"
  chip-mock:
    backgroundColor: "{colors.mock-amber}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "3px 8px"
---

# Design System: Crit

## Overview

**Creative North Star: "The Broadcast Booth"**

Crit is produced like an esports broadcast of the player's own session. A score bug runs across the top, the Now tab is a live tally that relabels itself to the League client's phase, and each phase gets its stage: splash art behind a huge condensed caps title, with the facts set as lower thirds beneath it. Everywhere else the app is standings graphics: flat, square bars stacked 2 to 4px apart on a near-black ground, each carrying a name plate and one big number, so the art and one red signal carry the energy.

Density is high and wordless. The system speaks in labels and numbers rather than sentences: a lower third reads FORM / FRESH, a verdict tile reads 66% beside BETTER, a champion row reads S, a portrait, AHRI / MID and 52.4%. Body copy in Segoe UI Variable is reserved for the few places a sentence is needed (the one thing, a goal, a habit's advice, a patch line) and never runs longer than 72 characters. Choices are made by pressing what you see: toolbars, toolbar grids and portrait pickers, never a dropdown.

The world rejects the category default it replaced: a navy sidebar app with gold trim and every feature as a page of equal weight. Crit leads with the moment, not the menu.

**Key Characteristics:**
- A score-bug top bar with the logo's red block and a live tally tab.
- Stages: champion splash art in the player's own skin under a left-to-right ground scrim deepest in the text's corner, with a display title and lower thirds.
- Two-tone lower thirds (light label block plus dark value block) as the signature device, also stood on end as badge plates and set as the champion kit's stat captions.
- Standings rows: a tier block, a portrait name plate and a hero number per row, 2px apart.
- One game row everywhere a game is listed, opening one game detail under it.
- Saira Condensed caps for names, numbers and labels; Segoe for the rare sentence.
- Square corners, flat bars, no shadows.
- One on-air red, used for the live moment and nothing else; blue for ally, win and better, rose for enemy, loss and worse.
- Toolbars (joined rows and grids of choices) and portrait pickers instead of dropdowns.
- Riot's own lane icons where a role is scanned, words where it is read.

## Colors

A near-black broadcast ground, three stepped bar tones, one on-air red and a blue/rose pair for sides and outcomes.

### Primary
- **On-Air Red** (`on-air-red`): the tally light. The logo's block, the Play button, the Next game button, the Now tab's tally dot and its calling pulse, the ready-check tally, the player-acting slot in champ select, the first import action (shown only during champion select), the overlay's top rule and next-skill key, the skill glow's ring on League's own button, the loading sweep, and the one thing after a game. Hover deepens to **Hot Red** (`on-air-red-hot`), and the searching Play button stripes between the two.

### Secondary
- **Ally Blue** (`ally-blue`): fills for your side and good outcomes: a win result chip, an S tier, a buff verdict, a BETTER call, a running-streak chip on a badge plate or the goal's tile, a met goal pip, a MET call, a taken skill rank, the ready-check Play (its tone stepping a shade deeper and back) and Accept, the ready-check bar's bottom rule, the update banner, sparkline strokes and the player's own line on the live screen's pace.
- **Ally Blue Ink** (`ally-blue-ink`): the same meaning as text on dark: win rates above even, a better verdict's hero number, the overlay's gaps when ahead (CS above the usual, a clear faster than the fastest), links, your team's lane icons, a FRESH or WARMED UP form and the frame of its reason, a VICTORY title.

### Tertiary
- **Enemy Rose** (`enemy-rose`): the enemy side, losses, nerfs, D and C tiers, a WORSE or MISSED call and its hero number, behind-pace goals and the overlay's gaps when behind, the lane opponent's name over the item they just finished, warnings, errors, a DEFEAT title, a COLD, TILTED or TIRED session form and the frame of its reason, the enemy's lane icons, the live screen's RESPAWN label, deaths and objectives lost. Rose fills carry Ground text; Blue fills carry white.

### Neutral
- **Broadcast Ground** (`ground`): the page, table header backing, the search field and region tag, the detail well under an opened game row, the inked text on light label blocks.
- **Bar** (`bar`): every panel, section, standings row, tile and rundown row, the score bug, the value half of a lower third, a badge plate's body.
- **Raise** (`raise`): controls, toolbar buttons, slots, chips, kit stat values and suggestion rows sitting on a bar; a row's hover.
- **Raise Hover** (`raise-hover`) and **Line Hover** (`line-hover`): the default control's hover fill and border.
- **Line** (`line`): 1px rules between rows and around controls, and the shared edges inside a toolbar; the Rare rarity block and the Common rarity outline.
- **Paper** (`text`): primary text, the label half of a lower third, a badge plate's title, the Legendary rarity block and the Epic outline, the active tab underline, every selected segment, kit key or portrait, the overlay's next item on the path and the parts the gold in hand covers, the focus ring.
- **Dim** (`dim`): inactive tabs and segments, labels, table headers, meta lines, a badge plate's description, the badges still to earn, the session's game count beside the form, the live screen's expected line (dashed) and its times.
- **Mock Amber** (`mock-amber`): the MOCK STATS badge only, so placeholder data is never mistaken for real numbers.

### Named Rules
**The On-Air Rule.** Red means now: the thing that is live or the one thing to press this moment. It never decorates a static page, a heading or a chart. If nothing on screen is live or pressable right now, the screen carries no red except the CRIT block.

**The Sides Rule.** Blue is your side and a good outcome, rose is the enemy and a bad one, on every surface. Colour is never the only signal: results also say W or L, tiers carry their letter, buffs, nerfs and verdict calls carry an arrow and a word (BETTER, WORSE, SAME).

**The Selected Is Paper Rule.** Whatever is chosen (a segment, a region, a kit key, a build, a portrait, a goal kind) flips to a Paper fill with Ground text. Selection never uses red or blue.

## Typography

**Display Font:** Saira Condensed, self-hosted at 400 and 700 (with Bahnschrift, Arial Narrow)
**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui)

**Character:** A condensed broadcast face in caps against the native Windows text face. Saira carries every name, number and label at broadcast weight; Segoe carries the rare sentence quietly.

### Hierarchy
- **Display** (700, clamp(56px, 8vw, 96px), 0.85): stage titles only: QUEUE UP, the picked champion, VICTORY or DEFEAT. The Play button sets its label at 40px, a picked champion at 56px and the in-game stage at 64px from the same face.
- **Figure** (700, 52px, 0.85): the hero number of a verdict tile. The same role runs smaller as the standings win rate (22px), a build tab's win rate (24px), the kit key letter (30px), fingerprint axes (40px) and throw drops (36px).
- **Headline** (700, 24px, 1.05, caps): page and panel headings; a champion page title runs at 44px.
- **Title** (700, 18px, 1.05, caps): section headings such as YOUR CHAMPIONS; pool card names run at 24px, badge plate titles at 28px (22px inside a game).
- **Third** (17px, 1, caps): lower-third text, standings rows (400) and earlier-patch heads. The label block tracks at 0.04em; the value block is bold.
- **Body** (400, 14px, 1.45): sentences and meta lines; paragraphs cap at 72ch and wrap `pretty`; meta drops to 13px in Dim. Weights are never synthesised: Saira ships at 400 and 700 only.
- **Label** (700, 12 to 15px, 0.04 to 0.06em, caps): nav tabs (15px), segmented controls and pickers (14px), table headers, tile labels, region codes, rundown labels, verdict calls, position tags, overlay row labels (12 to 13px).
- **Micro** (700, 11px, caps): the smallest Saira there is, only inside a chip or on an icon's corner: badge chips, the SECONDARY tag, step numbers, a portrait's level. Nothing in Segoe goes under 12px; the footer sits at 12px in Dim.
- **Tracking** is four tokens by role, never a one-off value: `--track-display` 0.01em (stage and plate titles), `--track-name` 0.02em (names and numbers), `--track-label` 0.04em (labels of 14px and up, lower-third label blocks), `--track-micro` 0.06em (caps labels under 14px).

### Named Rules
**The Caps Means Data Rule.** Names, numbers and labels are Saira caps; sentences are Segoe sentence case. Never set a sentence in Saira caps, never set a stat in Segoe.

**The Tabular Rule.** Numbers that line up hold still. The self-hosted Saira Condensed carries no tabular figures, so `tabular-nums` does nothing on Saira numbers and must not be relied on there: Saira columns hold still by fixed column widths (the standings set the win-rate column at 140px and every later number column at 110px) and right alignment. `tabular-nums` is still set wherever numbers sit in a column or tick, and it takes effect on Segoe text (the overlay's rows, meta strips).

## Layout

The window defaults to 1100 by 720 and the main column caps at 1440px, padded 20px top and 24px sides. A 20px gap separates major blocks; bars inside a cluster sit 4px apart, like stacked broadcast graphics, and standings and game rows stack 2px apart. Tile grids (verdicts at 220px minimum, badge plates at 190px, boards at 260px, build tabs at 280px) auto-fill with 4px gutters.

Home splits 2:1: the QUEUE UP stage (at least 320px tall) on the left, the rundown column (goal, last game, patch for you) on the right with 8px between rows, the rows sharing the stage's height. Below, each full width so the first game rows show in the opening window: five champion cards (136px tall), the five latest game rows, the best picks for the player's role as five bars on the cards' columns, then one bar of four links to the rest of Crit, split by 1px Line rules. Champ select splits roughly 1:1.25, the draft beside the picked-champion stage and its panels. Games is the full list of game rows, the chosen game (or the latest) open under its row. In game, the Now tab is a live screen for a second monitor: the stage, then the live board (the pace across the top, the timeline in the left column, the badges, items and deaths in the right, 20px apart), then the build and the lane, then both teams. After a game, the result stage, the goal and badges shelf, both teams and the review stack 20px apart; an opened game's detail runs the same order under its row. A profile is its header and ranks, then, on the player's own profile, Your year, Your badges, Your duels, Your champions and Your form, then the game rows. The champion page caps at 980px and stacks 20px apart: the champion's stage (at least 248px, a 64px title, the way back in its top corner, the title and tags in Dim caps, then one lower third per role), the build, the pace, the kit. A role third is its name on a Raise block, then the win rate (Ally Blue Ink above even, Rose below) and the pick rate, each before a 12px Dim label; the picked role's name block is Paper, and the build and pace follow it, so the build carries no role row there.

Responsive steps: at 1180px the home split narrows to 1.7:1; at 1000px the stage takes the full width, the rundown puts the goal across and the two rows side by side under it, the champion cards and the best picks scroll sideways, and the links go two across; at 900px champ select and the in-game body stack with the picked champion first; under 760px the live board is one column, the badges and items before the timeline and the deaths after it. Table headers stick under the 52px score bug.

## Elevation & Depth

Flat. Depth comes from three tonal steps (ground, bar, raise) and from imagery: splash art sits under a ground-coloured scrim that runs from solid on the left to 15% on the right, darkened further in the bottom-left corner where the stage's text sits so a light splash keeps it legible, and portrait cards fade to ground at the bottom. Side tints (7 to 9% blue or rose mixed into Bar, or into Raise for the timeline's rows) mark teams, match results and whose moment a line of the timeline is. The overlay's widgets float as 86% ground panels over the game. The skill glow is the one glow, and it lifts nothing of Crit's: a soft red edge around League's own ability button, marking the key to press now. Popovers sit 4px below their trigger with no shadow; the region grid is a toolbar grid whose Line frame is its edge.

### Named Rules
**The Flat Bar Rule.** A surface is lifted by stepping its tone, never by a shadow or a glow. The skill glow is not a surface: it marks a button in the game.

## Shapes

Square. Bars, panels, lower thirds, plates, tiles, the Play button, stages and cards have no radius. Controls take a barely-there 2px corner; a toolbar is one control, so only its outer corners take it and its buttons meet square. The tally dot is the only circle. Rules are 1px Line; the active tab carries a 3px Paper underline inset 10px from each side; each overlay widget carries a 3px red top rule; the skill glow is a square 2px red ring on the frame of League's square ability button; the ready-check bar a 2px blue bottom rule. The current player's row in a lineup and your draft slot take a 1px Paper outline inset 1px. Icons are drawn for Crit on a 24 grid with a 2px square-capped stroke in currentColor, the timeline's tower, inhibitor and epic-monster glyphs among them. The five lane icons are Riot's own position icons, the ones the League client draws (CommunityDragon's `rcp-fe-lol-static-assets` `svg/position-*.svg`), kept in the app as their paths on Riot's 34 grid and filled with currentColor so they take a team's colour or flip with a selected segment: Top, Mid and Bot are the map with their lane solid and the rest at Riot's 50%, Jungle and Support solid.

## Components

### Logo
A Paper C and an exclamation mark on a red block: the strike that cuts the C's mouth leaves the exclamation standing beside it. The cut, the exclamation and the block's trailing edge all lean 15 degrees; the block's left edge stays vertical with the C's spine. The slant is the logo's alone and no surface in the app takes it. The files are in `docs/brand/`, drawn by `docs/brand/build.py`, which also writes the app's icons and the site's favicons; change the script, never a file by hand.
- **Symbol** (`crit-symbol.svg`): the block with 28 units of red around the mark on a 256-unit height. Red and Paper on any ground. One-colour versions (`-black`, `-white`) cut the mark out of the block.
- **Icon** (`crit-icon.svg`): the same block in a square, for the app icon. At 48px and under the small cut (`crit-icon-small.svg`) takes over: heavier strokes and a wider gap between the C and the exclamation, so the two stay apart at 16px.
- **Wordmark:** CRIT in drawn caps as tall as the C, the corners cut 14 units and the R's leg on the same lean. Ground on light, Paper on dark (`-on-dark`).
- **Lockups:** horizontal, the wordmark 44 units right of the block and level with the C; stacked, the wordmark as wide as the block and 32 units under it.
- **Clear space:** the width of the exclamation's stem on every side. Smallest sizes: 16px for the icon, 20px tall for the symbol, 24px tall for the horizontal lockup.
- **Never** redraw the mark in another colour than red, Paper, black or white, set the block upright or leaning the other way, round its corners, show the mark without its block, or set the name beside it in a font.

### Buttons
Blunt and loud when live, quiet otherwise.
- **Shape:** square for broadcast actions (0px); default controls at 2px.
- **Play:** On-Air Red, white Saira 40px caps, 72px tall, a filled play triangle. Hover goes Hot Red, press nudges down 1px. While the player can queue it wears the session's form as a 14px light down its left edge, like a broadcast console's: Ally Blue when fresh or warmed up, Paper when steady, Rose when cold, tilted or tired; never disabled. It is the one block on a side in the app: the button is a control, not a card, and the light is its state. Searching animates diagonal red stripes; ready check turns Ally Blue, stepping a tone deeper and back each second, with a Decline beside it. With the League client closed it reads OPEN LEAGUE in the same red, without the light or the triangle, then OPENING LEAGUE at half strength, like any disabled button, until the client answers. Two role rows stack beside it, 4px apart: each a toolbar of a 1ST or 2ND tag and the five lane icons (named and titled with the role) over an 80% ground backing. With nothing saved they start on the player's main and second role.
- **Next game:** the after-game Play: On-Air Red, Saira 20px caps, 10px 20px.
- **Default:** Raise fill, 1px Line border, 34px tall, Segoe body text; hover steps to Raise Hover and Line Hover over 150ms.
- **Link:** Ally Blue Ink text, underline on hover. A lower third that opens something (the player's name on the home stage) is a link too: its value block steps to Raise on hover.
- **Disabled:** 50% opacity, default cursor, and nothing else. A feature that cannot work yet (the Boards tab, Sign in with Riot, Put this game on the boards, the Insights blocks) is shown switched off with no sentence explaining why.

### Toolbars, Grids and Pickers
The system's only way to choose. No dropdowns.
- **Toolbar:** a group of choices is one control, one `.segmented` rule. A 1px Line frame with the 2px corner holds Raise buttons 1px apart, so they share Line edges and meet square; Saira 14px caps in Dim, lifting to Paper text on hover; the selected one flips to Paper with Ground text. Used for the Champions role row (lane icon and word) and its full-width rank row, the Play role rows, the Boards tabs (lane icon and word) and the build's role row.
- **Toolbar grid:** the same toolbar set in rows: the region grid (five across, its own popover under the search field's region tag) and the goal card's two-across goal kinds.
- **Portrait picker:** wrapping 4px-apart buttons, each a portrait inset 3px beside a Saira 14px caps name; the selected one flips to Paper. Used on Boards and Insights to pick a champion. It wraps, so it stays separate buttons.

### Lower Thirds (signature)
The broadcast caption. A light Paper label block in Ground caps beside a Bar value block in bold caps, both 17px Saira with no gap and no radius: RANK / EMERALD II, CS/MIN / 5.1. Values take Ally Blue Ink or Rose when they are an outcome. The form third's value is always a form word, FRESH, COLD, WARMED UP, STEADY, TILTED or TIRED: a fresh or warmed-up session's reads Ally Blue Ink; a cold, tilted or tired one turns the label block Rose with a warning sign and its value Rose. A form taken from the player's record has its reason under the third: one 13px sentence a reason on an 85% Ground backing with a 1px frame, Ally Blue when the player wins more, Rose when less. Beside it, never inside it, a Dim 13px Saira caps label names which game of the session the next one is: GAME 2 THIS SESSION. While the League client is closed, a third of its own follows the player's name and rank thirds on the home stage, saying since when they stand: LAST SEEN / 2 H AGO. It is a third and not a bare label so it reads over the splash art. Thirds group with 8px between them and sit under stage titles, atop panels, as a team's caption over a scoreboard, and as the champion page's pace: three rows of thirds, each under a Dim 13px Saira caps label. WIN RATE BY GAME LENGTH has one third per game length (BEFORE 20:00 to 35:00 ON) with the champion's win rate, Ally Blue Ink from 50% and Rose below it, leaving out a length with too few games. ITEMS USUALLY DONE BY has FIRST ITEM, SECOND ITEM and THIRD ITEM with the usual time. YOUR GAMES has RECORD (games WON and LOST, then the win rate in the outcome colour) and CS A MINUTE with a YOU and a USUAL value block split by a 1px Ground rule. YOU, the player's own CS a minute over the first 20 minutes, turns Ally Blue Ink with an up arrow above the middle half of players and Rose with a down arrow below it; before the player has games there, the row is FARM and its third carries USUAL alone.

### Score Bug and Now Tab
- **Bar:** 52px tall, sticky, Bar fill with a 1px Line bottom. The logo's horizontal lockup opens it at the bar's full height, the red block flush with the bar's left edge and the wordmark in Paper on the Bar, 14px before the first tab; player search, Settings and the account sit right.
- **Tabs:** Saira 15px caps in Dim; hover lifts to Raise; the current tab turns Paper with a 3px underline. The tabs on the right run the bar's height too, so their underline sits on its foot.
- **Account:** the last thing on the bar, named Profile: the signed-in player's profile icon at 32px in a 1px Line frame that turns Paper on hover and while their profile is open. Without a player, or before the patch data loads, a drawn figure stands in the frame.
- **Now tab:** its label is the client's phase (HOME, CHAMP SELECT, IN GAME, AFTER GAME). During a live phase a 9px red tally dot breathes every 1.6s. If the player browses away during a live phase, the tab fills with an 18 to 34% red wash on a 2.4s pulse until they return.
- **Player search:** a region tag (Saira 13px region code and a chevron on Ground) fused to a Ground Riot ID field and a Raise search button, square where they meet. Pressing the tag opens the region grid.

### Ready-Check Bar
A full-width Bar strip under the score bug with a 2px Ally Blue bottom rule: the red tally, MATCH FOUND in Saira 20px caps, a square Ally Blue ACCEPT in 17px caps and a DECLINE. Once accepted it reads as a dim meta line.

### Stages
Splash art cropped at 70% 20% behind the ground scrim (70% 10% on the pick and in-game stages, which run wide and so crop from the top of the art, where a splash keeps its champion's face), content bottom-aligned with 32px padding (24px below 1180px; none on the left on Home, where the art fades into the ground and the text starts on the same line as the sections under it): display title, lower thirds, then the action. The art is the player's champion in a skin: the one they wear now, or in place of the default the one they wore in the most of their recorded games (the latest on a tie). A chroma has no art of its own, so it shows as the skin it colours. The loading stage holds 320px (see Loading In); champion select's pick stage 240px with a 56px title; the in-game stage 280px with a 64px title, the player's numbers now as thirds (K / D / A, CS, GOLD, VISION, LEVEL, never the game clock, which the game shows itself, and first a RESPAWN third with a Rose label and Rose countdown while dead), the goal third and running badge chips. Both keep what the moment needs above the fold of the 1100 by 720 window: in champion select the build tabs, the imports and the keystone, in game the pace and the first lines of the timeline and the items. The after-game result stage holds 300px with the title in the outcome colour and the player's own line as thirds: the champion and length, K / D / A, CS with CS a minute, and vision (CS a minute and deaths for a game without a scoreboard).

### Loading In and Under Construction
- **Loading in:** the in-game stage before the game answers, so the screen does not change shape when it does: the player's champion art, a lower third holding the on-air tally and LOADING IN, the champion's name as the title, the focus goal, and the 3px loading sweep pinned to the stage's foot. Under it both teams as champion select left them, side by side in the team rows' blue and rose. With no champion select seen, the title reads LOADING IN on a bare stage.
- **Under construction:** a bare stage with no art, hatched at -45 degrees in the line colour at 45% (2px every 24px) over the bar colour; a lower third reading UNDER CONSTRUCTION and the feature's name as the stage title, with no word on what it will do or why it is shut. Inside a page, the lower third alone with the feature's name. Never a disabled control with no explanation, and never a date.

### Standings (Champions list)
One bar per champion and role, 48px tall, 2px apart, Saira 17px. Columns: a Dim place number, a 32px square tier block carrying a 19px letter centred in a 48px column, a name plate (a 40px portrait beside the 20px bold name over a 12px Dim role led by its 14px lane icon, the pair centred on the portrait; the whole plate opens the champion, the name underlines on hover), the hero win rate at 22px bold (Ally Blue Ink when above even, Rose when below, Dim when the row has no tier), then pick and ban. No games column: pick already says how often a champion is played, and a raw count reads as a sample size. Row hover steps every cell to Raise. Number headers are sort buttons: a 14px arrow before the label, hidden at rest, half-visible on hover, solid when active; pressing the active one flips its direction. The header cell carries `aria-sort`.

### Champion Kit
Five keys in a five-across grid, 4px apart, one tab each (P, Q, W, E, R) in a `tablist`: a 48px ability icon beside a 30px key letter over a 13px Dim ability name. The picked key flips to Paper. Under it, one Bar panel (the `tabpanel`): Riot's own clip of the picked ability in a 16:9 window up to 400px wide on a Ground backing, a muted loop that plays only for the picked key, all five loaded with the page so a pick starts on its first frame with no wait (its still under reduced motion, the 88px icon where Riot has no clip), then the heading as a Paper letter block beside the name at 30px, Cooldown, Cost and Range as lower thirds whose value block is Raise with per-rank steps split by 1px Bar rules and a Dim unit, and the description in Segoe.

### Build Tabs
The champion's builds as a `tablist` over the picked one: the main build first, then up to three alternatives that differ in keystone or first legendary, auto-filled at 300px and 4px apart. Each tab is a 36px keystone, the four core items at 26px in buying order, and the win rate at 24px bold over its games in Dim 12px caps; the main one carries a MAIN chip in Paper. The picked tab flips to Paper and its chip to Ground. The runes, spells, items and skill order below, and the imports, are the picked build's. Win rates stay Paper: a tab is a choice, not a verdict.

### Build Body
The picked build under its tabs, in two parts: what is set before the game (RUNES, SPELLS), then what is bought and levelled in it (START, CORE, SKILLS). Each section sits under its own label in Dim 13px Saira caps, 8px above it, sections 20px apart. Stacked in champion select's narrow column; from 760px of body width the parts sit side by side under one 1px Line rule, 24px either side of a 1px Line rule between them. Each kind of icon holds one size.
- **Runes:** a tree per style. Each heads its runes with its 20px style icon and 15px bold caps name. The keystone leads the primary tree at 48px with a 20px bold name on a Raise block; the other runes follow at 28px with 15px caps names, centred in their tree's icon column so every name lines up; the shards are smallest, 20px with 13px names under a Dim SHARDS. The two trees sit side by side with the shards under the secondary, and take three columns from 1280px of body width.
- **Spells and starting items:** Raise tiles 4px apart, a 32px icon inset 4px beside a 15px bold caps name.
- **Core items:** the buying path, left to right: 40px icons over 12px caps names, a Ground step number (1 to 4) on each icon's top corner and a Dim arrow between.
- **Skills:** MAX in Dim beside the max order at 18px bold, then the eighteen levels across, 2px apart on Raise, a rank taken at a level filled Ally Blue with the level on it.
- Item and spell tiles keep a Bar square while their image loads, so nothing shifts.

### Verdict Tiles
One finding per Bar tile, auto-filled at 220px: a Dim label, the win rate as a 52px hero (Ally Blue Ink when better, Rose when worse), a call chip beside it (BETTER on blue with an up arrow, WORSE on rose with a down arrow, SAME on Raise in Dim), a Dim label with the rate it is measured against, and on a habit one plain sentence on what to do about it; the call itself is never said again in words. Used for Insights and for Your form on the player's own profile, where the form third and its reasons come first and the tiles group under YOU WIN MORE, YOU WIN LESS and NO DIFFERENCE.
- **Goal verdict:** how the focus goal went in one game, a verdict tile on a game's badge shelf: a Dim FOCUS GOAL label, the number the game reached as a 40px hero with a MET call on blue or MISSED on rose, the goal as a Dim label, and, after a game that extends a run, the blue N IN A ROW chip. It sits on the shelf's subgrid in two parts, so its number lines up with the plates' titles and the goal with their text.

### Badge Plates
A lower third stood on end, collected on a shelf (auto-filled at 190px, 4px apart, rows aligned by subgrid). The title block is Paper with Ground Saira 28px caps and a ×count; the body below is Bar with the rarity label, a Dim 13px description and, at its foot, the running-streak chip (Ally Blue, white Saira 13px caps, N IN A ROW). A game's own shelf (after the game and in its detail) leads with the goal's verdict tile and sets the plates at a 22px title over a Bar body. In a game row they appear as small Paper badge chips (11px caps), two at most and a +count.
- **Rarity label:** the first line of the body, only when the rarity is known. The tier is a 13px Saira caps label, beside how often ranked players earn the badge as a plain figure: 1 IN 1,400 GAMES, or a percentage from 1 in 3 up. Rarity steps up in tone, never in colour: Common is Dim text in a Line outline, Rare a Line block with Paper text, Epic Paper text in a Paper outline, Legendary a Paper block with Ground text. The word always names the tier.
- **Still to earn:** under the shelf, the badges the player has not earned sit unlit. Each tier gets one Bar row with its rarity label once, then each badge's name in 15px Dim Saira caps with its share at 13px, the most often earned first. The name's tooltip says what the badge takes.

### Rundown Rows
Bar rows at least 64px tall: a vertical Saira label in Dim reading bottom-up behind a 1px rule, a portrait, a bold name with a result chip, a meta line, and a chevron.

### Goal Card
A Bar card padded 12px 14px. Editing shows the goal kinds as a two-across segmented grid in Saira 14px caps and a 72px number field; set, it reads FOCUS GOAL with the goal, a blue N IN A ROW streak and a strip of 24 by 8px result pips (Ally Blue when met, Raise when missed).

### Game Rows and the Game Detail
One row for every list of games (Home's recent games and every profile's history), built from one shape that the player's records and Riot's record of a game both map into. Home's recent games and the player's own profile, the Profile section, show one list of their games: the client's match history, their profile on the stats server and their recorded games, newest first, each game once. Nothing on screen says where a game came from. A Bar bar at least 56px tall, 2px apart, tinted 9% blue on a win and rose on a loss, Saira caps throughout. Columns: the square W or L result chip (a dash for a remake or an unseen end; a remake fades to 60%), a 40px square skin tile with its level tag (the skin the player wore in their own recorded games, the default in a profile's, since Riot's match history carries no skins), the 17px bold champion name over a 12px Dim meta line (the role led by its 14px lane icon as in the standings, the queue, badge chips), two 18px spells stacked, K / D / A at 16px over the KDA ratio, CS over CS a minute, six 22px item slots and the trinket, the length over how long ago, then a Dim chevron. A number Crit does not know is left out, not dashed: a recorded game takes its score and level from the scoreboard it kept and shows its build only when the client's match history or the stats server holds the game, a game Crit did not record shows no level tag, and one recorded before Crit kept scoreboards shows its deaths in place of the score. Under 720px of list width the spells, items and queue drop. The meta line wraps rather than clip a badge chip; chips are set solid at 11px so a row with badges holds the height of one without. The champion's name is the button and the whole bar presses it; hover lifts the bar 4% toward Paper and underlines the name.
- **Detail:** pressing a row opens the detail under it, on a Ground well padded 12px 0 24px, and turns the chevron. The player's own recorded game shows its shelf (the goal's verdict tile and badge plates, when it has either), both teams from the scoreboard it kept, then its review (clear splits, boards, the one thing, clips, note, deaths), 20px apart, with or without the stats server. A game of the player's without a kept scoreboard (one Crit did not record, or one recorded before Crit kept scoreboards) shows both teams from the client's match history, else Riot's record while the stats server answers. A game Crit did not record has no shelf and no review. Another player's game shows Riot's record. Every list starts closed; only a game opened from elsewhere (Home's rows open the player's profile on that game, with a right chevron) starts open, scrolled to.
- **Teams:** one table for both sources (the player's recorded scoreboard, Riot's record), two Bar tables tinted blue or rose, the player's team first, each captioned by two lower thirds (VICTORY or DEFEAT / K / D / A, GOLD / total). Rows are Saira 15px caps: a 32px skin tile with its level tag, spells, the name as a link, the champion as a link, K / D / A, CS, gold, damage (to champions), items as 22px slots; the two number columns' headers say what they count in a tooltip. The table stops there so a row reads at a glance. The player's row carries the Paper outline. A number the game did not show is left out with its column: a scoreboard read from the live game has no gold or damage column, no gold lower third and no spells, and keeps vision, its one other number, as a column with no tabs, and an unseen end reads SCORE in place of the result. The tiles show the skin each player wore in the player's own games; Riot's match history carries no skins, so other games show the default.
- **Charts:** when the game showed two or more numbers past the table's, SCOREBOARD and CHARTS tabs drawn as the top bar draws its own (Saira 15px caps in Dim, the current one Paper over a 3px underline) sit at the right end of the first team's lower thirds, on their line, and Charts puts in the tables' place both teams' lower thirds on one line, each led by an 8px block in the colour of its bars, over a grid: Bar panels at least 230px wide, 8px apart, padded 10px 12px 12px, one a number (damage to champions, gold earned, damage taken, damage to towers, damage to objectives, vision score, wards placed, wards destroyed), headed by a 13px Dim caps label. Each panel is ten rows 2px apart, the player's team over the other with 8px between, in lane order so a player sits in the same place in every chart: a 20px champion tile, an 8px square bar on a Raise track (Ally Blue or Rose, Dim when no side is the player's), the value in Saira 14px bold in a fixed 40px column. All ten bars share one scale from zero; the largest fills its track. The player's row carries the Paper outline and a Paper value; the others' values are Dim. A row's tooltip names its player.

### Profile Header and Ranks
The avatar at 96px with LEVEL 412 fused under it, a Paper block in Ground Saira 13px caps (a lower third stood on end); beside it the name at 44px with the tag in Dim, then the region as a Dim 13px caps label. Each rank is a Bar tile, auto-filled at 300px: the queue as a Dim label, the tier as a 40px caps hero, the LP at 17px bold beside a 6px Raise track filled Paper to the LP and a Dim 13px label of what is left (46 LP TO GOLD I; the LP alone from Master up), then the record with the win rate in Ally Blue Ink from 50% and Rose below. Your duels on the player's own profile is lower thirds only, with no red.

### Lineups
Champion select and the in-game teams list one row per player, at least 46px tall with a 1px Line top rule on a 7% blue or rose tint. Each row opens with the player's lane as a 20px lane icon in the team's colour, named for the role, where the game shows it; then a 32px square skin tile beside the champion name, then the pick state or the player's name and rank. The tile is the skin each player wears: teammates' chosen skins in champion select (enemies show the default there, as the client hides their skins until the game loads), every player's skin in game. The lane plan's opponent takes the same tile at 28px.

### Draft Help
Under the build in champion select (alone in its column until the player has a champion), each part its own Bar panel, 12px apart. The bans alone stand first in the column, above the pick stage and the build, so they show without a scroll. While the player bans: a BAN / lane lower third beside up to three ban chips, each with why in Dim: YOUR USUAL BAN, YOU ARE 4–9 AGAINST, LEE SIN WINS 44.0% AGAINST (the champion the player plans to play), its win rate in the lane, or nothing when it is there for how often the lane bans it. A press hovers the ban in the client. Until the player locks their champion in: PICKS FOR YOU, its heading beside a Dim lane label, then up to three Raise rows 2px apart, a short standings list: a 40px portrait, the 20px name over a 12px Dim label saying why the pick stands there and what the number is measured against (WIN RATE VS WUKONG for an enemy the draft shows, WIN RATE WITH AHRI for a teammate, or WIN RATE AS TOP with neither) and, when it applies, a BALANCES YOUR DAMAGE chip outlined in Ally Blue, then the win rate at 22px. A pick the patch has too few games on reads NO WIN RATE YET THIS PATCH and carries no number. The win rate stays Paper: a pick is a choice, not a verdict. The whole row hovers the champion in the client's champion select, for the player to lock in, and lifts to Raise Hover; without a pick left to show it on, it opens the champion. When a ban takes the champion the player had planned or hovered, the pick stage stays in its place without the build: the splash drains to grey over 600ms, a Live Red slash crosses it, the stage jolts once (420ms), the name dims with a Live Red strike-through and a Live Red BANNED tag stamps in beside it. It plays once and holds, drained, until the player selects another champion; reduced motion shows the held state at once. Once the player locks in, the picks go; their notes against the likely lane opponent and TEAM SHAPES stay. Team shapes opens with a damage split for each team that shows three champions (see Damage Split), then its short sentences in Segoe.

### The Clock
A Bar panel among the draft help panels, above Team shapes, and in the live screen beside the lane. An h3, one sentence in Paper at most 60ch wide, then a three-column table with tabular figures: the game length as the row header, "Your five win" and "Their five win" right-aligned. Column heads are 12px display caps in Dim; rows sit on 1px Line rules. Both numbers are Dim at regular weight; where the teams stand a point or more apart the higher one is Paper and bold, so weight carries the lean, not colour. In a running game the row of the current length has a Paper header and a NOW tag: 12px display caps, white on Live. Under the table, at most two Dim lines, each opening with the champion in Paper bold. The panel is absent, not empty, until both teams show three champions.

### Damage Split
How a team's damage divides by type, in Team shapes and above the items of Against their five. A 12px display-caps label in Dim (YOUR TEAM'S DAMAGE, THEIR DAMAGE), one 8px bar in three parts 2px apart, then the shares in words at 13px: the whole percent in bold with tabular figures, the type after it in Dim. Physical is Paper, magic Ally Blue (Ally Blue Ink for its number), true damage Dim; the words carry the split without the colours, and true damage is left out of the words under half a percent. It is absent, not empty, until three champions of the team have damage on record.

### Against Their Five
A Bar panel in the live screen under Items. An h3, one Dim line naming the enemy five's armor and magic resist, the enemy five's damage split when it is known, then one Raise row an item, 2px apart: the 40px icon, the name in 16px bold display caps, the price in Dim at the right, and under the name one line a change, the label in Dim at the left and its numbers in Paper bold with tabular figures at the right ("135 to 154 (+14%)", "−14%"). No colour marks a change as good; the sign and the words carry it. The rows keep the build's order and none is marked as the one to buy; the row whose armor or magic resist takes the most off their damage for its gold says so under its name in 12px bold display caps in Dim ("Takes the most off their damage for its gold"), a fact among the choices. The panel is absent until the scoreboard shows the enemy team.

### How the Game Went
In the game review, above the one thing. An h4, one 16px sentence in Paper, then the moments in the order the game went, drawn as the deaths list draws its rows: Raise rows 2px apart, the time in 16px bold display type with tabular figures, one bold line, one Dim line of what happened, and "Watch from" as a link on its own line. Each row has a 3px left rule: blue where the player's team gained or the lane was ahead, rose where it lost or was behind, Line when even; the words say the same, so the rule is never the only signal. Under the moments, a three-column table as the clock draws its own (12px display caps heads in Dim, 1px Line rules): the number, this game, the player's usual on the champion, the better of the two in Paper and bold. The section is absent, not empty, when Riot's record of the game is not there.

### Crit's Predictions
On the patch page above the changes. An h3, one Dim sentence saying what the table compares (and, once predictions carry a size, how close they usually land), then one 48px Bar row per changed champion, 2px apart, under 12px Dim caps heads, 17px Saira with tabular figures:
- **Champion:** a 32px icon, the name and a Dim lane; it opens the champion.
- **On the patch before:** the win rate in Dim.
- **Predicted:** a chip for the way it goes (UP 0.5 on Ally Blue, DOWN 0.7 on Enemy Rose, EITHER WAY in a Line outline; no number until predictions have a size), then the predicted win rate in Paper bold.
- **On the patch:** the win rate in Paper bold with its games in Dim 13px Segoe, or "No games yet".
- **Day by day:** a 120 by 28 line chart in Paper at 1.5px over the predicted win rate as a dashed line and the win rate before as a Line rule; the pointer reads a day. A dash with fewer than two days.
- **Result:** AS PREDICTED in Paper or NOT AS PREDICTED in Enemy Rose, by whether the win rate went the predicted way, or TOO CLOSE TO TELL in Dim when it moved less than chance and the patch's own drift would move it; then how far it is from the predicted one in Dim ("0.2 off"). Words, never colour alone.
Under the rows, one line a past patch: "11 of 14 clear moves on 16.23 went the way Crit said."

### Earlier Patches
A list of 44px Bar heads 4px apart, each the patch in Saira 17px caps with a chevron; an open head steps to Raise and its notes sit under it on the ground, lined up with the current patch's notes, 16px above the next head.

### Duels
A challenge is the one thing in Crit that takes the whole window: a scrim over the app and a card cut on the diagonal, live red for the challenger's half and blue for the player's, each name in display type at 44px, an italic VS between them with a red and a blue offset shadow. The halves slide in from their sides and the VS stamps down, once; with reduced motion nothing moves. Under them the terms as plain chips, a 4px red bar running out over the minute, a red Accept, a quiet Decline and the seconds left. Champion portraits show only when the duel is set to champions. The after-game composer is a bar with a red left rule: the red "Duel <name>" button, then segmented choices for the rule and the champions and a checkbox for the runes. The Duels page leads with a red-topped panel: the season's name in display type before the player joins, their points at 72px once they have. Then the red button, Join <month> or Find a duel (outlined and pulsing slowly while waiting, disabled until the season is on), with where the season is beside it in one line, then tables: head to head, the season's standings, past seasons. The player's own standings row is tinted red. Red here means a duel and nothing else on these screens.

### Cards / Containers
- **Corner Style:** square.
- **Background:** Bar on Ground; Raise for nested slots.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** none on panels; rows separate with 1px Line top rules.
- **Internal Padding:** 14px for home sections and tiles, 16px for live panels, 12px 14px for the goal card.
- **Champion cards:** full-bleed art in the skin the player wears most on that champion, under a fade to ground: the 24px Saira name, then the games in 13px caps on the left and the win rate at 20px bold on the right (Ally Blue Ink at even or above, Rose below); the art scales 4% on hover.
- **Best picks:** Bar bars 4px apart, a tier block and a 36px portrait beside the 17px bold name over the win rate at 15px.

### Chips and Tiers
- **Result chip:** a square Saira letter, W in Ally Blue with white, L in Rose with Ground.
- **Tier badge:** 24 by 22px Saira letter (a 32px square with a 19px letter in the standings). S solid blue, A blue outline, B Raise, C rose outline, D solid rose; an unsure tier goes Dim.
- **Patch chip:** Raise with a portrait and an up or down arrow, Ally Blue Ink for a buff, Rose for a nerf.
- **Mock badge:** Mock Amber, Ground Saira 13px caps.

### Tooltips
One panel for every hover, and the only one: nothing carries a native `title`. Raise fill in a 1px Line Hover frame, square, 8px by 10px padding, at most 320px wide, no shadow. It sits 4px under what it describes, centred on it, goes above when there is no room below, and stays 8px inside the window. It shows after the pointer rests 150ms, at once when moving on from another tooltip within 400ms, and on keyboard focus; it leaves with the pointer or the focus, on Escape, a press or a scroll. It fades in over 120ms, not under reduced motion, and never takes the pointer.
- **Text:** a plain fact (Victory for a W, Champion level, a column's full name) is one line of 13px Segoe.
- **Card:** a head of the name in 17px bold Saira caps with a Dim 14px fact on the right (an item's price), then 13px Segoe sentences, 6px apart. Runes and badges are a name over one sentence. A shard's sentence is what it gives (+10% Attack Speed).
- **Item card:** 280px wide so it holds its shape while the store's text arrives under the name. The purpose in Dim, then the stats in 15px Saira caps, Dim, each number in Paper right-aligned in its own 5ch column, then each passive under a 1px Line rule: its name in 14px bold Saira caps, a Dim 12px ACTIVE beside one the player triggers, and its sentence in Segoe.
- **Champion and spell cards:** a champion's portrait says its name; a summoner spell's icon is a card of its name, its cooldown in Dim on the right, and what it does. Every item, champion, rune and spell picture is drawn by one icon component, so each carries its tooltip wherever it appears. A picture that fails to load leaves a Bar square of its size.

### Loading, Failed and Empty
Every region that waits on data uses the same three states.
- **Loading:** Bar blocks 2px apart, sized to the rows about to replace them (a lineup is two 332px blocks, a build six 64px rows), so the page holds its shape when the data lands. Each block breathes between Bar and Raise over 900ms, alternate blocks 120ms behind; reduced motion holds them still. What is loading is named for a screen reader only.
- **Failed:** one plain sentence in Enemy Rose that says what did not load, and a Try again button beside it where trying again can help. Never the error's own text: the reason goes to the log.
- **Empty:** a 17px bold Saira caps line in Dim saying what is missing, then one Segoe sentence, at most 72ch, on what fills it (play a game, add a friend). General, not a walkthrough.

### Toast
How an action the player took went, when the result would otherwise appear nowhere: a lower third at the foot of the window, centred, 20px up. A Paper DONE label, or a Enemy Rose FAILED label, beside a sentence in Paper on Raise in a 1px Line Hover frame. It rises 150ms, stays five seconds, at most three stack 4px apart, and it never takes the pointer. Progress stays inline beside its button; only the result is a toast.

### Tabs
One component for every row where one thing is picked and a panel changes: the boards, a champion's builds, the ability kit. Each keeps its own look; the behaviour is shared. A click or Left and Right pick, wrapping at the ends, Home and End jump, and Tab leaves the row from the selected tab.

### Sortable Columns
A number column's header is a button: the first press sorts high to low, the next low to high. The active header is Paper with a 14px arrow showing the direction; the others show a half-strength arrow on hover. The tier list is always sorted; a game's two lineups sort together by one column, and a third press puts them back in lane order. K / D / A sorts by kills and assists per death. Rows without the number go last.

### Line Charts
One component draws every small line: a call's day by day, the live screen's pace, a champion's CS curve. Lines share one scale; rules (the call, the patch before) are drawn under them. The pointer reads the first line: a 1px Dim vertical rule marks the nearest point and a tooltip says it (Day 3 · 49.7%, or 12:00 · 96 · expected 88).

### Inputs / Fields
- **Style:** Raise fill (Ground inside the score bug and for notes), 1px Line, 2px corner, 34px tall.
- **Focus:** a 2px Paper outline offset 2px on every focusable element; caret and native accents are red.

### Settings
A page at most 760px wide: the h2 beside a PLAYER lower third naming whose settings they are, then one Bar panel a group (OVERLAY, APP), each headed by a Dim 13px Saira caps label. A setting is one row under a 1px Line rule, with 12px above and below it: its name in Saira 16px bold caps, over one Dim 13px Segoe line saying what it does (every setting has one), and its control at the right. Every control is a toolbar: ON / OFF for a switch, the choices themselves otherwise (FAINT / NORMAL / SOLID), the pressed one in Paper; never a checkbox, a slider or a dropdown. A long row of choices (the eleven ranks) takes the full width under its words and wraps. An action is a default button at the right (Reset positions), its answer in Dim beside it. There is no Save: a press is kept. The way in is an 18px sliders icon at the right end of the score bug, a tab without a word, named Settings and underlined like a tab while the page is open.

### Groups
A page of Bar panels, one a group, at most 760px wide. Each has an h3 with the group's name (or "With" and its members) beside a default button to name it, which turns the heading into a text field and Save (the name is the one the group's members share, and nothing marks it as shared); a record line in Paper with tabular figures, its run after it in Dim; then a table as the clock's: player, role, and what they play as 24px portraits with the name and won–lost in Dim. Below, an h4 in the table head's caps over the lineups played more than once (24px portraits, names and won–lost in Dim), then one Paper line of each member's best pick, the composition reading after it in Dim. No colour marks a win or a loss.

### Story Cut
The one place Crit draws outside its window: a 1080 by 1920 video frame. The game fills it; a Ground shade rises over the bottom third; on it, the play in Live red Saira 64px caps, the champion in Paper Saira 132px caps, and the score bug's red block with CRIT in Paper below. 72px side margins. Nothing else is drawn: no stats, no border.

### Navigation
The score bug is the only navigation. Tabs scroll horizontally when they overflow, with no scrollbar, and narrow their padding to 10px below 1180px.

### Live Screen
The Now tab in game, read on a second monitor beside the game and sent once a game second; what changes most comes first.
- **Pace:** two Bar tracks side by side, CS and GOLD (gold earned). Each leads with a lower third, the overlay's gap (an arrow and a number in the side colour outside the middle half of players, a signed Paper number or "Even" inside it) and a Dim 13px EXPECTED with the expected number now, after a 14px Dim dash that names the line. Under it a 72px line from the first minute to now, both on one scale from zero over a 1px Line baseline: the player's in Ally Blue at 2px, the expected dashed in Dim. No axes, no ticks.
- **Timeline:** a Bar panel of rows 2px apart, newest first, as tall as the column beside it (at least 320px) and scrolling inside itself, so a long game never pushes the build, lane and teams below out of place. Each row is 40px of Raise, tinted 9% blue for the player's side (a kill, an assist, an objective taken) and 9% rose for the enemy's (a death, an objective lost), plain for an item built: a Dim 15px time in a fixed 44px column, a 28px mark on Ground (the champion's tile in the skin they wear, the item's icon, or a drawn tower, inhibitor or monster glyph in the side's colour, an X for a death to a turret or monster), then the words in 15px Saira caps (KILLED ZED, ASSIST ON ORNN, KILLED BY KINDRED in Rose, TOOK OCEAN DRAGON, LOST A TOWER in Rose, BUILT ECLIPSE) and calls: Paper chips with Ground 12px caps (DOUBLE KILL, PENTAKILL, ACE, STOLEN), Rose outlined on the enemy's rows (2 ON YOU). Voidgrubs one team took together are one row.
- **Badges:** the shelf of plates, one per badge the game has proven for good. A new plate wipes up into place over 700ms on the default ease, like a lower third going to air, once; under reduced motion it is simply there. Nothing sounds and nothing shows on the overlay.
- **Items:** the build path the overlay follows as 84px Raise tiles 4px apart: a Ground step number, the 40px icon, the 12px caps name and, at 15px, when the item came (Dim "–" before; HELD for one held when Crit began watching). The next item takes a 1px Paper outline; the ones after it wait at 35%. Under it NEXT as a lower third with the item, the gold still to go in Dim caps (GOLD IN HAND once covered), and its parts as the overlay prices them: 28px icons with the price, Paper outlined where the gold in hand covers it, held ones at 35%.
- **Deaths:** DEATHS with the count in Dim, then each death newest first on Raise as the after-game review reads it: the time, KILLED BY or EXECUTED, and its causes as a Dim list in Segoe.

### Overlay
Six compact score bugs over the game, each a window of its own that the player drags where they look for it: YOUR NUMBERS, LANE, JUNGLE, BUILD, DEATH RECAP and POWER SPIKES. Each is predictable: it always shows the same kind of thing in the same rows, and a row with nothing to say holds its place with a Dim dash; no widget ever swaps one kind of line for another mid-game. None shows over the loading screen, nor does the skill glow: they come with the game's first second. Each is an 86% Ground panel under a 3px red top rule, 220px wide, built from one line shape. Until the player moves them they stand at the top right in two columns, 8px apart: your numbers, lane, jungle and build in the right one, which ends above the minimap, and the death recap and power spikes in the one to its left. A widget never opens over another: one that would goes under it, or a column further left once the screen ends. Each line is a 12px Saira caps label in Dim at a fixed 72px, a 15px Saira caps hero (22px for CS/MIN and RESPAWN), then at most a gap and a 12px Saira caps detail in Dim. No line outgrows the panel: its trailing detail, or a long name, gives way with an ellipsis. A gap to a mark is an arrow and a number: Ally Blue Ink with an up arrow when ahead, Rose with a down arrow when behind, signed and uncoloured when even, "Even" when level. A widget with no line to show is not there at all; while Tab is held its name alone stands in, in the label's style, so it can still be placed.

Your numbers, top to bottom:

- CS/MIN 5.8.
- The focus goal, its state as the label in the side colours: BEHIND 68 / 70 CS BY 10:00.
- CS 50, a Rose down arrow and 8, EXPECTED 58: the player's CS against the middle of players on the champion and role at this second, from the player's first CS or the first players usually have by then; the arrow and colour come only outside the middle half.
- VISION 9 all game, with its gap to USUAL 11 from 3:00 once five of the player's own recorded games in the role reach this moment: the middle of their latest ten there, the arrow and colour only outside their middle half. The CS row likewise stays when there is no usual to stand against, as the number alone.

Lane, the same two rows all game:

- LEVEL 5, a Rose down arrow and 1, KINDRED 6: the player's level against the lane opponent's on the Tab scoreboard, all game, a blue up arrow when ahead and EVEN when level; the name gives way before the level does.
- LANE CS 21, a Rose down arrow and 39, KINDRED 60: the player's CS against the lane opponent's. The game tells CS in tens and Crit counts on between them, so a gap under ten is signed and uncoloured. A jungler has no CS row here, only the level: the game does not tell an enemy jungler's CS.

Jungle, for junglers only (the widget is absent in other roles), the same three rows all game:

- FIRST CLEAR from the first second: 0/6 with a Dim BEST 3:25.1 (their fastest full clear) before the first camp; then the latest camp's time, 2:50.5, a blue up arrow and 1.6 s against the same camp of their fastest full clear, and a Dim 4/6; then the clear's own time, 3:23.4, with its gap, which stays for the rest of the game. A clear that ends short keeps its last camp's time and count.
- NEXT CAMP IN 0:40 and NEXT BUFF IN 2:58: each row counts down to the soonest one back, with a Dim THEN 3 MORE while others follow, and holds a dash while none is due. A countdown starts as its camp dies; the buff row runs all game, the camp row for the first clear's camps. One number a row, never a list of clock times.

Power spikes, empty until one comes, then two rows a spike for 20 seconds:

- SPIKE in Rose, then the lane opponent's name: SPIKE DIANA.
- What it is, labelled: FINISHED, the item's 20px icon and its name (NASHOR'S TOOTH) for a legendary item; REACHED LEVEL 6 with a Dim ULTIMATE (ULTIMATE UP at 11 and 16) when their ultimate comes or grows. Only what the Tab scoreboard shows.

Build:

- The next skill key in red, and the skill max order.
- NEXT ITEM with the item's 24px icon in a Paper outline and its name at 17px, the build line read first; under it GOLD 1,050 TO GO, or IN HAND in Ally Blue ink once the gold covers it; then the item's recipe parts as 20px icons with their price, missing ones cheapest first, then held ones at 35%; every part the gold in hand covers takes a Paper outline and Paper price.
- The build path as 28px squares where owned items fade to 35% and the next one gets a Paper outline.

Death recap, a widget of its own that is only there while the player is dead (the others stay as they are): RESPAWN 0:24 counting down in 22px, KILLED BY KINDRED (or TURRET OR MONSTER), then only what the after-game review's reading of the death finds, ENEMIES 2, LEVEL 6 with a Rose down arrow and 2, KILLER 8, UNSPENT 1,450 GOLD, then the focus goal when it is about deaths. Nothing celebrates and nothing animates.

Each widget sits at 55% opacity and lets the mouse through until Tab is held; then all of them come to full opacity, show a move cursor and can be dragged, each on its own. Each keeps its own place between sessions.

The skill glow is one more window, on the game's own HUD: while a skill point waits, a square 2px On-Air Red ring sits on the frame of League's Q, W, E or R button for the skill to level, with a soft red edge inside and out. It breathes from 55% to 25% opacity over 2s, and holds still at 55% under reduced motion. It never takes the mouse or the focus, carries no letter (League's button already shows its key), and is gone the moment the point is spent. It appears for every player with nothing to set up, placed from the game's window and League's own resolution, window mode and HUD scale settings; in exclusive fullscreen it does not appear, and nothing says so.

### Interface Language
The words are part of the graphics. Labels and numbers over sentences. No statistics vocabulary: no ranges, intervals, "likely", sample sizes or "not enough games"; a number is shown or it is not. Never name the stats server, configuration or environment variables, and never mention that player names are hidden. A feature that cannot work yet is disabled, not explained.

## Do's and Don'ts

### Do:
- **Do** keep On-Air Red for what is live or what to press now: the logo's block, Play, Next game, the tally, the acting slot, live-phase actions.
- **Do** set facts as lower thirds: a Paper label block beside a Bar value block, 17px Saira caps.
- **Do** lead a row or tile with one hero number in Saira, coloured by the Sides Rule.
- **Do** use Saira Condensed caps for names, numbers and labels, and Segoe UI Variable for sentences.
- **Do** write labels and numbers instead of sentences; when a sentence is needed, keep it plain and under 72ch.
- **Do** pair every colour signal with a letter, arrow or word (W/L, tier letter, buff/nerf arrow, BETTER/WORSE).
- **Do** offer choices as toolbars, toolbar grids or portrait pickers, with the selected one in Paper.
- **Do** use a lane icon where a role is scanned (role pickers and filters, lineups, a standings role line) and the word where it is read (headings, sentences, lower thirds); an icon alone carries the role's name.
- **Do** hold Saira number columns still with fixed column widths, since Saira has no tabular figures.
- **Do** keep corners square (2px on form controls only) and surfaces flat, stepping Ground, Bar, Raise for depth.
- **Do** draw icons as authored 24-grid SVGs with a 2px square-capped stroke; lanes are the exception, Riot's own position icons filled in currentColor.
- **Do** keep mock data badged in Mock Amber.
- **Do** disable a feature that cannot work yet at 50% opacity with no explanation.
- **Do** honour reduced motion: the tally, calling pulse, search stripes, the ready-check pulse and loading sweep stop, the skill glow holds still, ability clips hold on their still, and a badge plate comes onto the live screen's shelf without its wipe.
- **Do** show each champion in the skin its player wears, and the player's own champion in the skin they wear most in place of the default.

### Don't:
- **Don't** use red on static pages, headings, chart marks, selected states or decoration.
- **Don't** use dropdowns or native selects.
- **Don't** use statistics jargon (ranges, intervals, "likely", sample sizes, "not enough games").
- **Don't** mention the stats server, environment variables, or name hiding anywhere in the interface.
- **Don't** add a sentence explaining why a feature is switched off.
- **Don't** use colour stripes down the side of cards, rows or callouts. The Play button's form light is the one exception: a control's state, not decoration.
- **Don't** use gradient text.
- **Don't** use glyph or emoji icons, an icon font, or a lane icon of Crit's own drawing: lanes are Riot's.
- **Don't** round the buttons inside a toolbar; only its outer corners take the 2px.
- **Don't** add shadows or glows to lift a surface.
- **Don't** round bars, panels, lower thirds, plates or broadcast buttons.
- **Don't** set sentences in Saira caps or stats in Segoe.
- **Don't** rely on `tabular-nums` to align Saira numbers.
- **Don't** return to the navy-and-gold sidebar look this system replaced.
- **Don't** colour rarity the loot way (gold, purple, blue): tiers step from Dim to Paper so blue keeps meaning your side.
