// Runtime bootstrap, called by src/main.ts after the database, the configuration and the
// MenuTask are set up, before the title screen is shown: creates the controllers, the Three.js
// renderer on #game-canvas and installs the match session runner (which owns the game loop and
// the Web Audio backend) so StartMatchSession() works.
//
// It also runs the phone performance policy (new): a frame rate cap from the quality preset (no
// 120 fps rendering on Low / Medium, see src/game/framepacer.ts) and adaptive resolution (render
// scale and shadow map follow the measured frame times, see src/app/adaptiveresolution.ts). Adaptive
// resolution is on for auto-detected quality and for an explicit Low / Medium; an explicit High is
// taken literally. It never goes above the preset's pixel ratio cap.

import { DetectQuality, QUALITY_PRESETS, type RenderQuality } from '../engine/render/quality';
import { ThreeRenderer } from '../engine/render/threerenderer';
import { GetFrameRateCap, SetFrameRateCap, type FrameInfo } from '../game/gameloop';
import { GetConfiguration } from '../game/globals';
import { InitControllers } from '../game/hid/controllers';
import { SetPlayerModelDetail } from '../game/onthepitch/player/humanoid/humanoidbase';
import { track } from '../ui/analytics';
import { AdaptiveResolution, MinRenderScale, type AdaptiveLevel } from './adaptiveresolution';
import { ClipFrameRendered } from './clips';
import { InstallMatchSessionRunner, type MatchRenderer } from './matchsessionrunner';

export interface BootProgress {
  /** status text for the boot splash */
  status?: string;
  /** 0 .. 1 */
  fraction?: number;
}

let renderer: ThreeRenderer | null = null;
const adaptive = new AdaptiveResolution();

/** a frame rate cap below this (the pause menu's) is deliberate: those frames are not measured */
const MEASURED_MIN_CAP_FPS = 50;
/** a match shorter than this (measured seconds) is not reported to analytics */
const REPORT_MIN_SECONDS = 20;

function ExplicitQuality(): RenderQuality | null {
  const q = GetConfiguration().Get('graphics_quality', '');
  return q === 'low' || q === 'medium' || q === 'high' ? q : null;
}

function ConfiguredQuality(): RenderQuality {
  return ExplicitQuality() ?? DetectQuality();
}

/** the app's renderer (null if WebGL is unavailable) */
export function GetRenderer(): ThreeRenderer | null {
  return renderer;
}

/** the adaptive resolution controller (automation / debugging) */
export function GetAdaptiveResolution(): AdaptiveResolution {
  return adaptive;
}

export async function bootRuntime(report?: (progress: BootProgress) => void): Promise<void> {
  report?.({ status: 'Starting engine', fraction: 0 });
  InitControllers();

  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('#game-canvas missing');
  try {
    renderer = new ThreeRenderer(canvas, { quality: ConfiguredQuality() });
  } catch (e) {
    // no WebGL: menus and career still work, 3D matches are unavailable (StartMatchSession rejects)
    console.warn('3D renderer unavailable', e);
    return;
  }
  const r = renderer;
  let quality = ConfiguredQuality();
  let explicit = ExplicitQuality() !== null;

  const ApplyLevel = (level: AdaptiveLevel): void => {
    r.SetRenderScale(level.scale);
    r.SetShadowReduction(level.shadowReduction);
  };
  // a new level is applied right before the next frame is drawn: resizing the canvas clears it, and a
  // cleared canvas presented as a frame would flash black
  let pendingLevel: AdaptiveLevel | null = null;
  const ApplyQualityPolicy = (): void => {
    SetFrameRateCap('quality', QUALITY_PRESETS[quality].frameRateCap);
    adaptive.SetEnabled(!(explicit && quality === 'high'));
    pendingLevel = null;
    ApplyLevel(adaptive.GetLevel());
  };
  // rounder player models on stronger machines (applies to the players of the next match)
  SetPlayerModelDetail(QUALITY_PRESETS[quality].playerModelDetail);
  ApplyQualityPolicy();

  let inMatch = false;
  let renderCpu_ms = 0;
  const ReportMatch = (): void => {
    if (!adaptive.IsEnabled()) return;
    const s = adaptive.Summary();
    if (s.seconds < REPORT_MIN_SECONDS) return;
    // once per match: the level it settled at (where it spent most time)
    track('perf_adapt', { scale: s.scale, shadowsReduced: s.shadowReduction > 0, fps: Math.round(s.fps), changes: s.changes, quality, auto: !explicit });
  };

  // the settings screen can change the quality at any time: pick it up on the next frame
  const matchRenderer: MatchRenderer = {
    Render: (scene3D, camera) => {
      const q = ConfiguredQuality();
      const e = ExplicitQuality() !== null;
      if (q !== quality || e !== explicit) {
        if (q !== quality) {
          r.SetQuality(q);
          SetPlayerModelDetail(QUALITY_PRESETS[q].playerModelDetail);
        }
        quality = q;
        explicit = e;
        ApplyQualityPolicy();
      }
      if (!inMatch) {
        inMatch = true;
        adaptive.BeginMatch();
      }
      if (pendingLevel) {
        ApplyLevel(pendingLevel);
        pendingLevel = null;
      }
      const start = performance.now();
      r.Render(scene3D, camera);
      // goal clips copy the frame while its drawing buffer is still valid (no-op unless recording)
      ClipFrameRendered(canvas);
      renderCpu_ms = performance.now() - start;
    },
    Clear: () => {
      if (pendingLevel) ApplyLevel(pendingLevel);
      pendingLevel = null;
      if (inMatch) {
        inMatch = false;
        ReportMatch();
      }
      r.Clear();
    },
  };

  // after every rendered match frame: feed the adaptive resolution controller
  const onFrame = (info: FrameInfo): void => {
    if (!adaptive.IsEnabled()) return;
    const cap = GetFrameRateCap();
    if (cap > 0 && cap < MEASURED_MIN_CAP_FPS) {
      adaptive.Restart(adaptive.GetConfig().settle_ms);
      return;
    }
    const size = r.GetViewportSize();
    adaptive.Configure({ minScale: MinRenderScale(size.height, r.GetBasePixelRatio()) });
    const level = adaptive.Update({ interval_ms: info.frameTime_ms, cpu_ms: info.workTime_ms + renderCpu_ms });
    if (level) pendingLevel = level;
  };

  // the app's own loading screens (quick match, career) show progress, so no overlay panel
  InstallMatchSessionRunner({ renderer: matchRenderer, showLoadingPanel: false, onFrame });
  ExposeAutomation();
  report?.({ status: 'Engine ready', fraction: 1 });
}

/** `?automation`: the adaptive resolution controller for end-to-end tests (see src/main.ts) */
function ExposeAutomation(): void {
  if (typeof location === 'undefined' || !new URLSearchParams(location.search).has('automation')) return;
  (window as unknown as Record<string, unknown>).__footballcareerPerf = {
    GetAdaptiveResolution,
    GetFrameRateCap,
  };
}
