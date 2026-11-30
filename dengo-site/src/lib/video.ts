// The homepage video: Blender renders the street as one continuous camera move (blender/street.py anim_mode),
// the scroll plays it frame by frame. timeline.json says where each chapter starts and its story-clock time.

export interface Timeline {
  frames: number
  marks: Record<string, number>
  clock: Record<string, string>
}

export interface Chapter { id: string; frame: number; clock: string }

/** Chapters with a clock time, in sequence frames (the render kept 1 of every `step` frames). */
export function chaptersFromTimeline(t: Timeline, step: number): Chapter[] {
  return Object.entries(t.marks)
    .filter(([id]) => id in t.clock)
    .map(([id, f]) => ({ id, frame: Math.round(f / step), clock: t.clock[id] }))
    .sort((a, b) => a.frame - b.frame)
}

/** The chapter on screen at a sequence frame: the last one that has started. */
export function chapterAt(frame: number, chapters: Chapter[]): Chapter {
  let cur = chapters[0]
  for (const c of chapters) if (c.frame <= frame) cur = c
  return cur
}

/** Where in the scroll (0..1) a frame happens. */
export function scrollShare(frame: number, frames: number): number {
  return frames <= 1 ? 0 : Math.min(1, Math.max(0, frame / (frames - 1)))
}

/** Scroll → frame with stops: at each stop frame the video holds still for `hold` scroll units (the sharpest
 *  moment of each place), then carries on. Units: one unit = one frame of travel. */
export function scrollMap(frames: number, stops: number[], hold: number) {
  const sorted = [...new Set(stops)].filter((s) => s > 0 && s < frames - 1).sort((a, b) => a - b)
  const total = frames - 1 + hold * sorted.length
  const starts: number[] = [] // scroll position where each plateau begins
  let pos = 0, f = 0
  for (const s of sorted) { pos += s - f; starts.push(pos); pos += hold; f = s }
  return {
    total,
    stops: sorted,
    frameAt(u: number): number {
      let p = 0, fr = 0
      for (const s of sorted) {
        if (u <= p + (s - fr)) return Math.round(fr + Math.max(0, u - p))
        p += s - fr; fr = s
        if (u <= p + hold) return s
        p += hold
      }
      return Math.min(frames - 1, Math.round(fr + (u - p)))
    },
    centerOf(i: number): number { return starts[i] + hold / 2 },
  }
}

/** The stop the scroll just went past, going from `from` to `to` (page pixels): the first one in the direction of
 *  travel, or -1. `skip` is the stop just released, so it doesn't catch the scroll again on the way out.
 *  Big jumps (an anchor link, more than `maxJump`) never stop. */
export function crossedStop(from: number, to: number, stops: number[], skip = -1, maxJump = Infinity): number {
  if (from === to || Math.abs(to - from) > maxJump) return -1
  const down = to > from
  let hit = -1
  stops.forEach((y, i) => {
    if (i === skip) return
    const crossed = down ? y > from && y <= to : y < from && y >= to
    if (crossed && (hit < 0 || (down ? y < stops[hit] : y > stops[hit]))) hit = i
  })
  return hit
}
