import { beforeEach, describe, expect, it, vi } from 'vitest';

// Back on Android: an open menu or dialog, then one history entry (a page, a
// sheet), then the home screen of the phone.

const seen = vi.hoisted(() => ({ platform: 'android', overlay: false, did: [] as string[], press: undefined as undefined | ((e: { canGoBack: boolean }) => void) }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => seen.platform !== 'web', getPlatform: () => seen.platform } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (_: string, press: (e: { canGoBack: boolean }) => void) => { seen.press = press },
    minimizeApp: () => { seen.did.push('minimise') },
  },
}))
vi.mock('@unisim/sdk', () => ({
  closeTopOverlay: () => {
    if (seen.overlay) seen.did.push('close')
    return seen.overlay
  },
}))
const { installAndroidBack } = await import('./androidBack');

describe('Android Back', () => {
  beforeEach(() => {
    Object.assign(seen, { platform: 'android', overlay: false, did: [], press: undefined })
    vi.stubGlobal('window', { history: { back: () => seen.did.push('back') } })
  })

  it('closes an open menu or dialog first, then goes back, then leaves', async () => {
    installAndroidBack()
    await vi.waitFor(() => expect(seen.press).toBeDefined())
    seen.overlay = true
    seen.press!({ canGoBack: true })
    seen.overlay = false
    seen.press!({ canGoBack: true })
    seen.press!({ canGoBack: false })
    expect(seen.did).toEqual(['close', 'back', 'minimise'])
  })

  it('listens on Android only', async () => {
    for (const platform of ['web', 'ios']) {
      seen.platform = platform
      installAndroidBack()
    }
    await new Promise((r) => setTimeout(r, 20))
    expect(seen.press).toBeUndefined()
  })
})
