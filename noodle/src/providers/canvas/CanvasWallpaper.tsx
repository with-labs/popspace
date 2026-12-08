import { WallpaperFit } from '@api/roomState/types/common';
import {
  cssImageUrl,
  DEFAULT_WALLPAPER_SIZE,
  getWallpaperFitStyle,
  isFramedWallpaperFit,
  WALLPAPER_SIZES,
} from '@constants/wallpaperFit';
import { makeStyles } from '@material-ui/core';
import * as React from 'react';
import { useViewport } from '../viewport/useViewport';

export interface IViewportWallpaperProps {
  children?: React.ReactNode;
  imageUrl?: string | null;
  color?: string;
  fit?: WallpaperFit;
  /** Side length in room pixels of the area that fill, fit and stretch scale the image into. */
  size?: number;
}

const useStyles = makeStyles((theme) => ({
  root: {
    position: 'absolute',
    borderRadius: theme.shape.borderRadius,
    zIndex: 0,
  },
  frame: {
    position: 'absolute',
    pointerEvents: 'none',
  },
}));

/**
 * Renders a wallpaper inside a viewport which stretches to the bounds of the
 * enclosed canvas.
 *
 * The room canvas is effectively infinite, so scaling modes (fill, fit, stretch)
 * scale the image into a square area of `size` room pixels centered on the world
 * origin, and the wallpaper color fills the rest. Center and tile show the image
 * at its original size across the whole canvas.
 */
export const CanvasWallpaper: React.FC<IViewportWallpaperProps> = ({
  children,
  imageUrl,
  fit = 'center',
  size = WALLPAPER_SIZES[DEFAULT_WALLPAPER_SIZE],
  color,
}) => {
  const classes = useStyles();

  const viewport = useViewport();
  const framed = isFramedWallpaperFit(fit);
  const backgroundImage = imageUrl ? cssImageUrl(imageUrl) : undefined;

  const style = React.useMemo(() => {
    const canvasRect = viewport.canvasRect;
    return {
      ...(framed ? {} : getWallpaperFitStyle(fit)),
      backgroundColor: color,
      backgroundImage: framed ? undefined : backgroundImage,
      width: canvasRect.width,
      height: canvasRect.height,
      left: canvasRect.x,
      top: canvasRect.y,
    };
  }, [backgroundImage, color, fit, framed, viewport]);

  const frameStyle = React.useMemo(() => {
    if (!framed) return null;
    const canvasRect = viewport.canvasRect;
    return {
      ...getWallpaperFitStyle(fit),
      backgroundImage,
      width: size,
      height: size,
      // the world origin, relative to this element's top-left corner
      left: -canvasRect.x - size / 2,
      top: -canvasRect.y - size / 2,
    };
  }, [backgroundImage, fit, framed, size, viewport]);

  return (
    <div style={style} className={classes.root} data-wallpaper-fit={fit}>
      {frameStyle && <div style={frameStyle} className={classes.frame} data-testid="wallpaper-frame" />}
      {children}
    </div>
  );
};
