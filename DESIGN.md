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

<!-- impeccable:design-map -->
Name: Crit
Colors: primary: on-air-red #ff2d55; secondary: ally-blue #4c8dff; tertiary: enemy-rose #ff6b81; neutral: ground #0c0d12; primary: on-air-red-hot #ff4d6d; secondary: ally-blue-ink #8db5ff (+8 more in the sidecar)
Fonts: Saira Condensed (display, figure, headline, title, third, label); Segoe UI Variable Text (body)
Type sizes: display clamp(56px, 8vw, 96px), figure 52px, headline 24px, title 18px, third 17px, body 14px, label 13px
Spacing: stack 2px, bar-gap 4px, tight 8px, card 14px, panel 16px, gap 20px, stage 32px
Radius: square 0px, control 2px, tally 50%
North Star: "The Broadcast Booth"
Rules:
- The On-Air Rule. Red means now: the thing that is live or the one thing to press this moment.
- The Sides Rule. Blue is your side and a good outcome, rose is the enemy and a bad one, on every surface.
- The Selected Is Paper Rule. Whatever is chosen (a segment, a region, a kit key, a build, a portrait, a goal kind) flips to a Paper fill with Ground text.
- The Caps Means Data Rule. Names, numbers and labels are Saira caps; sentences are Segoe sentence case.
- The Tabular Rule. Numbers that line up hold still.
- (+1 more)
Don't:
- Don't use red on static pages, headings, chart marks, selected states or decoration.
- Don't use dropdowns or native selects.
- Don't use statistics jargon (ranges, intervals, "likely", sample sizes, "not enough games").
- Don't mention the stats server, environment variables, or name hiding anywhere in the interface.
- Don't add a sentence explaining why a feature is switched off.
- Don't use colour stripes down the side of cards, rows or callouts.
- Don't use gradient text.
- Don't use glyph or emoji icons, an icon font, or a lane icon of Crit's own drawing: lanes are Riot's.
- Don't round the buttons inside a toolbar; only its outer corners take the 2px.
- Don't add shadows or glows to lift a surface.
- Don't round bars, panels, lower thirds, plates or broadcast buttons.
- Don't set sentences in Saira caps or stats in Segoe.
- Don't rely on `tabular-nums` to align Saira numbers.
- Don't return to the navy-and-gold sidebar look this system replaced.
- Don't colour rarity the loot way (gold, purple, blue): tiers step from Dim to Paper so blue keeps meaning your side.
Components (50): Logo, Buttons, Lower Thirds (signature), Ready-Check Bar, Stages, Standings (Champions list), Champion Kit, Build Tabs, Build Body, Verdict Tiles, Badge Plates, Rundown Rows, Goal Card, Lineups, Draft Help, The Clock, Against Their Five, Crit's Predictions, Earlier Patches, Duels, Chips and Tiers, Tooltips, Toast, Tabs, Sortable Columns (+25 more in DESIGN.md)
Map: docs/brand/
Map: docs/brand/build.py
Full: .impeccable/design-full.md (read a section when you need its detail)
