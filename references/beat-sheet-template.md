# Beat sheet worksheet

Fill this BEFORE writing code. 30 fps. One row per spoken phrase. Frame = when the first word appears.

## 1. Script (VO)
Write 12-20 phrases, 3-7 words each, mark one `*keyword*` per phrase.

## 2. Beat table
| # | Frame | Phrase (with *keyword*) | Section label (header) | Hero visual event on this frame | HUD label (`// comment` + TITLE) | Counter / KPI change | SFX |
|---|---|---|---|---|---|---|---|
| 1 | 4 | Everyone's making *animated* reels | 01 · the hook | polaroids tossed (stagger 3 f) | - | - | whoosh x5 |
| 2 | 56 | but nobody's showing you *how.* | 01 · the hook | receipt slides up, HUD slams, stamp at 104 | NOBODY SHOWS YOU | - | hit x3, stamp |
| ... | | | | | | | |

Rules while filling:
- Gap between consecutive "hero visual events" 24-36 f. If a phrase is long, add a secondary event inside it
  (counter roll, annotation draw, cursor click, stamp).
- Every scene: at least one entrance, one emphasis (slam/stamp/brackets/ring), one continuous idle element.
- Put the strongest event exactly on the keyword's frame: keyword frame = phrase frame + index * gap.
- Each step section: badge pop (frame 0), dock (22-40), HUD title (28-40), hero object (40-70), interaction
  (cursor/typing/counter), confirmation (check/stamp), exit (last 8-12 f).

## 3. Scene table
| Scene id | start | end | bg | z | enters with | exits with | surviving object -> next scene |
|---|---|---|---|---|---|---|---|
| hook | 0 | 152 | cork | 3 | polaroids toss | board pulled down | - |
| roadmap | 142 | 295 | paper | 2 | envelope toss | halftone @284 | step grid (re-used in finale) |

## 4. Frame math helpers
- seconds -> frames: `E.sec(1.2) = 36`
- caption word k of phrase p appears at `p.f + k * gap`
- halftone at F: black frames F+9, F+10 -> end the old scene at F+11 and start the new one at F+11 (or one frame earlier)
- a 12-word phrase at gap 6 takes 72 f (2.4 s): split it.
