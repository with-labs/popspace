import client from '@api/client';
import { useRoomStore } from '@api/useRoomStore';
import { FileUploadButton } from '@components/FileUploadButton/FileUploadButton';
import { Spacing } from '@components/Spacing/Spacing';
import {
  getWallpaperSize,
  getWallpaperUpscale,
  MAX_WALLPAPER_BYTES,
  WALLPAPER_MIME_TYPES,
  WALLPAPER_SOFT_UPSCALE,
} from '@constants/wallpaperFit';
import { Typography } from '@material-ui/core';
import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';

import { ImageSize } from './WallpaperAppearanceSettings';
import { useWallpapers } from './useWallpapers';

export interface ICustomWallpaperFormProps {}

const EXTENSION_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** The file's image type, from the browser or, when it gives none, the file extension. */
function getImageType(file: File) {
  if (file.type) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXTENSION_TYPES[extension] ?? '';
}

/** Decodes the file to check it is a readable image and to learn its size. */
function readImageSize(file: File) {
  return new Promise<ImageSize>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable image'));
    };
    img.src = url;
  });
}

export const CustomWallpaperForm: React.FC<ICustomWallpaperFormProps> = () => {
  const { t } = useTranslation();

  const [file, setFile] = useState<File | null>(null);

  const [_, uploadWallpaper] = useWallpapers();

  const onSubmit = async (file: File) => {
    if (!WALLPAPER_MIME_TYPES.includes(getImageType(file))) {
      toast.error(t('features.roomSettings.wallpapers.errors.type') as string);
      return;
    }
    if (file.size > MAX_WALLPAPER_BYTES) {
      toast.error(t('features.roomSettings.wallpapers.errors.size') as string);
      return;
    }
    let imageSize: ImageSize;
    try {
      imageSize = await readImageSize(file);
    } catch (e) {
      toast.error(t('features.roomSettings.wallpapers.errors.unreadable') as string);
      return;
    }

    setFile(file);
    try {
      // upload to the API server
      const wallpaper = await uploadWallpaper(file);
      client.wallpapers.setWallpaper(wallpaper);
      // photos and artwork usually look best covering the whole wallpaper area
      client.roomState.setWallpaperFit('fill');
      const areaSize = getWallpaperSize(useRoomStore.getState().state);
      const upscale = getWallpaperUpscale(imageSize, areaSize, 'fill');
      if (upscale > WALLPAPER_SOFT_UPSCALE) {
        toast(t('features.roomSettings.wallpapers.lowResolution', { factor: upscale.toFixed(1) }) as string, {
          icon: '⚠️',
          duration: 8000,
        });
      }
    } catch (e) {
      toast.error(t('error.api.UNEXPECTED.message') as string);
    } finally {
      setFile(null);
    }
  };

  return (
    <Spacing flexDirection="column">
      <Typography variant="h3" gutterBottom>
        {t('features.roomSettings.wallpapers.uploadLabel')}
      </Typography>
      <FileUploadButton loading={!!file} value={file} onChange={onSubmit} accept=".JPG, .JPEG, .PNG, .WebP" />
      <Typography variant="caption" component="p" style={{ marginTop: 8 }}>
        {t('features.roomSettings.wallpapers.uploadHint')}
      </Typography>
    </Spacing>
  );
};
