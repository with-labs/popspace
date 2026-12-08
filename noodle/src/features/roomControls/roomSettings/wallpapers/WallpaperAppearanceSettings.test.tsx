import client from '@api/client';
import { useRoomStore } from '@api/useRoomStore';
import { ThemeProvider } from '@material-ui/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import * as React from 'react';

import { mandarin } from '../../../../theme/theme';
import { WallpaperFitPicker, WallpaperPreview } from './WallpaperAppearanceSettings';

jest.mock('@api/client', () => ({
  __esModule: true,
  default: { roomState: { setWallpaperFit: jest.fn(), setWallpaperSize: jest.fn() } },
}));

jest.mock('@api/useRoomStore', () => {
  const create = jest.requireActual('zustand').default;
  return {
    useRoomStore: create(() => ({
      state: { wallpaperRepeats: false },
      wallpaper: { url: 'https://example.com/photo.jpg', dominantColor: 'rgb(1, 2, 3)' },
    })),
  };
});

// jsdom doesn't load images: report a fixed natural size instead
let imageSize = { width: 6000, height: 4000 };
class FakeImage {
  onload: (() => void) | null = null;
  naturalWidth = imageSize.width;
  naturalHeight = imageSize.height;
  set src(_: string) {
    setTimeout(() => this.onload?.());
  }
}

const setRoomState = (state: Record<string, unknown>) =>
  act(() => {
    (useRoomStore as any).setState({ state: { wallpaperRepeats: false, ...state } });
  });

const renderWithTheme = (ui: React.ReactElement) => render(<ThemeProvider theme={mandarin}>{ui}</ThemeProvider>);

const pressed = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('wallpaper scaling settings', () => {
  const RealImage = window.Image;
  beforeEach(() => {
    imageSize = { width: 6000, height: 4000 };
    (window as any).Image = FakeImage;
    setRoomState({});
  });
  afterEach(() => {
    window.Image = RealImage;
  });

  it('shows every scaling mode and marks the current one', () => {
    setRoomState({ wallpaperFit: 'fit' });
    renderWithTheme(<WallpaperFitPicker />);
    for (const name of ['Fill', 'Fit', 'Stretch', 'Center', 'Tile']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(pressed('Fit')).toBe('true');
    expect(pressed('Fill')).toBe('false');
    expect(screen.getByText(/Scales the whole image into the wallpaper area/)).toBeInTheDocument();
  });

  it('shows the legacy repeat setting as Tile', () => {
    setRoomState({ wallpaperRepeats: true });
    renderWithTheme(<WallpaperFitPicker />);
    expect(pressed('Tile')).toBe('true');
  });

  it('saves the chosen mode', () => {
    setRoomState({ wallpaperFit: 'center' });
    renderWithTheme(<WallpaperFitPicker />);
    fireEvent.click(screen.getByRole('button', { name: 'Stretch' }));
    expect(client.roomState.setWallpaperFit).toHaveBeenCalledWith('stretch');
  });

  it('keeps the mode when the selected button is clicked again', () => {
    setRoomState({ wallpaperFit: 'fill' });
    renderWithTheme(<WallpaperFitPicker />);
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    expect(client.roomState.setWallpaperFit).not.toHaveBeenCalled();
  });

  it('offers area sizes for scaled modes and saves the chosen one', () => {
    setRoomState({ wallpaperFit: 'fill' });
    renderWithTheme(<WallpaperFitPicker />);
    expect(pressed(/^Medium/)).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /^Extra large/ }));
    expect(client.roomState.setWallpaperSize).toHaveBeenCalledWith('xlarge');
  });

  it('hides area sizes for center and tile, which use the original image size', () => {
    setRoomState({ wallpaperFit: 'tile' });
    renderWithTheme(<WallpaperFitPicker />);
    expect(screen.queryByRole('button', { name: /^Extra large/ })).toBeNull();
  });

  it('previews a sharp large photo without a warning', async () => {
    setRoomState({ wallpaperFit: 'fill', wallpaperSize: 'medium' });
    renderWithTheme(<WallpaperPreview />);
    expect(await screen.findByText('Image 6000 × 4000 px, wallpaper area 4800 × 4800 px')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    const preview = screen.getByTestId('wallpaper-preview');
    expect(preview.style.backgroundSize).toBe('cover');
    expect(preview.style.backgroundImage).toContain('https://example.com/photo.jpg');
  });

  it('warns when a small image is enlarged enough to look soft', async () => {
    imageSize = { width: 1920, height: 1080 };
    setRoomState({ wallpaperFit: 'fill', wallpaperSize: 'medium' });
    renderWithTheme(<WallpaperPreview />);
    expect(await screen.findByRole('status')).toHaveTextContent('enlarged 4.4×');
  });

  it('draws center and tile previews at their true scale on the area', async () => {
    imageSize = { width: 1200, height: 800 };
    setRoomState({ wallpaperFit: 'tile', wallpaperSize: 'medium' });
    renderWithTheme(<WallpaperPreview />);
    await screen.findByText(/Image 1200 × 800 px/);
    // 1200 px of a 4800 px area
    expect(screen.getByTestId('wallpaper-preview').style.backgroundSize).toBe('25% auto');
    expect(screen.queryByRole('status')).toBeNull();
  });
});
