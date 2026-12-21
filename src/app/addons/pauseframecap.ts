// Match add-on: the pause menu shows a still match, so the frame loop renders it at 30 fps instead
// of 60-120 (battery and heat on phones). See SetFrameRateCap in src/game/gameloop.ts.

import { SetFrameRateCap } from '../../game/gameloop';
import { RegisterMatchAddon } from '../matchaddonregistry';

const PAUSED_FPS = 30;

RegisterMatchAddon('pause-frame-cap', () => ({
  OnPause(paused) {
    SetFrameRateCap('paused', paused ? PAUSED_FPS : null);
  },
  Dispose() {
    SetFrameRateCap('paused', null);
  },
}));
