import { parseTheme, themeCss, type GalleryTheme } from '#lib/theme/derive.ts';
import { FOLLOW_OMARCHY, ThemeManager, apply } from '#lib/theme/theme-manager.svelte.ts';
import { themeManager as colourMode } from '@immich/ui';

const sampleTheme = (overrides: Partial<GalleryTheme> = {}): GalleryTheme => ({
  format: 'gallery-theme',
  version: 1,
  id: 'aurora',
  name: 'Aurora',
  mode: 'dark',
  palette: {
    background: '#16161e',
    foreground: '#c0caf5',
    accent: '#7aa2f7',
  },
  ...overrides,
});

describe('theme engine hardening', () => {
  beforeEach(() => {
    localStorage.clear();
    apply(null);
    vi.restoreAllMocks();
  });

  it('never interpolates theme.name into generated CSS (blocks @import comment breakout)', () => {
    const payload = "**//@import'//evil.tld/p.css';/*";
    const theme = parseTheme(sampleTheme({ name: payload }));
    const css = themeCss(theme);
    expect(css).not.toContain('@import');
    expect(css).not.toContain('evil.tld');
    expect(css).not.toContain('/*');
    expect(css.startsWith(':root:root')).toBe(true);
  });

  it('rejects control characters in theme name and strips them from author', () => {
    expect(() => parseTheme(sampleTheme({ name: 'Bad\nName' }))).toThrow(/printable/i);
    expect(() => parseTheme(sampleTheme({ name: 'Null\0Byte' }))).toThrow(/printable/i);
    const parsed = parseTheme(sampleTheme({ author: 'Alice\r\nBob' }));
    expect(parsed.author).toBe('AliceBob');
  });

  it('deduplicates installed and built-in themes sharing an id with installed winning', () => {
    const manager = new ThemeManager();
    manager.builtIn = [sampleTheme({ id: 'tokyo', name: 'Built-in Tokyo' }), sampleTheme({ id: 'nord', name: 'Nord' })];
    manager.install(sampleTheme({ id: 'tokyo', name: 'Custom Tokyo' }));

    const ids = manager.all.map((entry) => entry.theme.id);
    expect(ids).toEqual(['tokyo', 'nord']);
    expect(manager.all[0]).toMatchObject({ builtIn: false, theme: { id: 'tokyo', name: 'Custom Tokyo' } });
    expect(manager.find('tokyo')?.name).toBe('Custom Tokyo');
  });

  it('keeps chosen theme and allows retry when /themes/index.json fails, and refresh preserves colourMode', async () => {
    const setPref = vi.spyOn(colourMode, 'setPreference');
    localStorage.setItem('gallery.theme', 'aurora');
    localStorage.setItem('gallery.theme.css', ':root:root{}');

    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('Server error', { status: 503 }))
      .mockResolvedValueOnce(Response.json([sampleTheme()], { status: 200 }));

    const manager = new ThemeManager();
    await manager.load();
    manager.refresh();

    // Failed fetch must NOT wipe localStorage or reset current to FOLLOW_OMARCHY.
    expect(manager.current).toBe('aurora');
    expect(localStorage.getItem('gallery.theme')).toBe('aurora');
    expect(setPref).not.toHaveBeenCalled();

    // Subsequent load() retries and succeeds; refresh() regenerates CSS without touching colourMode.
    await manager.load();
    manager.refresh();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(manager.builtIn).toHaveLength(1);
    expect(localStorage.getItem('gallery.theme.css')).toContain('--immich-ui-light:');
    expect(setPref).not.toHaveBeenCalled();
  });

  it('applies and removes theme CSS via adoptedStyleSheets when supported', () => {
    const sheets: unknown[] = [];
    class FakeSheet {
      cssText = '';
      replaceSync(text: string) {
        this.cssText = text;
      }
    }
    vi.stubGlobal('CSSStyleSheet', FakeSheet);
    Object.defineProperty(document, 'adoptedStyleSheets', {
      configurable: true,
      get: () => sheets,
      set: (next: unknown[]) => {
        sheets.length = 0;
        sheets.push(...next);
      },
    });

    try {
      apply(':root:root { --x: 1; }');
      expect(sheets).toHaveLength(1);
      expect((sheets[0] as FakeSheet).cssText).toBe(':root:root { --x: 1; }');
      expect(document.querySelector('style#ws-user-theme')).toBeNull();

      apply(':root:root { --x: 2; }');
      expect(sheets).toHaveLength(1);
      expect((sheets[0] as FakeSheet).cssText).toBe(':root:root { --x: 2; }');

      apply(null);
      expect(sheets).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      delete (document as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
    }
  });

  it('keeps FOLLOW_OMARCHY as fallback when choosing an unknown id', () => {
    const manager = new ThemeManager();
    manager.choose('nonexistent');
    expect(manager.current).toBe(FOLLOW_OMARCHY);
    expect(localStorage.getItem('gallery.theme')).toBeNull();
  });
});
