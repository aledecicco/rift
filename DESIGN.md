---
name: Rift
description: A light League of Legends companion that runs the player's session like an esports broadcast.
colors:
  ground: "#0c0d12"
  bar: "#16171f"
  raise: "#1e202b"
  line: "#2b2d3b"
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
  button-next-game:
    backgroundColor: "{colors.on-air-red}"
    textColor: "{colors.text}"
    rounded: "{rounded.square}"
    padding: "10px 20px"
  button-default:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
    height: "34px"
  segmented-active:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
  input-field:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
    height: "34px"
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
    padding: "0 18px"
  nav-tab:
    textColor: "{colors.dim}"
    typography: "{typography.label}"
    rounded: "{rounded.square}"
    padding: "0 14px"
  nav-tab-active:
    textColor: "{colors.text}"
  panel:
    backgroundColor: "{colors.bar}"
    rounded: "{rounded.square}"
    padding: "16px"
  chip-mock:
    backgroundColor: "{colors.mock-amber}"
    textColor: "{colors.ground}"
    typography: "{typography.label}"
    padding: "3px 8px"
---

# Design System: Rift

## Overview

**Creative North Star: "The Broadcast Booth"**

Rift is produced like an esports broadcast of the player's own session. A score bug runs across the top, the Now tab is a live tally that relabels itself to the League client's phase, and each phase gets its stage: splash art behind a huge condensed caps title, with the facts set as lower thirds beneath it. The rest of the app sits on flat, square-cornered bars over a near-black ground, so the art and one red signal carry the energy.

Density is high and wordless. The system speaks in labels and numbers rather than sentences: a lower third reads FORM / FRESH, a rundown row reads LAST GAME beside a portrait and two numbers. Body copy in Segoe UI Variable is reserved for the few places a sentence is needed (the one thing, a goal, a patch line) and never runs longer than 72 characters.

The world rejects the category default it replaced: a navy sidebar app with gold trim and every feature as a page of equal weight. Rift leads with the moment, not the menu.

**Key Characteristics:**
- A score-bug top bar with a red RIFT block and a live tally tab.
- Stages: champion splash art under a left-to-right ground scrim, with a display title and lower thirds.
- Two-tone lower thirds (light label block plus dark value block) as the signature device.
- Saira Condensed caps for names, numbers and labels; tabular numbers everywhere numbers line up.
- Square corners, flat bars, no shadows.
- One on-air red, used for the live moment and nothing else; blue for ally and win, rose for enemy and loss.

## Colors

A near-black broadcast ground, three stepped bar tones, one on-air red and a blue/rose pair for sides and outcomes.

### Primary
- **On-Air Red** (`on-air-red`): the tally light. The RIFT brand block, the Play button, the Next game button, the Now tab's tally dot and its calling pulse, the player-acting slot in champ select, the first import action in champ select, the overlay's top rule and next-skill key, the loading sweep, and the one thing after a game. Hover deepens to **Hot Red** (`on-air-red-hot`), and the searching Play button stripes between the two.

### Secondary
- **Ally Blue** (`ally-blue`): fills for your side and good outcomes: a win result chip, an S tier, a buff verdict, a met goal pip, a taken skill rank, the ready-check Play state, the update banner.
- **Ally Blue Ink** (`ally-blue-ink`): the same meaning as text on dark: win rates, links, your team's positions, a VICTORY title.

### Tertiary
- **Enemy Rose** (`enemy-rose`): the enemy side, losses, nerfs, D and C tiers, behind-pace goals, warnings, a DEFEAT title, a tired session form.

### Neutral
- **Broadcast Ground** (`ground`): the page, the dark half of input groups, table header backing, the inked text on light label blocks.
- **Bar** (`bar`): every panel, section and rundown row, the score bug, the value half of a lower third.
- **Raise** (`raise`): controls, slots, chips and suggestion rows sitting on a bar.
- **Line** (`line`): 1px rules between rows and around controls.
- **Paper** (`text`): primary text, the label half of a lower third, the active tab underline, the selected segment fill, the focus ring.
- **Dim** (`dim`): inactive tabs, labels, table headers, meta lines.
- **Mock Amber** (`mock-amber`): the MOCK STATS badge only, so placeholder data is never mistaken for real numbers.

