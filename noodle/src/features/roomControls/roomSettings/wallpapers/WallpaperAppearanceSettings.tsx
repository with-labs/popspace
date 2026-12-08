import client from '@api/client';
import { WallpaperFit } from '@api/roomState/types/common';
import { useRoomStore } from '@api/useRoomStore';
import {
  cssImageUrl,
  getWallpaperFit,
  getWallpaperFitStyle,
  getWallpaperSizeName,
  getWallpaperUpscale,
  isFramedWallpaperFit,
  WALLPAPER_FITS,
  WALLPAPER_SIZE_NAMES,
  WALLPAPER_SIZES,
  WALLPAPER_SOFT_UPSCALE,
  WallpaperSizeName,
} from '@constants/wallpaperFit';
import { makeStyles, Typography } from '@material-ui/core';
import { ToggleButton, ToggleButtonGroup } from '@material-ui/lab';
import * as React from 'react';
import { useTranslation } from 'react-i18next';
import shallow from 'zustand/shallow';

const useStyles = makeStyles((theme) => ({
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: theme.spacing(3),
    rowGap: theme.spacing(1),
  },
  group: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  },
  toggle: {
    textTransform: 'none',
    padding: theme.spacing(0.5, 1.5),
    color: theme.palette.brandColors.ink.regular,
    '&$toggleSelected': {
      backgroundColor: theme.palette.secondary.dark,
      color: theme.palette.common.white,
      '&:hover': {
        backgroundColor: theme.palette.secondary.dark,
      },
    },
  },
  toggleSelected: {},
  description: {
    display: 'block',
    color: theme.palette.grey[700],
    marginTop: theme.spacing(0.5),
  },
  warning: {
    display: 'block',
    color: theme.palette.brandColors.cherry.bold,
    marginTop: theme.spacing(0.5),
  },
  preview: {
    position: 'relative',
    width: '100%',
    paddingTop: '100%',
    borderRadius: theme.shape.contentBorderRadius,
    border: `1px solid ${theme.palette.grey[300]}`,
    overflow: 'hidden',
  },
  previewImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
}));

export interface ImageSize {
  width: number;
  height: number;
}

/** Natural pixel size of an image, or null while it loads or if it fails to. */
export function useImageSize(url: string | null | undefined) {
  const [size, setSize] = React.useState<ImageSize | null>(null);
  React.useEffect(() => {
    setSize(null);
    if (!url) return;
    let active = true;
    const img = new Image();
    img.onload = () => active && setSize({ width: img.naturalWidth, height: img.naturalHeight });
    img.src = url;
    return () => {
      active = false;
      img.onload = null;
    };
  }, [url]);
  return size;
}

function useRoomWallpaper() {
  return useRoomStore(
    (room) =>
      [
        getWallpaperFit(room.state),
        getWallpaperSizeName(room.state),
        room.wallpaper?.url || room.state.wallpaperUrl,
        room.wallpaper?.dominantColor || room.state.backgroundColor,
      ] as const,
    shallow
  );
}

/**
 * The scaling choices and the wallpaper area size, shown as one row so they stay
 * visible in the settings modal.
 */
export function WallpaperFitPicker(props: React.HTMLAttributes<HTMLDivElement>) {
  const { t } = useTranslation();
  const classes = useStyles();
  const [fit, sizeName] = useRoomWallpaper();
  const framed = isFramedWallpaperFit(fit);
  const toggleClasses = { root: classes.toggle, selected: classes.toggleSelected };

  return (
    <div {...props}>
      <div className={classes.bar}>
        <div className={classes.group}>
          <Typography variant="h3" component="span" id="wallpaper-fit-label">
            {t('features.roomSettings.wallpapers.positionLabel')}
          </Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={fit}
            aria-labelledby="wallpaper-fit-label"
            // clicking the selected option again passes null; keep the current mode
            onChange={(_, value: WallpaperFit | null) => value && client.roomState.setWallpaperFit(value)}
          >
            {WALLPAPER_FITS.map((option) => (
              <ToggleButton key={option} value={option} classes={toggleClasses}>
                {t(`features.roomSettings.wallpapers.fits.${option}.label`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </div>
        {framed && (
          <div className={classes.group}>
            <Typography variant="h3" component="span" id="wallpaper-size-label">
              {t('features.roomSettings.wallpapers.sizeLabel')}
            </Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={sizeName}
              aria-labelledby="wallpaper-size-label"
              onChange={(_, value: WallpaperSizeName | null) => value && client.roomState.setWallpaperSize(value)}
            >
              {WALLPAPER_SIZE_NAMES.map((option) => {
                // the buttons show S, M, L, XL; the full name and pixel size are for tooltips and screen readers
                const description = t('features.roomSettings.wallpapers.sizeTitle', {
                  name: t(`features.roomSettings.wallpapers.sizes.${option}.name`),
                  size: WALLPAPER_SIZES[option],
                });
                return (
                  <ToggleButton
                    key={option}
                    value={option}
                    classes={toggleClasses}
                    title={description}
                    aria-label={description}
                  >
                    {t(`features.roomSettings.wallpapers.sizes.${option}.short`)}
                  </ToggleButton>
                );
              })}
            </ToggleButtonGroup>
          </div>
        )}
      </div>
      <Typography variant="caption" className={classes.description}>
        {t(`features.roomSettings.wallpapers.fits.${fit}.description`)}
      </Typography>
    </div>
  );
}

/** A to-scale preview of the wallpaper on its area of the room. */
export function WallpaperPreview(props: React.HTMLAttributes<HTMLDivElement>) {
  const { t } = useTranslation();
  const classes = useStyles();
  const [fit, sizeName, imageUrl, color] = useRoomWallpaper();
  const imageSize = useImageSize(imageUrl);
  const areaSize = WALLPAPER_SIZES[sizeName];
  const framed = isFramedWallpaperFit(fit);

  // The preview stands in for the wallpaper area, so images shown at their
  // original size (center, tile) are scaled down by the same ratio.
  const previewStyle: React.CSSProperties = {
    ...getWallpaperFitStyle(fit),
    backgroundColor: color,
    backgroundImage: imageUrl ? cssImageUrl(imageUrl) : undefined,
  };
  if (!framed && imageSize) {
    previewStyle.backgroundSize = `${(imageSize.width / areaSize) * 100}% auto`;
  }

  const upscale = imageSize ? getWallpaperUpscale(imageSize, areaSize, fit) : 1;

  return (
    <div {...props}>
      <Typography variant="h3" gutterBottom>
        {t('features.roomSettings.wallpapers.previewTitle')}
      </Typography>
      <div className={classes.preview}>
        <div
          className={classes.previewImage}
          style={previewStyle}
          role="img"
          aria-label={t('features.roomSettings.wallpapers.previewLabel')}
          data-testid="wallpaper-preview"
        />
      </div>
      {imageSize && (
        <Typography variant="caption" className={classes.description}>
          {t('features.roomSettings.wallpapers.imageSize', {
            width: imageSize.width,
            height: imageSize.height,
            canvas: areaSize,
          })}
        </Typography>
      )}
      {upscale > WALLPAPER_SOFT_UPSCALE && (
        <Typography variant="caption" className={classes.warning} role="status">
          {t('features.roomSettings.wallpapers.lowResolution', { factor: upscale.toFixed(1) })}
        </Typography>
      )}
    </div>
  );
}
