/** Phase 0 term hints (hover). The full codex arrives in Phase 1. */
export interface Term { term: string; def: string; tag: 'REAL' | 'SIMPLIFIED' | 'INVENTED' }

export const TERMS: Record<string, Term> = {
  GCR: { term: 'GCR: gross crane rate', tag: 'REAL', def: 'Container moves by one crane divided by the time from its first to its last move, including all delays. In this game hatch-cover moves are not counted as moves. Typical quoted range: 25-35 moves per hour.' },
  BMPH: { term: 'BMPH: berth moves per hour', tag: 'REAL', def: 'All container moves on a ship divided by its time alongside (all fast to departure). With one crane it is lower than GCR because it includes unlashing, lashing and idle time.' },
  WI: { term: 'Work instruction (WI)', tag: 'REAL', def: 'A single planned container move: which box, from where, to where, with which equipment. The atom of all work in a terminal operating system (TOS).' },
  COARRI: { term: 'COARRI', tag: 'REAL', def: 'EDI message the terminal sends the shipping line to confirm each container discharged from or loaded onto the ship.' },
  'MOVINS': { term: 'MOVINS / COPRAR', tag: 'REAL', def: 'MOVINS: stowage instructions from the line to the terminal. COPRAR: the discharge and load lists. Together they tell the terminal what to move.' },
  Rehandle: { term: 'Rehandle (reshuffle)', tag: 'REAL', def: 'An unproductive move: a box on top has to be moved out of the way to reach the one underneath. The yard\'s main cost.' },
  TP: { term: 'Transfer point (TP)', tag: 'SIMPLIFIED', def: 'Where a tractor parks next to the block so a reach stacker can lift a box off or onto its chassis.' },
  Hatch: { term: 'Hatch cover', tag: 'REAL', def: 'The steel lid over a ship\'s hold. Deck boxes sit on it. To work the hold, the deck must be cleared and the crane lifts the hatch cover onto the quay apron.' },
  Pool: { term: 'Holding area / pool', tag: 'SIMPLIFIED', def: 'Parking for tractors with nothing to do, and for tractors waiting for their turn under the crane. The crane works its sequence in order, so tractors must arrive in order.' },
  Starvation: { term: 'Crane starvation', tag: 'REAL', def: 'The crane waits for tractors. The crane is the most expensive machine in the terminal; anything that keeps it waiting (too few tractors, a slow yard) shows up as lower GCR.' },
  RS: { term: 'Reach stacker', tag: 'REAL', def: 'A mobile lifter with a telescopic boom. Cheap and flexible, but slow and it can only stack a few rows deep. Common at small terminals.' },
  STS: { term: 'STS crane', tag: 'REAL', def: 'Ship-to-shore gantry crane. Runs on rails along the quay; its trolley travels out over the ship and back over the lanes where tractors wait.' },
  Bay: { term: 'Bay-row-tier (BBRRTT)', tag: 'REAL', def: 'Ship slot address. Even bay numbers are 40-foot bays. Rows count out from the centreline (odd = starboard, even = port). Hold tiers 02, 04…, deck tiers 82, 84…' },
  Yardpos: { term: 'Yard position A-05-2-3', tag: 'SIMPLIFIED', def: 'Block A, bay 05, row 2 (counted from the aisle), tier 3. Real TOS formats vary.' },
};
