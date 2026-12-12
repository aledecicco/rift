/**
 * The skill glow: a faint red ring over League's own button for the skill a point is waiting for.
 * Crit places its window around the button and shows it only while the point waits; the ring fills
 * the window and lets the mouse through.
 */
export function Glow() {
  return <div class="glow" aria-hidden="true" />;
}
