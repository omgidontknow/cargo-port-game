/** Career rungs (docs/01 §3). `built` = playable in this build. */
export interface Rung { id: string; name: string; act: string; phase: number; built: boolean; scenario?: string }

export const RUNGS: Rung[] = [
  { id: 'sandbox0', name: 'Phase 0 sandbox: one ship call', act: 'Debug', phase: 0, built: true, scenario: 'default' },
  { id: 'gate1', name: 'Gate clerk: first shift (guided)', act: 'Act I', phase: 1, built: true, scenario: 'gate-first' },
  { id: 'gate', name: 'Gate clerk: night shift', act: 'Act I', phase: 1, built: true, scenario: 'gate-stint' },
  { id: 'yard', name: 'Yard operator (reach stacker)', act: 'Act I', phase: 1, built: true, scenario: 'yard-stint' },
  { id: 'sts', name: 'STS crane driver', act: 'Act I', phase: 2, built: false },
  { id: 'dispatch', name: 'Tractor dispatcher', act: 'Act I', phase: 2, built: false },
  { id: 'acting', name: 'Acting up: one ship call', act: 'Act I→II', phase: 3, built: false },
  { id: 'control', name: 'Shift controller (control room)', act: 'Act II', phase: 3, built: false },
];
