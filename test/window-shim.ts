// The plugin calls `window.setTimeout` and friends, as Obsidian asks of plugins so that
// timers behave in popout windows. Node has no `window`, so the tests that reach those
// timers import this first and run with Node's own timers in its place.
const host = globalThis as { window?: unknown };
host.window ??= globalThis;
