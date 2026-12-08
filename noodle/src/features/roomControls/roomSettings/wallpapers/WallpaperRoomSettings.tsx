import { Spacing } from '@components/Spacing/Spacing';
import { Box, makeStyles } from '@material-ui/core';
import * as React from 'react';

import { CustomWallpaperForm } from './CustomWallpaperForm';
import { WallpaperFitPicker, WallpaperPreview } from './WallpaperAppearanceSettings';
import { WallpaperList } from './WallpaperList';

const useStyles = makeStyles((theme) => ({
  root: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    minHeight: 0,
  },
  fitPicker: {
    flex: '0 0 auto',
    padding: theme.spacing(3, 3, 0, 0),
  },
  body: {
    display: 'flex',
    flex: '1 1 auto',
    minHeight: 0,
  },
  wallpaperList: {
    flex: '3 0 0',
    paddingTop: theme.spacing(2),
  },
  sidebar: {
    flex: '1 0 0',
    minWidth: 200,
    minHeight: 0,
    // the settings modal has a fixed height, so the sidebar scrolls instead of being clipped
    overflowY: 'auto',
  },
}));

export function WallpaperRoomSettings() {
  const classes = useStyles();

  return (
    <Box className={classes.root}>
      <WallpaperFitPicker className={classes.fitPicker} />
      <Box className={classes.body}>
        <WallpaperList className={classes.wallpaperList} />
        <Spacing flexDirection="column" p={3} pt={2} className={classes.sidebar}>
          <CustomWallpaperForm />
          <WallpaperPreview />
        </Spacing>
      </Box>
    </Box>
  );
}
