import { describe, expect, it, vi } from 'vitest';
import { autoCheckEnabled, checkAndroidRelease, compareVersions, isUpdateAvailable, parseLatestManifest, plainUpdateError } from '../updates';

describe('OTA updates', () => {
  it('version compare, no downgrade/prerelease', () => {
    expect(compareVersions('0.1.1','0.1.0')).toBeGreaterThan(0);
    expect(isUpdateAvailable('0.1.0','0.1.1')).toBe(true);
    expect(isUpdateAvailable('0.1.1','0.1.0')).toBe(false);
    expect(isUpdateAvailable('0.1.0','0.1.0')).toBe(false);
    expect(isUpdateAvailable('0.1.0','0.2.0-beta')).toBe(false);
    expect(isUpdateAvailable('0.1.0','garbage')).toBe(false);
  });
  it('manifest parse fail-closed on missing signature', () => {
    const ok={version:'0.1.1',platforms:{'windows-x86_64':{signature:'sig',url:'https://github.com/x/y.exe'}}};
    expect(parseLatestManifest(ok).version).toBe('0.1.1');
    expect(()=>parseLatestManifest({version:'0.1.1',platforms:{a:{url:'https://github.com/x'}}})).toThrow(/signature/);
    expect(()=>parseLatestManifest({version:'x',platforms:{}})).toThrow();
  });
  it('android release check finds apk only when newer', async () => {
    const fetchFn=vi.fn(async()=>new Response(JSON.stringify({tag_name:'v0.1.1',body:'notes',html_url:'https://github.com/r',assets:[{name:'app.apk',browser_download_url:'https://github.com/app.apk'}]}),{status:200}));
    expect((await checkAndroidRelease('0.1.0',fetchFn as never))?.apkUrl).toContain('.apk');
    expect(await checkAndroidRelease('0.1.1',fetchFn as never)).toBeNull();
  });
  it('auto-check default on, opt-out; plain errors', () => {
    expect(autoCheckEnabled({getItem:()=>null})).toBe(true);
    expect(autoCheckEnabled({getItem:()=>'off'})).toBe(false);
    expect(plainUpdateError(new Error('signature verification failed'))).toMatch(/nothing was installed/);
    expect(plainUpdateError(new TypeError('Failed to fetch'))).toMatch(/Could not reach GitHub/);
  });
});
