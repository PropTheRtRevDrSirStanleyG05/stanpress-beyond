import { describe, expect, it, vi } from 'vitest';
import {
  enterFullscreen,
  exitFullscreen,
  fullscreenSupported,
  isElementFullscreen,
  toggleTarget,
} from '../fullscreen';

describe('fullscreen helpers', () => {
  it('detects support via standard and webkit-prefixed APIs', () => {
    expect(fullscreenSupported({ requestFullscreen: () => {} })).toBe(true);
    expect(fullscreenSupported({ webkitRequestFullscreen: () => {} })).toBe(true);
    expect(fullscreenSupported({})).toBe(false);
    expect(fullscreenSupported(null)).toBe(false);
    expect(fullscreenSupported(undefined)).toBe(false);
  });

  it('enters true fullscreen when the API resolves', async () => {
    const el = { requestFullscreen: vi.fn(async () => {}) };
    await expect(enterFullscreen(el)).resolves.toBe('fullscreen');
    expect(el.requestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('falls back to maximized when the API is missing (Android WebView)', async () => {
    await expect(enterFullscreen({})).resolves.toBe('maximized');
    await expect(enterFullscreen(null)).resolves.toBe('maximized');
  });

  it('falls back to maximized when the request rejects, never throws', async () => {
    const el = {
      requestFullscreen: vi.fn(async () => {
        throw new Error('not allowed');
      }),
    };
    await expect(enterFullscreen(el)).resolves.toBe('maximized');
  });

  it('uses the webkit-prefixed request when that is all there is', async () => {
    const el = { webkitRequestFullscreen: vi.fn(async () => {}) };
    await expect(enterFullscreen(el)).resolves.toBe('fullscreen');
    expect(el.webkitRequestFullscreen).toHaveBeenCalledTimes(1);
  });

  it('recognises the current fullscreen element (standard + webkit)', () => {
    const el = {};
    expect(isElementFullscreen({ fullscreenElement: el }, el)).toBe(true);
    expect(isElementFullscreen({ webkitFullscreenElement: el }, el)).toBe(true);
    expect(isElementFullscreen({ fullscreenElement: {} }, el)).toBe(false);
    expect(isElementFullscreen({}, el)).toBe(false);
    expect(isElementFullscreen(null, el)).toBe(false);
  });

  it('exits only when something is fullscreen, and swallows errors', async () => {
    const exit = vi.fn(async () => {});
    await exitFullscreen({ fullscreenElement: {}, exitFullscreen: exit });
    expect(exit).toHaveBeenCalledTimes(1);

    const idleExit = vi.fn(async () => {});
    await exitFullscreen({ exitFullscreen: idleExit });
    expect(idleExit).not.toHaveBeenCalled();

    await expect(
      exitFullscreen({
        fullscreenElement: {},
        exitFullscreen: async () => {
          throw new Error('already out');
        },
      }),
    ).resolves.toBeUndefined();
    await expect(exitFullscreen(null)).resolves.toBeUndefined();
  });

  it('toggle target: off enters, either active mode exits', () => {
    expect(toggleTarget('off')).toBe('enter');
    expect(toggleTarget('fullscreen')).toBe('exit');
    expect(toggleTarget('maximized')).toBe('exit');
  });
});
