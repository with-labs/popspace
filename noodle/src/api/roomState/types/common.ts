import { Bounds, Vector2 } from '@src/types/spatials';

export interface RoomPositionState {
  position: Vector2;
  size: Bounds;
}

export type WallpaperFit = 'fill' | 'fit' | 'stretch' | 'center' | 'tile';

export interface RoomDetailsStateShape {
  wallpaperUrl: string | null;
  zOrder: string[];
  wallpaperRepeats: boolean;
  /**
   * How the wallpaper is scaled on the canvas. Older rooms don't have it;
   * use getWallpaperFit to fall back to wallpaperRepeats.
   */
  wallpaperFit?: WallpaperFit;
  /**
   * Size name of the area that fill, fit and stretch scale the wallpaper into
   * (see WALLPAPER_SIZES). Use getWallpaperSize, which falls back to the default.
   */
  wallpaperSize?: string;
  backgroundColor: string;
  isAudioGlobal: boolean;
}

export interface RoomWallpaper {
  url: string;
  id: string;
  name: string;
  mimetype: string;
  category: string;
  artistName: string;
  thumbnailUrl: string;
  dominantColor: string;
}
