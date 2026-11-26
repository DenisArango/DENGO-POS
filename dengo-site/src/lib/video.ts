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
