import { RoomDetailsStateShape, WallpaperFit } from '@api/roomState/types/common';
import { CSSProperties } from 'react';

export const WALLPAPER_FITS: WallpaperFit[] = ['fill', 'fit', 'stretch', 'center', 'tile'];

/** Modes that scale the image into the wallpaper area instead of showing it at its original size. */
export const FRAMED_WALLPAPER_FITS: WallpaperFit[] = ['fill', 'fit', 'stretch'];

/**
 * Side length, in room (world) pixels, of the square area that fill, fit and stretch
 * scale the image into. It is centered on the middle of the room, where people
 * arrive. At the farthest zoom level a typical screen shows about 6000 px of the
 * room, so the default area fills most of the screen there and the image is
 * shown in detail when zoomed in.
 */
export const WALLPAPER_SIZES = {
  small: 2400,
  medium: 4800,
  large: 7200,
  xlarge: 9600,
} as const;
export type WallpaperSizeName = keyof typeof WALLPAPER_SIZES;
export const WALLPAPER_SIZE_NAMES = Object.keys(WALLPAPER_SIZES) as WallpaperSizeName[];
export const DEFAULT_WALLPAPER_SIZE: WallpaperSizeName = 'medium';

/** Accepted upload types; the API thumbnails images with sharp, which reads all of these. */
export const WALLPAPER_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_WALLPAPER_BYTES = 30 * 1024 * 1024;

/** The room's wallpaper scaling, falling back to the older wallpaperRepeats flag. */
export function getWallpaperFit(state: Pick<RoomDetailsStateShape, 'wallpaperFit' | 'wallpaperRepeats'>): WallpaperFit {
  if (state.wallpaperFit && WALLPAPER_FITS.includes(state.wallpaperFit)) return state.wallpaperFit;
  return state.wallpaperRepeats ? 'tile' : 'center';
}

/** The room's wallpaper area size name; unknown or missing values use the default. */
export function getWallpaperSizeName(state: Pick<RoomDetailsStateShape, 'wallpaperSize'>): WallpaperSizeName {
  const size = state.wallpaperSize;
  return size && Object.prototype.hasOwnProperty.call(WALLPAPER_SIZES, size)
    ? (size as WallpaperSizeName)
    : DEFAULT_WALLPAPER_SIZE;
}

/** The room's wallpaper area side length in room pixels. */
export function getWallpaperSize(state: Pick<RoomDetailsStateShape, 'wallpaperSize'>): number {
  return WALLPAPER_SIZES[getWallpaperSizeName(state)];
}

export function isFramedWallpaperFit(fit: WallpaperFit) {
  return FRAMED_WALLPAPER_FITS.includes(fit);
}

/**
 * A CSS `url()` value for an image URL. Uploaded file names can contain spaces,
 * brackets and quotes, which end or break a CSS url(), so those characters are
 * percent-encoded; the URL is otherwise unchanged, so encoded URLs stay valid.
 */
export function cssImageUrl(url: string) {
  const safe = url.replace(/[\s()"'\\]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
  return `url("${safe}")`;
}

/** Background styles that scale a wallpaper image over its container. */
export function getWallpaperFitStyle(fit: WallpaperFit): CSSProperties {
  switch (fit) {
    case 'fill':
      return { backgroundSize: 'cover', backgroundRepeat: 'no-repeat', backgroundPosition: 'center center' };
    case 'fit':
      return { backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: 'center center' };
    case 'stretch':
      return { backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat', backgroundPosition: 'center center' };
    case 'tile':
      return { backgroundSize: 'auto', backgroundRepeat: 'repeat', backgroundPosition: 'center center' };
    case 'center':
    default:
      return { backgroundSize: 'auto', backgroundRepeat: 'no-repeat', backgroundPosition: 'center center' };
  }
}

/**
 * The factor by which the image is enlarged to cover the wallpaper area, at the
 * largest scale either side needs. Above 1 the browser enlarges the image and it
 * looks soft; used to warn about low resolution images. Center and tile show the
 * image at its original size, so they never enlarge it.
 */
export function getWallpaperUpscale(image: { width: number; height: number }, areaSize: number, fit: WallpaperFit) {
  if (!isFramedWallpaperFit(fit) || image.width <= 0 || image.height <= 0) return 1;
  // fit scales the longer side to the area; fill and stretch scale the shorter side
  return fit === 'fit'
    ? areaSize / Math.max(image.width, image.height)
    : areaSize / Math.min(image.width, image.height);
}

/** Enlargement beyond which a wallpaper visibly loses sharpness. */
export const WALLPAPER_SOFT_UPSCALE = 1.5;
