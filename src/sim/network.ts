import { Polyline, Vec } from './geometry';

/**
 * Lane graph with block-signalling cells (docs/07 §2).
 * - A Link is a directed lane centre-line. Vehicles never leave links.
 * - Every link is cut into Cells. A junction box is ONE cell shared by all links through it.
 * - A vehicle may only occupy cells it has reserved, so overlap is impossible by construction.
 */
export interface Cell {
  id: number;
  kind: 'lane' | 'box';
  name: string;
  owner: number; // vehicle id or -1
  queue: number[]; // FIFO of vehicles waiting to enter (boxes only)
  speedLimit: number;
}

export interface CellSpan { cell: number; s0: number; s1: number }

export type LinkKind = 'lane' | 'box' | 'stand' | 'service' | 'through';

export interface Link {
  id: number;
  from: number;
  to: number;
  line: Polyline;
  cells: CellSpan[];
  kind: LinkKind;
  name: string;
  /** Routing penalty so ordinary traffic avoids stands / the crane service lane. */
  penalty: number;
}

export interface NetNode { id: number; pos: Vec; out: number[]; in: number[] }

export interface Stand {
  id: number;
  name: string;
  link: number;
  stopS: number; // front-of-vehicle stop position on the link
  kind: 'yard' | 'pool' | 'gate' | 'trouble' | 'hold' | 'buffer';
  zone: number; // yard zone index, -1 for pool
  x: number; // world x of stand centre
  bookedBy: number; // vehicle id or -1
}

export class Network {
  nodes: NetNode[] = [];
  links: Link[] = [];
  cells: Cell[] = [];
  stands: Stand[] = [];
  /** Named special cells/links used by dispatch rules. */
  named: Record<string, number> = {};

  node(pos: Vec): number {
    const id = this.nodes.length;
    this.nodes.push({ id, pos, out: [], in: [] });
    return id;
  }

  private addLink(from: number, to: number, pts: Vec[], kind: LinkKind, name: string, penalty: number): Link {
    const id = this.links.length;
    const link: Link = { id, from, to, line: new Polyline(pts), cells: [], kind, name, penalty };
    this.links.push(link);
    this.nodes[from].out.push(id);
    this.nodes[to].in.push(id);
    return link;
  }

  private newCell(kind: 'lane' | 'box', name: string, speedLimit: number): number {
    const id = this.cells.length;
    this.cells.push({ id, kind, name, owner: -1, queue: [], speedLimit });
    return id;
  }

  /** A lane link split into cells of about `cellLen` metres. */
  lane(from: number, to: number, pts: Vec[], cellLen: number, kind: LinkKind, name: string, speedLimit: number, penalty = 0): Link {
    const link = this.addLink(from, to, pts, kind, name, penalty);
    const n = Math.max(1, Math.round(link.line.length / cellLen));
    const L = link.line.length / n;
    for (let i = 0; i < n; i++) {
      const c = this.newCell('lane', `${name}#${i}`, speedLimit);
      link.cells.push({ cell: c, s0: i * L, s1: (i + 1) * L });
    }
    return link;
  }

  /** A junction box: one cell shared by several paths through it (reserved "through", yellow-box rule). */
  box(name: string, paths: { from: number; to: number; pts: Vec[]; penalty?: number }[], speedLimit: number): { cell: number; links: Link[] } {
    const cell = this.newCell('box', name, speedLimit);
    const links = paths.map((p, i) => {
      const l = this.addLink(p.from, p.to, p.pts, 'box', `${name}.${i}`, p.penalty ?? 0);
      l.cells.push({ cell, s0: 0, s1: l.line.length });
      return l;
    });
    return { cell, links };
  }

  addStand(s: Omit<Stand, 'id' | 'bookedBy'>): Stand {
    const st: Stand = { ...s, id: this.stands.length, bookedBy: -1 };
    this.stands.push(st);
    return st;
  }

  /** Deterministic Dijkstra from a node to the START of target link; returns links including target. */
  pathTo(fromNode: number, targetLink: number): number[] | null {
    const target = this.links[targetLink];
    const dist = new Map<number, number>();
    const prev = new Map<number, number>(); // node -> link used to reach it
    dist.set(fromNode, 0);
    const open: number[] = [fromNode];
    const done = new Set<number>();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) {
        const di = dist.get(open[i])!, db = dist.get(open[bi])!;
        if (di < db || (di === db && open[i] < open[bi])) bi = i;
      }
      const u = open.splice(bi, 1)[0];
      if (done.has(u)) continue;
      done.add(u);
      if (u === target.from) break;
      for (const lid of this.nodes[u].out) {
        const l = this.links[lid];
        const w = l.line.length + (lid === targetLink ? 0 : l.penalty);
        const nd = dist.get(u)! + w;
        if (!dist.has(l.to) || nd < dist.get(l.to)!) {
          dist.set(l.to, nd);
          prev.set(l.to, lid);
          open.push(l.to);
        }
      }
    }
    if (!done.has(target.from)) return null;
    const path: number[] = [targetLink];
    let n = target.from;
    while (n !== fromNode) {
      const lid = prev.get(n)!;
      path.unshift(lid);
      n = this.links[lid].from;
    }
    return path;
  }
}
