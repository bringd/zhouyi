/**
 * Animated "推演中" indicator shown while a reasoning model is still thinking.
 *
 * The first answer token can arrive ~15-20s after the request on the same-origin
 * demo proxy (the reasoning budget is billed before the text starts), so the
 * result view has to show progress rather than a static placeholder.
 *
 * Deliberately not the reasoning text itself: the reasoning stream is a rough
 * draft full of self-checks ("字数大概110。好。"), which reads as noise next to
 * the finished reading. One stable label plus decorative motion says "still
 * working" without pretending to be content.
 *
 * The motion is a six-line hexagram lighting up bottom-to-top — the same
 * "reading the lines in order" gesture the rest of the site uses. No timers and
 * no state: it is CSS-only, so it keeps moving while the main thread is busy and
 * stops entirely under `prefers-reduced-motion`. The parent element owns the
 * live region; only the glyph is `aria-hidden`, so a screen reader announces
 * "推演中" once.
 */

/** Bottom-to-top, matching the hexagram binary convention (index 0 = line 1). */
const YAO_LINES = [
  { id: 'line-1', yin: false },
  { id: 'line-2', yin: false },
  { id: 'line-3', yin: true },
  { id: 'line-4', yin: false },
  { id: 'line-5', yin: true },
  { id: 'line-6', yin: false },
] as const

export function AiThinkingHint() {
  return (
    <span className="ai-thinking">
      <span className="ai-thinking__glyph" aria-hidden="true">
        {YAO_LINES.map((line) => (
          <span
            key={line.id}
            className={
              line.yin ? 'ai-thinking__yao ai-thinking__yao--yin' : 'ai-thinking__yao'
            }
          />
        ))}
      </span>
      <span className="ai-thinking__label">推演中</span>
    </span>
  )
}
