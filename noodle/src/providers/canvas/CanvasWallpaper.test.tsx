import { WallpaperFit } from '@api/roomState/types/common';
import { render } from '@testing-library/react';
import * as React from 'react';

import { ViewportProvider } from '../viewport/ViewportProvider';
import { CanvasWallpaper } from './CanvasWallpaper';

// the room viewport is unbounded: a 1,000,000 px canvas centered on the origin
const canvasRect = { x: -500000, y: -500000, width: 1000000, height: 1000000 };
const viewport = { canvasRect } as any;

const URL = 'https://example.com/wallpapers/a b (1).jpg';

function renderWallpaper(props: { fit?: WallpaperFit; size?: number; imageUrl?: string | null; color?: string }) {
  const { container } = render(
    <ViewportProvider value={viewport}>
      <CanvasWallpaper imageUrl={URL} color="rgb(10, 20, 30)" {...props} />
    </ViewportProvider>
  );
  const frame = container.querySelector<HTMLElement>('[data-testid="wallpaper-frame"]');
  return { root: container.firstElementChild as HTMLElement, frame };
}

describe('CanvasWallpaper', () => {
  it.each(['fill', 'fit', 'stretch'] as const)(
    '%s scales the image into a square area centered on the room origin',
    (fit) => {
      const { root, frame } = renderWallpaper({ fit, size: 4800 });
      expect(frame).not.toBeNull();
      expect(frame!.style.width).toBe('4800px');
      expect(frame!.style.height).toBe('4800px');
      // the origin sits 500,000 px into the canvas element
      expect(frame!.style.left).toBe(`${500000 - 2400}px`);
      expect(frame!.style.top).toBe(`${500000 - 2400}px`);
      expect(frame!.style.backgroundImage).toContain('a%20b%20%281%29.jpg');
      // the image's color fills the rest of the room, which shows no image itself
      expect(root.style.backgroundColor).toBe('rgb(10, 20, 30)');
      expect(root.style.backgroundImage).toBe('');
    }
  );

  it('uses the CSS sizing for each scaling mode', () => {
    expect(renderWallpaper({ fit: 'fill' }).frame!.style.backgroundSize).toBe('cover');
    expect(renderWallpaper({ fit: 'fit' }).frame!.style.backgroundSize).toBe('contain');
    expect(renderWallpaper({ fit: 'stretch' }).frame!.style.backgroundSize).toBe('100% 100%');
  });

  it('follows the chosen area size', () => {
    const { frame } = renderWallpaper({ fit: 'fill', size: 9600 });
    expect(frame!.style.width).toBe('9600px');
    expect(frame!.style.left).toBe(`${500000 - 4800}px`);
  });

  it('defaults to the medium area when no size is given', () => {
    expect(renderWallpaper({ fit: 'fill' }).frame!.style.width).toBe('4800px');
  });

  it('tile repeats the image at its original size over the whole room, as before', () => {
    const { root, frame } = renderWallpaper({ fit: 'tile' });
    expect(frame).toBeNull();
    expect(root.style.backgroundRepeat).toBe('repeat');
    expect(root.style.backgroundSize).toBe('auto');
    expect(root.style.backgroundImage).toContain('a%20b%20%281%29.jpg');
    expect(root.style.width).toBe('1000000px');
  });

  it('center shows the image once at its original size, as before', () => {
    const { root, frame } = renderWallpaper({ fit: 'center' });
    expect(frame).toBeNull();
    expect(root.style.backgroundRepeat).toBe('no-repeat');
    expect(root.style.backgroundPosition).toBe('center center');
  });

  it('defaults to center, the behavior of rooms without a saved mode', () => {
    const { root, frame } = renderWallpaper({});
    expect(frame).toBeNull();
    expect(root.style.backgroundRepeat).toBe('no-repeat');
  });

  it('shows only the color when there is no image', () => {
    const { root, frame } = renderWallpaper({ fit: 'fill', imageUrl: null });
    expect(root.style.backgroundImage).toBe('');
    expect(frame!.style.backgroundImage).toBe('');
  });

  it('quotes the image URL so file names with spaces or brackets still load', () => {
    const { frame } = renderWallpaper({ fit: 'fill' });
    expect(frame!.style.backgroundImage).toContain('wallpapers/a%20b%20%281%29.jpg');
  });
});
