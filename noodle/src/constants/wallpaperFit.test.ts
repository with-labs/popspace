import {
  cssImageUrl,
  DEFAULT_WALLPAPER_SIZE,
  getWallpaperFit,
  getWallpaperFitStyle,
  getWallpaperSize,
  getWallpaperSizeName,
  getWallpaperUpscale,
  isFramedWallpaperFit,
  WALLPAPER_FITS,
  WALLPAPER_SIZES,
} from './wallpaperFit';

describe('getWallpaperFit', () => {
  it('uses the saved mode', () => {
    for (const fit of WALLPAPER_FITS) {
      expect(getWallpaperFit({ wallpaperFit: fit, wallpaperRepeats: false })).toBe(fit);
    }
  });

  it('falls back to the legacy repeat flag for rooms saved before modes existed', () => {
    expect(getWallpaperFit({ wallpaperRepeats: true })).toBe('tile');
    expect(getWallpaperFit({ wallpaperRepeats: false })).toBe('center');
  });

  it('ignores unknown modes from other clients', () => {
    expect(getWallpaperFit({ wallpaperFit: 'zoom' as any, wallpaperRepeats: true })).toBe('tile');
    expect(getWallpaperFit({ wallpaperFit: '' as any, wallpaperRepeats: false })).toBe('center');
  });
});

describe('getWallpaperSize', () => {
  it('uses the saved size', () => {
    expect(getWallpaperSizeName({ wallpaperSize: 'large' })).toBe('large');
    expect(getWallpaperSize({ wallpaperSize: 'xlarge' })).toBe(WALLPAPER_SIZES.xlarge);
  });

  it('uses the default for missing or unknown sizes', () => {
    expect(getWallpaperSizeName({})).toBe(DEFAULT_WALLPAPER_SIZE);
    expect(getWallpaperSizeName({ wallpaperSize: 'huge' })).toBe(DEFAULT_WALLPAPER_SIZE);
    // inherited object keys must not count as sizes
    expect(getWallpaperSizeName({ wallpaperSize: 'toString' })).toBe(DEFAULT_WALLPAPER_SIZE);
    expect(getWallpaperSize({})).toBe(WALLPAPER_SIZES[DEFAULT_WALLPAPER_SIZE]);
  });

  it('offers areas that grow from the original 2400 px room size', () => {
    expect(WALLPAPER_SIZES.small).toBe(2400);
    const sizes = Object.values(WALLPAPER_SIZES);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
  });
});

describe('getWallpaperFitStyle', () => {
  it.each([
    ['fill', 'cover', 'no-repeat'],
    ['fit', 'contain', 'no-repeat'],
    ['stretch', '100% 100%', 'no-repeat'],
    ['center', 'auto', 'no-repeat'],
    ['tile', 'auto', 'repeat'],
  ] as const)('%s uses background-size %s and %s', (fit, backgroundSize, backgroundRepeat) => {
    expect(getWallpaperFitStyle(fit)).toEqual({
      backgroundSize,
      backgroundRepeat,
      backgroundPosition: 'center center',
    });
  });

  it('only fill, fit and stretch scale into the wallpaper area', () => {
    expect(WALLPAPER_FITS.filter(isFramedWallpaperFit)).toEqual(['fill', 'fit', 'stretch']);
  });
});

describe('cssImageUrl', () => {
  it('leaves ordinary URLs unchanged', () => {
    expect(cssImageUrl('https://example.com/wallpapers/abc/photo.jpg')).toBe(
      'url("https://example.com/wallpapers/abc/photo.jpg")'
    );
  });

  it('encodes characters that would break a CSS url()', () => {
    expect(cssImageUrl('https://x.test/a b (1)"\'\\.jpg')).toBe('url("https://x.test/a%20b%20%281%29%22%27%5C.jpg")');
  });

  it('does not double-encode URLs that are already encoded', () => {
    expect(cssImageUrl('https://x.test/a%20b.jpg')).toBe('url("https://x.test/a%20b.jpg")');
  });
});

describe('getWallpaperUpscale', () => {
  const photo = { width: 6000, height: 4000 };

  it('fill and stretch scale the shorter side to the area', () => {
    expect(getWallpaperUpscale(photo, 4800, 'fill')).toBeCloseTo(1.2);
    expect(getWallpaperUpscale(photo, 4800, 'stretch')).toBeCloseTo(1.2);
  });

  it('fit scales the longer side to the area', () => {
    expect(getWallpaperUpscale(photo, 4800, 'fit')).toBeCloseTo(0.8);
  });

  it('flags small images that are enlarged a lot', () => {
    expect(getWallpaperUpscale({ width: 1920, height: 1080 }, 4800, 'fill')).toBeCloseTo(4.44, 1);
  });

  it('center and tile never enlarge, and empty sizes are ignored', () => {
    expect(getWallpaperUpscale({ width: 100, height: 100 }, 9600, 'center')).toBe(1);
    expect(getWallpaperUpscale({ width: 100, height: 100 }, 9600, 'tile')).toBe(1);
    expect(getWallpaperUpscale({ width: 0, height: 0 }, 4800, 'fill')).toBe(1);
  });
});
