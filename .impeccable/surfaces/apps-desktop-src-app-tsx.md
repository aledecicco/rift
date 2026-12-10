---
version: 1
slug: "apps-desktop-src-app-tsx"
primary_target: "apps/desktop/src/App.tsx"
related_targets: ["apps/desktop/src/Overlay.tsx"]
---

## Scope

The Rift desktop app (main window and in-game overlay). Mode: Operate. Redesign: the old navy-and-gold look is discarded.

## Audience and job

League players on Windows, all three groups in PRODUCT.md. Rift follows the client's phase (idle, champ select, in game, after game) and leads with what that moment needs. The player can browse away; Rift stops following until they go back to the live phase from the nav. No needless text: labels and numbers, not sentences.

## Direction contract

THESIS: Rift runs the player's session like an esports broadcast: it cuts to the live phase on its own. It refuses the category default of a navy sidebar app with every feature as a page of equal weight.

OWN-WORLD: Broadcast graphics. Ground #0c0d12, bars #16171f/#1d1f2a, an on-air red #ff2d55 only for live state and the Play action, ally/win blue, enemy/loss rose. Saira, self-hosted and condensed, in caps for names, numbers and labels; Segoe UI Variable for body text. Square-cornered bars, two-tone lower-third labels (a white block plus a colour block), tabular numbers.

STORY: The player opens Rift and sees their next game: Play, their rank and LP, their form, goal, champions, recent games, and the patch for them. In champ select it cuts to the draft and imports; in game, to the lobby and the lane; after, to the one thing.

FIRST VIEWPORT: Score-bug top bar: a red RIFT block, then the Now tab (its label is the live phase, with a red tally dot), then Champions, Games, Insights, Boards, Patch; player search and account on the right. Idle home: a huge QUEUE UP stage on the left two-thirds, with rank and form as lower thirds; a rundown column on the right (goal, last game, patch for you, top champion). Below: your champions, recent games, tier peek, features.

FORM: Broadcast (impeccable's pick, my grounded candidate 1 of 7; the roll assigned candidate 7, Stat Back, and the user chose the pick). seed:e738be9ffb825c8f

Signature: the Now tab is a live tally. When the client's phase changes, it relabels and Rift cuts to it, unless the player browsed away, in which case the tab pulses until they return.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
