/** Anordnung im Wochenraster: überlappende Termine nebeneinander, ganztägige in Zeilen übereinander. */

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Placed<T> {
  readonly item: T;
  /** Spalte innerhalb der Gruppe überlappender Termine (0 = links). */
  readonly lane: number;
  /** So viele Spalten hat die Gruppe; die Breite ist 1/lanes. */
  readonly lanes: number;
}

/**
 * Verteilt Termine eines Tages auf Spalten: Wer sich überschneidet, steht nebeneinander.
 * Eine Gruppe reicht so weit, wie sich Termine (auch über Ecken) überschneiden; alle in ihr sind gleich breit.
 */
export function placeSideBySide<T>(items: readonly T[], span: (item: T) => Span): Placed<T>[] {
  const sorted = [...items].sort((a, b) => span(a).start - span(b).start || span(b).end - span(a).end);
  const result: Placed<T>[] = [];
  let group: { item: T; lane: number }[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;

  const closeGroup = () => {
    for (const member of group) result.push({ item: member.item, lane: member.lane, lanes: laneEnds.length });
    group = [];
    laneEnds = [];
  };

  for (const item of sorted) {
    const { start, end } = span(item);
    if (group.length > 0 && start >= groupEnd) closeGroup();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else {
      laneEnds[lane] = end;
    }
    group.push({ item, lane });
    groupEnd = group.length === 1 ? end : Math.max(groupEnd, end);
  }
  closeGroup();
  return result;
}

/** Verteilt Balken über mehrere Tage (Spalten first…last, einschließlich) auf Zeilen, ohne dass sie sich decken. */
export function stackBars<T>(items: readonly T[], columns: (item: T) => { readonly first: number; readonly last: number }): {
  readonly placed: readonly { readonly item: T; readonly row: number }[];
  readonly rows: number;
} {
  const sorted = [...items].sort((a, b) => {
    const left = columns(a);
    const right = columns(b);
    return left.first - right.first || right.last - right.first - (left.last - left.first);
  });
  const rowEnds: number[] = [];
  const placed = sorted.map((item) => {
    const { first, last } = columns(item);
    let row = rowEnds.findIndex((rowEnd) => rowEnd < first);
    if (row < 0) {
      row = rowEnds.length;
      rowEnds.push(last);
    } else {
      rowEnds[row] = last;
    }
    return { item, row };
  });
  return { placed, rows: rowEnds.length };
}
