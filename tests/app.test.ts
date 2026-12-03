import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

// Minimal DOM stand-in: tests run in Node, and the script only touches
// getElementById, addEventListener and textContent/innerHTML.
type FakeEl = { innerHTML: string; textContent: string };

const setup = async () => {
  const els: Record<string, FakeEl> = {
    greeting: { innerHTML: 'old', textContent: '' },
    year: { innerHTML: '', textContent: '2026' },
  };
  const listeners: Record<string, () => void> = {};
  vi.stubGlobal('document', {
    getElementById: (id: string) => els[id] ?? null,
    addEventListener: (event: string, fn: () => void) => {
      listeners[event] = fn;
    },
  });
  vi.resetModules();
  const mod = await import('../resources/scripts/app');
  return { els, listeners, Typewriter: mod.Typewriter };
};

describe('Typewriter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('clears the element and types the text one character at a time', async () => {
    const { els, Typewriter } = await setup();
    const done = new Typewriter('greeting', 'Hi!', 10).type();

    expect(els.greeting.innerHTML).toBe('H');
    await vi.advanceTimersByTimeAsync(10);
    expect(els.greeting.innerHTML).toBe('Hi');
    await vi.advanceTimersByTimeAsync(20);
    await done;
    expect(els.greeting.innerHTML).toBe('Hi!');
  });

  test('does nothing when the element is missing', async () => {
    const { Typewriter } = await setup();
    await expect(new Typewriter('nope', 'text').type()).resolves.toBeUndefined();
  });
});

describe('page load', () => {
  afterEach(() => vi.unstubAllGlobals());

  test('sets the footer year to the current year', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2031-05-01T00:00:00Z'));
    const { els, listeners } = await setup();

    listeners.DOMContentLoaded();
    expect(els.year.textContent).toBe('2031');
    vi.useRealTimers();
  });
});