### Named Rules
**The On-Air Rule.** Red means now: the thing that is live or the one thing to press this moment. It never decorates a static page, a heading or a chart. If nothing on screen is live or pressable right now, the screen carries no red except the RIFT block.

**The Sides Rule.** Blue is your side and a good outcome, rose is the enemy and a bad one, on every surface. Colour is never the only signal: results also say W or L, tiers carry their letter, buffs and nerfs carry an arrow.

## Typography

**Display Font:** Saira Condensed, self-hosted at 400 and 700 (with Bahnschrift, Arial Narrow)
**Body Font:** Segoe UI Variable Text (with Segoe UI, system-ui)

**Character:** A condensed broadcast face in caps against the native Windows text face. Saira carries every name, number and label at broadcast weight; Segoe carries the rare sentence quietly.

### Hierarchy
- **Display** (700, clamp(56px, 8vw, 96px), 0.85): stage titles only: QUEUE UP, the picked champion, VICTORY or DEFEAT. The Play button sets its label at 40px and a picked champion at 56px from the same face.
- **Headline** (700, 24px, 1.05, caps): page and panel headings.
- **Title** (700, 18px, 1.05, caps): section headings such as YOUR CHAMPIONS; pool card names run at 24px.
- **Third** (17px, 1, caps): lower-third text. The label block tracks at 0.04em; the value block is bold.
- **Body** (400, 14px, 1.45): sentences and meta lines; paragraphs cap at 72ch; meta drops to 13px in Dim.
- **Label** (700, 12 to 15px, 0.05 to 0.06em, caps): nav tabs (15px), segmented controls (14px), table headers, rundown labels, position tags, overlay row labels (12 to 13px).

### Named Rules
**The Caps Means Data Rule.** Names, numbers and labels are Saira caps; sentences are Segoe sentence case. Never set a sentence in Saira caps, never set a stat in Segoe.

**The Tabular Rule.** Any number that sits in a column or ticks during play uses tabular figures.

## Layout

The window defaults to 1100 by 720 and the main column caps at 1440px, padded 20px top and 24px sides. A 20px gap separates major blocks; bars inside a cluster sit 4px apart, like stacked broadcast graphics.

Home splits 2:1: the QUEUE UP stage (at least 360px tall) on the left, the rundown column (goal, last game, patch for you, main champion) on the right with 8px between rows. Below sit five portrait champion cards (210px tall), then recent games and the tier peek at 3:2, then four feature tiles. Champ select splits roughly 1:1.25, the draft beside the picked-champion stage and its panels.

Responsive steps: at 1180px the home split narrows to 1.7:1, the lower columns stack and the features go two across; at 1000px the stage takes the full width and the rundown becomes a two-column grid; at 900px champ select stacks with the picked champion first. Table headers stick under the 52px score bug.

## Elevation & Depth

Flat. No shadows anywhere. Depth comes from three tonal steps (ground, bar, raise) and from imagery: splash art sits under a ground-coloured scrim that runs from solid on the left to 15% on the right, and portrait cards fade to ground at the bottom. The overlay floats as an 86% ground panel over the game.

### Named Rules
**The Flat Bar Rule.** A surface is lifted by stepping its tone, never by a shadow or a glow.

## Shapes

Square. Bars, panels, lower thirds, the Play button, stages and cards have no radius. Controls take a barely-there 2px corner. The tally dot is the only circle. Rules are 1px Line; the active tab carries a 3px Paper underline inset 10px from each side; the overlay carries a 3px red top rule. Icons are drawn for Rift on a 24 grid with a 2px square-capped stroke in currentColor.

## Components

### Buttons
Blunt and loud when live, quiet otherwise.
- **Shape:** square for broadcast actions (0px); default controls at 2px.
- **Play:** On-Air Red, white Saira 40px caps, 72px tall, a filled play triangle. Hover goes Hot Red, press nudges down 1px. Searching animates diagonal red stripes; ready check turns Ally Blue. Role selects stack beside it, 4px apart.
- **Next game:** the after-game Play: On-Air Red, Saira 20px caps, 10px 20px.
- **Default:** Raise fill, 1px Line border, 34px tall, Segoe body text; hover lightens fill and border over 150ms.
- **Segmented / tabs:** Saira 14px caps in Dim; the active segment flips to a Paper fill with Ground text.
- **Link:** Ally Blue Ink text, underline on hover.

