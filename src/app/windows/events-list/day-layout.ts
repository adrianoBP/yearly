/**
 * Overlapping events share the width side by side: sets each one's lane and how many lanes its cluster has.
 * minLength: the minutes an event takes up on screen at the least, so a short event drawn taller
 * than its time moves beside the next one rather than over it.
 */
export function layoutLanes(blocks: { start: number; end: number; lane: number; lanes: number }[], minLength = 0) {
  const drawnEnd = (block: { start: number; end: number }) => Math.max(block.end, block.start + minLength);
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: typeof blocks = [];
  let groupEnd = -1;
  const place = () => {
    const laneEnds: number[] = [];
    for (const block of group) {
      let lane = laneEnds.findIndex((end) => end <= block.start);
      if (lane < 0) lane = laneEnds.push(0) - 1;
      laneEnds[lane] = drawnEnd(block);
      block.lane = lane;
    }
    for (const block of group) block.lanes = laneEnds.length;
    group = [];
  };
  for (const block of sorted) {
    if (block.start >= groupEnd && group.length) place();
    group.push(block);
    groupEnd = Math.max(groupEnd, drawnEnd(block));
  }
  place();
}

/** Hours shown unless an event falls outside them, in minutes */
export function visibleRange(times: { start: number; end: number }[], from = 6 * 60, to = 22 * 60): [number, number] {
  for (const { start, end } of times) {
    from = Math.min(from, Math.floor(start / 60) * 60);
    to = Math.max(to, Math.ceil(end / 60) * 60);
  }
  return [from, to];
}
