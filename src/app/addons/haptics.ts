// Match add-on: a celebratory vibration when the touch player's team scores (the shot / tackle
// pulses come straight from the buttons, see src/game/hid/touch.ts). Only while the on-screen
// controls are in use, and only where navigator.vibrate exists (Android browsers; iOS has none).

import { GetTouchController, GetTouchControllerIndex } from '../../game/hid/controllers';
import { TouchHaptic } from '../../game/hid/touch';
import { RegisterMatchAddon } from '../matchaddonregistry';

RegisterMatchAddon('haptics', (ctx) => {
  const touch = GetTouchController();
  if (!touch || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return null;
  const index = GetTouchControllerIndex();
  const side = ctx.options.sides.find((s) => s.controllerID === index && s.side !== 0);
  if (!side) return null;
  const teamID = side.side < 0 ? 0 : 1;
  return {
    OnEvent(event) {
      if ((event.type === 'goal' || event.type === 'owngoal') && event.teamID === teamID && touch.IsVisible()) TouchHaptic('goal');
    },
  };
});
