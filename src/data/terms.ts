/**
 * Codex v1: real terms, taught where an operator meets them (hover/tap anywhere, full list in the codex).
 * tag = how the GAME uses the term (REAL / SIMPLIFIED / INVENTED), see ASSUMPTIONS.md.
 */
export interface Term { term: string; def: string; tag: 'REAL' | 'SIMPLIFIED' | 'INVENTED'; cat: 'Quay' | 'Yard' | 'Gate' | 'EDI & documents' | 'KPIs' }

export const TERMS: Record<string, Term> = {
  // ---- quay
  STS: { cat: 'Quay', term: 'STS crane', tag: 'REAL', def: 'Ship-to-shore gantry crane. Runs on rails along the quay; its trolley travels out over the ship and back over the lanes where tractors wait.' },
  Hatch: { cat: 'Quay', term: 'Hatch cover', tag: 'REAL', def: 'The steel lid over a ship\'s hold. Deck boxes sit on it. To work the hold, the deck must be cleared and the crane lifts the hatch cover onto the quay apron.' },
  Bay: { cat: 'Quay', term: 'Bay-row-tier (BBRRTT)', tag: 'REAL', def: 'Ship slot address. Even bay numbers are 40-foot bays. Rows count out from the centreline (odd = starboard, even = port). Hold tiers 02, 04…, deck tiers 82, 84…' },
  WI: { cat: 'Quay', term: 'Work instruction (WI)', tag: 'REAL', def: 'A single planned container move: which box, from where, to where, with which equipment. The atom of all work in a terminal operating system (TOS).' },
  Pool: { cat: 'Quay', term: 'Holding area / pool', tag: 'SIMPLIFIED', def: 'Parking for tractors with nothing to do, and for tractors waiting for their turn under the crane. The crane works its sequence in order, so tractors must arrive in order.' },
  Starvation: { cat: 'Quay', term: 'Crane starvation', tag: 'REAL', def: 'The crane waits for tractors. The crane is the most expensive machine in the terminal; anything that keeps it waiting (too few tractors, a slow yard) shows up as lower GCR.' },
  CraneSplit: { cat: 'Quay', term: 'Crane split', tag: 'SIMPLIFIED', def: 'How a ship\'s bays are shared between the cranes working her. Each crane takes a run of neighbouring bays (cranes share a rail and can\'t pass), sized so they finish together. Planned before the ship arrives and changed on the night when a crane breaks down or joins. Here a berth supervisor keeps it, or you do once you move a bay.' },
  LongCrane: { cat: 'Quay', term: 'Long crane', tag: 'REAL', def: 'The crane with the most work time left. It sets when the ship is finished, so controllers feed it first and move bays off it when it runs late.' },
  BerthWindow: { cat: 'Quay', term: 'Berth window', tag: 'SIMPLIFIED', def: 'The time slot the terminal agreed with the line for the ship: she must be worked and away by then (the next ship, the tide, the pilot). Here: the time the last box must be off or on.' },
  // ---- yard
  RS: { cat: 'Yard', term: 'Reach stacker', tag: 'REAL', def: 'A mobile lifter with a telescopic boom. Cheap and flexible, but slow and it can only stack a few rows deep. Common at small terminals.' },
  Orders: { cat: 'Yard', term: 'Orders (reach stacker)', tag: 'SIMPLIFIED', def: 'The moves you have told your machine to make, worked top to bottom: rehandles and housekeeping as well as moves for vehicles at the TPs. A TP job is a vehicle asking for something; an order is what you tell the machine to do about it. In a real terminal each order is a work instruction (WI) sent by the TOS to the driver\'s in-cab screen (vehicle-mounted terminal, VMT); here you play both the planner and the driver.' },
  YardQueue: { cat: 'Yard', term: 'Yard queue', tag: 'SIMPLIFIED', def: 'Terminal tractors that leave the ship crane with a box before a transfer point is free wait in the yard queue, a buffer of 4 bays off the quay past the crane rail, and take the next free TP in order. The crane keeps working while there is room in the queue; once it is full, the crane waits. Real terminals have tractors queue at the block; where and how many here is invented.' },
  TP: { cat: 'Yard', term: 'Transfer point (TP)', tag: 'SIMPLIFIED', def: 'Where a tractor or truck parks next to the block so a reach stacker can lift a box off or onto its chassis. Every minute a vehicle waits here is a minute of a truck turn or a crane cycle.' },
  Yardpos: { cat: 'Yard', term: 'Yard position A-05-2-3', tag: 'SIMPLIFIED', def: 'Block A, bay 05, row 2 (counted from the aisle), tier 3. Real TOS formats vary.' },
  Rehandle: { cat: 'Yard', term: 'Rehandle (reshuffle)', tag: 'REAL', def: 'An unproductive move: a box on top has to be moved out of the way to reach the one underneath. The yard\'s main cost; one study found about two extra moves to collect one box from a full 21-box bay.' },
  Blocked: { cat: 'Yard', term: 'Blocked box', tag: 'INVENTED', def: 'Game measure of stacking quality: a box with a box on top that will probably leave later (an export under an import, an import under an export, a heavy export under a lighter one). Each is a likely future rehandle.' },
  Stacking: { cat: 'Yard', term: 'Stacking strategy', tag: 'REAL', def: 'Terminals group boxes by vessel, destination, size and weight class so the next ship can be loaded without digging. Exports are loaded heavy first, so heavy exports should end up on top. Imports leave in an order nobody knows: customers decide.' },
  Housekeeping: { cat: 'Yard', term: 'Housekeeping (pre-marshalling)', tag: 'REAL', def: 'Rearranging stacks in quiet periods so the next ship or the next trucks can be served without digging.' },
  // ---- gate
  Gate: { cat: 'Gate', term: 'In-gate / out-gate', tag: 'REAL', def: 'Where road trucks enter and leave. At the in-gate the box, documents, seal and appointment are checked and an EIR is issued; at the out-gate the visit is closed and a gate-out message goes to the line.' },
  OCR: { cat: 'Gate', term: 'OCR (gate cameras)', tag: 'REAL', def: 'Optical character recognition: cameras read container and truck numbers. Misreads are flagged (often by the check digit) and verified by a clerk, frequently a remote one, against the camera image.' },
  CheckDigit: { cat: 'Gate', term: 'Check digit (ISO 6346)', tag: 'REAL', def: 'The 11th character of a container number, computed from the other ten. A single wrong character almost always breaks it, which is how gate systems catch misreads and typos.' },
  VBS: { cat: 'Gate', term: 'VBS / truck appointment', tag: 'REAL', def: 'Vehicle booking system: truckers book a time slot to drop or collect a box. Coldharbour turns away trucks without an appointment (house rule: policies differ between terminals).' },
  Trouble: { cat: 'Gate', term: 'Trouble window / trouble ticket', tag: 'REAL', def: 'Where a truck goes when its transaction cannot be completed at the gate lane. About 5% of transactions at large US terminals, each adding up to an hour; most are preventable with better information before the truck arrives.' },
  Seal: { cat: 'Gate', term: 'Seal', tag: 'REAL', def: 'A numbered, tamper-evident lock on the container doors. The seal number on the door must match the documents; a mismatch may mean tampering and must be sorted out before the box is accepted.' },
  Booking: { cat: 'Gate', term: 'Booking (COPARN)', tag: 'REAL', def: 'The line\'s instruction to the terminal to expect an export box for a ship. No booking: the terminal does not know the box and will not accept it until the line sends one.' },
  VGM: { cat: 'Gate', term: 'VGM: verified gross mass', tag: 'REAL', def: 'SOLAS rule: the shipper must declare a container\'s verified weight before it is loaded. Some terminals refuse boxes at the gate without one ("no VGM, no gate-in"); Coldharbour sends them to the trouble window.' },
  Release: { cat: 'Gate', term: 'Import release', tag: 'REAL', def: 'An import box may leave only when customs, the shipping line (freight paid, bill of lading released) and the terminal (fees paid) have all released it.' },
  CustomsHold: { cat: 'Gate', term: 'Customs hold', tag: 'REAL', def: 'Customs has not released the box (or wants to scan or inspect it). It cannot leave the terminal; nothing the gate clerk can do tonight.' },
  LineHold: { cat: 'Gate', term: 'Line hold (freight hold)', tag: 'REAL', def: 'The shipping line blocks release, usually because freight or charges are unpaid. The trucker must sort it out with the line.' },
  TerminalHold: { cat: 'Gate', term: 'Terminal hold', tag: 'SIMPLIFIED', def: 'The terminal\'s own charges (storage after the free days) are unpaid. In the game they can be paid at the trouble window and the box released.' },
  DryRun: { cat: 'Gate', term: 'Dry run', tag: 'REAL', def: 'A wasted truck trip: the driver arrives but cannot collect the box (not released, not discharged yet, not in the terminal). Truckers charge for it.' },
  Storage: { cat: 'Gate', term: 'Storage vs demurrage', tag: 'REAL', def: 'Storage is what the terminal charges for a box in its yard after the free days. Demurrage and detention are the shipping line\'s charges for its container. Some US terminals call their storage "demurrage".' },
  // ---- EDI & documents
  EIR: { cat: 'EDI & documents', term: 'EIR: equipment interchange receipt', tag: 'REAL', def: 'The handover record issued at the gate: which box, its condition, the time and both parties. It decides who is liable for damage later.' },
  CODECO: { cat: 'EDI & documents', term: 'CODECO', tag: 'REAL', def: 'EDI message the terminal sends the line when a container enters or leaves through the gate.' },
  COARRI: { cat: 'EDI & documents', term: 'COARRI', tag: 'REAL', def: 'EDI message the terminal sends the shipping line to confirm each container discharged from or loaded onto the ship.' },
  MOVINS: { cat: 'EDI & documents', term: 'MOVINS / COPRAR', tag: 'REAL', def: 'MOVINS: stowage instructions from the line to the terminal. COPRAR: the discharge and load lists. Together they tell the terminal what to move.' },
  // ---- KPIs
  GCR: { cat: 'KPIs', term: 'GCR: gross crane rate', tag: 'REAL', def: 'Container moves by one crane divided by the time from its first to its last move, including all delays. In this game hatch-cover moves are not counted as moves. Typical quoted range: 25-35 moves per hour.' },
  BMPH: { cat: 'KPIs', term: 'BMPH: berth moves per hour', tag: 'REAL', def: 'All container moves on a ship divided by its time alongside (all fast to departure). With one crane it is lower than GCR because it includes unlashing, lashing and idle time.' },
  TurnTime: { cat: 'KPIs', term: 'Truck turn time', tag: 'REAL', def: 'Time a truck spends in the terminal, gate-in to gate-out: the landside KPI truckers care about. Queuing outside comes on top. Some US terminals publish the share of visits under 30 and 60 minutes.' },
};

export const TERM_CATS: Term['cat'][] = ['Gate', 'Yard', 'Quay', 'EDI & documents', 'KPIs'];