### Lower Thirds (signature)
The broadcast caption. A light Paper label block in Ground caps beside a Bar value block in bold caps, both 17px Saira with no gap and no radius: RANK / EMERALD II, CS/MIN / 5.1. Values take Ally Blue Ink or Rose when they are an outcome. A tired session turns the label block Rose. Thirds group with 8px between them and sit under stage titles or atop panels.

### Score Bug and Now Tab
- **Bar:** 52px tall, sticky, Bar fill with a 1px Line bottom. A red RIFT block at 24px opens it; player search and account sit right.
- **Tabs:** Saira 15px caps in Dim; hover lifts to Raise; the current tab turns Paper with a 3px underline.
- **Now tab:** its label is the client's phase (HOME, CHAMP SELECT, IN GAME, AFTER GAME). During a live phase a 9px red tally dot breathes every 1.6s. If the player browses away during a live phase, the tab fills with an 18 to 34% red wash on a 2.4s pulse until they return.

### Stages
Splash art cropped at 70% 20% behind the ground scrim, content bottom-aligned with 32px padding (24px below 1180px): display title, lower thirds, then the action.

### Rundown Rows
Bar rows at least 64px tall: a vertical Saira label in Dim reading bottom-up behind a 1px rule, a portrait, a bold name with a result chip, a meta line, and a chevron.

### Cards / Containers
- **Corner Style:** square.
- **Background:** Bar on Ground; Raise for nested slots.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** none on panels; rows separate with 1px Line top rules.
- **Internal Padding:** 14px for home sections, 16px for live panels, 12px 14px for the goal card.
- **Champion cards:** full-bleed portrait art, 24px Saira name over a fade to ground, a Ground stat strip; the art scales 4% on hover.

### Chips and Tiers
- **Result chip:** a square Saira letter, W in Ally Blue with white, L in Rose with Ground.
- **Tier badge:** 24 by 22px Saira letter. S solid blue, A blue outline, B Raise, C rose outline, D solid rose; an unsure tier goes Dim.
- **Patch chip:** Raise with a portrait and an up or down arrow, Ally Blue Ink for a buff, Rose for a nerf.
- **Mock badge:** Mock Amber, Ground Saira 13px caps.

### Inputs / Fields
- **Style:** Raise fill (Ground inside the score bug), 1px Line, 2px corner, 34px tall. Selects carry an authored chevron.
- **Focus:** a 2px Paper outline offset 2px on every focusable element; caret and native accents are red.

### Navigation
The score bug is the only navigation. Tabs scroll horizontally when they overflow, with no scrollbar, and narrow their padding to 10px below 1180px.

### Overlay
A compact score bug over the game: an 86% Ground panel under a 3px red top rule, 12px Saira caps row labels at a fixed 72px, a 22px CS figure, tabular numbers, the next skill key in red, and the build path as 28px squares where owned items fade to 35% and the next one gets a Paper outline.

## Do's and Don'ts

### Do:
- **Do** keep On-Air Red for what is live or what to press now: the RIFT block, Play, Next game, the tally, the acting slot, live-phase actions.
- **Do** set facts as lower thirds: a Paper label block beside a Bar value block, 17px Saira caps.
- **Do** use Saira Condensed caps for names, numbers and labels, and Segoe UI Variable for sentences.
- **Do** write labels and numbers instead of sentences; when a sentence is needed, keep it plain and under 72ch.
- **Do** pair every colour signal with a letter, arrow or word (W/L, tier letter, buff/nerf arrow).
- **Do** keep corners square (2px on form controls only) and surfaces flat, stepping Ground, Bar, Raise for depth.
- **Do** draw icons as authored 24-grid SVGs with a 2px square-capped stroke.
- **Do** keep mock data badged in Mock Amber.
- **Do** honour reduced motion: the tally, calling pulse, search stripes and loading sweep stop.

### Don't:
- **Don't** use red on static pages, headings, chart marks or decoration.
- **Don't** use colour stripes down the side of cards, rows or callouts.
- **Don't** use gradient text.
- **Don't** use glyph or emoji icons, or an icon font.
- **Don't** add shadows or glows to lift a surface.
- **Don't** round bars, panels, lower thirds or broadcast buttons.
- **Don't** set sentences in Saira caps or stats in Segoe.
- **Don't** return to the navy-and-gold sidebar look this system replaced.
