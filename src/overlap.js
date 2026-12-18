// Steps can run at the same time, as background steps or in a parallel group. The group itself is
// a step too, which spans the steps in it.

/** Puts each step on the first row where the step before it has ended. Steps one after another share row 0. */
export function lanes(steps) {
  const ends = [];
  const lane = steps.map((s) => {
    let i = ends.findIndex((end) => end <= s.start);
    if (i === -1) i = ends.length;
    ends[i] = s.end;
    return i;
  });
  return { lane, count: Math.max(1, ends.length) };
}

/** For each step, the indexes of the other steps that ran at the same time. */
export function alongside(steps) {
  return steps.map((s, i) =>
    steps.flatMap((o, j) => (j !== i && o.start < s.end && s.start < o.end ? [j] : [])),
  );
}
