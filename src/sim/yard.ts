import type { BlockGeom } from './layout';

/**
 * One reach-stacker block: bays (along x) x rows (depth from the aisle) x tiers.
 * Yard position notation "A-05-2-3" = block A, bay 05, row 2, tier 3 (REAL style; exact formats vary by TOS).
 */
export class YardBlock {
  stacks: string[][][]; // [bay][row] bottom->top
  /** Each bay's centre x, and its block (part) and bay number within it (D1: a yard of one or more blocks, bays numbered on west to east). */
  private xs: number[] = [];
  private part: { name: string; no: number }[] = [];
  constructor(public g: BlockGeom, public maxTiers: number[]) {
    this.stacks = Array.from({ length: g.bays }, () => Array.from({ length: g.rows }, () => [] as string[]));
    for (const p of g.parts) for (let i = 0; i < p.bays; i++) { this.xs.push(p.x0 + (i + 0.5) * g.bayPitch); this.part.push({ name: p.name, no: i + 1 }); }
    if (this.xs.length !== g.bays) throw new Error('yard: parts and bays disagree');
  }
  bayX(bay: number): number { return this.xs[bay]; }
  /** The block a bay is in (A, B, ...). */
  blockOf(bay: number): string { return this.part[bay].name; }
  /** A bay's number within its block (1-based). */
  bayNo(bay: number): number { return this.part[bay].no; }
  rowY(row: number): number { return this.g.rowY0 + row * this.g.rowPitch; }
  zoneOfBay(bay: number): number { const x = this.bayX(bay); return this.g.zones.findIndex((z) => x >= z.x0 && x < z.x1); }
  baysInZone(zone: number): number[] { const out: number[] = []; for (let b = 0; b < this.g.bays; b++) if (this.zoneOfBay(b) === zone) out.push(b); return out; }
  capacityOfZone(zone: number): number { return this.baysInZone(zone).length * this.maxTiers.reduce((a, b) => a + b, 0); }
  countInZone(zone: number): number { let n = 0; for (const b of this.baysInZone(zone)) for (const s of this.stacks[b]) n += s.length; return n; }
  capacity(): number { return this.g.bays * this.maxTiers.reduce((a, b) => a + b, 0); }
  count(): number { let n = 0; for (const bay of this.stacks) for (const s of bay) n += s.length; return n; }
  pos(bay: number, row: number, tier: number): string { const p = this.part[bay]; return `${p.name}-${String(p.no).padStart(2, '0')}-${row + 1}-${tier + 1}`; }
}
