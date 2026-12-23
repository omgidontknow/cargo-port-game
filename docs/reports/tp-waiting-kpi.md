# What real terminals measure for tractors waiting at the yard (BACKLOG #66)

Owner question (2026-12-23): is "Waiting at TPs" (the average number of tractors waiting at the transfer points) a good, realistic measure? Wouldn't the number waiting for a TP, or the number waiting longer than an agreed norm, be better?

## What I found (2026-12-23)

The sources are mostly vendor dashboards and one operator's guide. I found no published industry standard for internal tractor waiting time.

| Measure | Who uses it | Source |
|---|---|---|
| Crane "hanging" time: time since the crane's last confirmed move. A rising value warns that the crane may be waiting for horizontal transport. | APM Terminals (operator), live ops guide | [Compass — Vessel Operations Page Guide](https://compass.apmterminals.com/docs/live-ops) |
| Crane delay causes: "waiting for discharge" (no truck to take the box), "waiting for load" (box not on the quay yet). | APM Terminals | same |
| All fast to first lift over 45 min flagged as non-productive time. | APM Terminals | same |
| Number of UTRs (yard tractors) queuing in a yard block; average truck idle time during yard congestion, by shift. | Tideworks (TOS vendor) | [Leveling up your terminal's KPIs and dashboards](https://tideworks.com/leveling-up-your-terminals-kpis-and-dashboards-for-terminal-performance/) |
| Total crane idle time and total driver waiting time (vehicles standing while waiting to be loaded or unloaded). | A terminal-control patent | [US patent 11110945](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/11110945) |
| Each quay crane's average wait for trucks. | A terminal simulation study | [Solving container terminals problems using computer-based modeling](https://arxiv.org/pdf/1407.6384) |
| Truck turn time, split into queue time and time in the terminal (external trucks). | US BTS port performance work | [BTS port metrics presentation](https://www.bts.gov/sites/bts.dot.gov/files/2024-08/PPFSWG%20071516%20Smith%20Port%20Metrics%20Presentation_0.pdf) |

## What this suggests
- The queue count is real: Tideworks dashboards show the number of yard tractors queuing per block. So "number waiting" is a recognised live measure. Our tile's average count is close to it.
- What terminals act on is the effect on the quay: crane idle or "hanging" time, with the cause recorded as waiting for horizontal transport or for the yard. The game already records crane waits by cause (tractor, yard, rail) for the debrief.
- I found no source for a published "waiting beyond an agreed norm" for internal tractors. Norms (service levels) are common for external trucks (turn time), but any figure for yard tractors would be INVENTED.

## Proposal (for the owner to choose)
1. **Live tile, "Yard queue":** the number of tractors waiting now at the TPs and in the yard queue (as Tideworks shows), with the longest current wait underneath ("longest 6 min, TP3"). REAL measure; replaces the average.
2. **Add a crane-side line to the Vessel tile or the crane lanes:** "STS2 waiting for the yard 4 min" (APM's hanging time with its cause). This is what links the yard to the ship.
3. **Optional, flagged INVENTED:** colour the longest wait against a 5 min norm, so it's clear when a wait matters.

Sources not yet checked against any terminal's own TOS documentation; vendor pages describe what their products can show, not what every terminal uses.
