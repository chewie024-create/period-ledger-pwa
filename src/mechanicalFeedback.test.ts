import { describe, expect, it } from 'vitest';
import { TICK_THRESHOLD, createScrollTickTracker } from './mechanicalFeedback';

describe('mechanical scroll tick tracker', () => {
  it('does not tick before the distance threshold is reached', () => {
    const tracker = createScrollTickTracker(TICK_THRESHOLD);

    expect(tracker.update(TICK_THRESHOLD - 1)).toBe(0);
    expect(tracker.getLastTickScrollTop()).toBe(0);
  });

  it('ticks once when scrolling forward by one threshold', () => {
    const tracker = createScrollTickTracker(TICK_THRESHOLD);

    expect(tracker.update(TICK_THRESHOLD)).toBe(1);
    expect(tracker.getLastTickScrollTop()).toBe(TICK_THRESHOLD);
  });

  it('ticks once when scrolling backward by one threshold', () => {
    const tracker = createScrollTickTracker(TICK_THRESHOLD);
    tracker.reset(TICK_THRESHOLD * 3);

    expect(tracker.update(TICK_THRESHOLD * 2 - 1)).toBe(1);
    expect(tracker.getLastTickScrollTop()).toBe(TICK_THRESHOLD * 2);
  });

  it('caps rapid scroll bursts at four ticks per update', () => {
    const tracker = createScrollTickTracker(TICK_THRESHOLD);

    expect(tracker.update(TICK_THRESHOLD * 6)).toBe(4);
    expect(tracker.getLastTickScrollTop()).toBe(TICK_THRESHOLD * 4);
  });

  it('advances the tick baseline in threshold-sized steps', () => {
    const tracker = createScrollTickTracker(TICK_THRESHOLD);

    expect(tracker.update(TICK_THRESHOLD * 2 + 15)).toBe(2);
    expect(tracker.getLastTickScrollTop()).toBe(TICK_THRESHOLD * 2);
    expect(tracker.update(TICK_THRESHOLD * 3 - 1)).toBe(0);
    expect(tracker.update(TICK_THRESHOLD * 3)).toBe(1);
    expect(tracker.getLastTickScrollTop()).toBe(TICK_THRESHOLD * 3);
  });
});
