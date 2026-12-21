// How to play (NEW, not in the original): the controls for keyboard, gamepad or touch (the player's
// real, rebindable keys) and a short practice match against the weakest club with the in-match
// tips on (src/app/addons/tutorial.ts). Opened from the title screen.

import { GetControllers } from '../../game/globals';
import { IsTouchDevice } from '../../game/hid/touch';
import { e_ButtonFunction } from '../../game/hid/ihidevice';
import { h } from '../dom';
import { icon } from '../icons';
import { setNavHandler, withNav } from '../nav';
import { back, pushScreen, type Screen } from '../router';
import { getOrderedTeamIDs, getTeamInfo, teamCrest } from '../teams';
import { HINT_BACK, HINT_NAVIGATE, HINT_SELECT, button, screenFrame, showModal } from '../widgets';
import { FirstHuman, LabelsFor, LabelsForKind, LoadTutorialRecord, TUTORIAL_STEPS, ControlKindOf, type ControlKind, type ControlLabel, type ControlLabels } from '../tutorial';
import { defaultSides, listControllers } from './controllerselect';
import { formatDifficulty, matchDurationMinutes } from './matchoptions';
import { launchQuickMatch, type QuickMatchSetup } from './quickmatch';
import { createSettingsScreen } from './settings';
import '../tutorial.css';
import '../howtoplay.css';

const F = e_ButtonFunction;

/** practice match: short and easy (config units, see matchoptions.ts) */
export const PRACTICE_DURATION = 0.1;
export const PRACTICE_DIFFICULTY = 0.05;

/** the strongest club against the weakest, the human(s) on the home side */
export function practiceSetup(): QuickMatchSetup | null {
  const ids = getOrderedTeamIDs();
  if (ids.length === 0) return null;
  const infos = ids.map((id) => getTeamInfo(id)).sort((a, b) => b.overall - a.overall);
  const home = infos[0].id;
  const away = infos.length > 1 ? infos[infos.length - 1].id : home;
  const sides = defaultSides(listControllers());
  // somebody must play: the default puts one controller on the home side, make sure of it
  if (!sides.some((s) => s.side !== 0) && sides.length > 0) sides[0].side = -1;
  // ... and nobody on the away side (practice is against the CPU)
  for (const s of sides) if (s.side === 1) s.side = 0;
  return { homeTeamID: home, awayTeamID: away, homeKit: 1, awayKit: 2, sides, matchDuration: PRACTICE_DURATION, difficulty: PRACTICE_DIFFICULTY };
}

/** starts the practice match with tips */
export function startPractice(): void {
  const setup = practiceSetup();
  if (!setup) {
    showModal({ title: 'No teams available', icon: 'warn', body: [h('p', {}, 'The team database is empty.')] });
    return;
  }
  void launchQuickMatch(setup, { tutorial: 'how_to_play', practice: true });
}

export function openHowToPlay(): void {
  pushScreen(createHowToPlayScreen());
}

// ----- controls reference

interface ControlRow {
  name: string;
  controls: e_ButtonFunction | 'move';
}

const WITH_BALL: ControlRow[] = [
  { name: 'Move', controls: 'move' },
  { name: 'Sprint (hold)', controls: F.e_ButtonFunction_Sprint },
  { name: 'Short pass', controls: F.e_ButtonFunction_ShortPass },
  { name: 'Through pass', controls: F.e_ButtonFunction_LongPass },
  { name: 'High pass / cross', controls: F.e_ButtonFunction_HighPass },
  { name: 'Shoot (hold for power)', controls: F.e_ButtonFunction_Shot },
  { name: 'Dribble, shield the ball', controls: F.e_ButtonFunction_Dribble },
];

const WITHOUT_BALL: ControlRow[] = [
  { name: 'Switch player', controls: F.e_ButtonFunction_Switch },
  { name: 'Press the ball carrier', controls: F.e_ButtonFunction_Pressure },
  { name: 'Sliding tackle', controls: F.e_ButtonFunction_Sliding },
  { name: 'Team pressure', controls: F.e_ButtonFunction_TeamPressure },
  { name: 'Keeper rush', controls: F.e_ButtonFunction_KeeperRush },
  { name: 'Pause', controls: F.e_ButtonFunction_Start },
];

const KIND_NAMES: Record<ControlKind, string> = { keyboard: 'Keyboard', gamepad: 'Gamepad', touch: 'Touch' };

const KIND_NOTES: Record<ControlKind, string> = {
  keyboard: 'Actions share keys: what a key does depends on whether your team has the ball. Keys can be changed in Settings → Controls.',
  gamepad: 'Standard layout (Xbox names). The d-pad moves too; Start pauses.',
  touch: 'The joystick appears where your thumb lands on the left half of the screen. Each button has one action with the ball and one without it.',
};

function rowLabels(row: ControlRow, labels: ControlLabels): ControlLabel[] | null {
  if (row.controls === 'move') return labels.Move();
  if (labels.kind === 'touch' && row.controls === F.e_ButtonFunction_Start) return [{ text: 'II', className: 'touch touch-pause' }];
  const label = labels.Button(row.controls);
  return label.text === '?' ? null : [label];
}

function controlsColumn(title: string, rows: ControlRow[], labels: ControlLabels): HTMLElement {
  return h(
    'section',
    { class: 'htp-column' },
    h('h3', { class: 'htp-column-title' }, title),
    h(
      'ul',
      { class: 'htp-rows' },
      rows.map((row) => {
        const caps = rowLabels(row, labels);
        if (!caps) return null;
        return h(
          'li',
          { class: 'htp-row' },
          h('span', { class: `htp-row-keys ${caps.length > 1 ? 'tut-keys--multi' : ''}` }, caps.map((c) => h('kbd', { class: `tut-key ${c.className}` }, c.text))),
          h('span', { class: 'htp-row-name' }, row.name),
        );
      }),
    ),
  );
}

export function createHowToPlayScreen(): Screen {
  // the controls shown first: those of the controller the practice match would give the player
  const setup = practiceSetup();
  const human = setup ? FirstHuman(setup.sides) : null;
  const device = human ? (GetControllers()[human.controllerID] ?? null) : null;
  const touch = IsTouchDevice();
  const kinds: ControlKind[] = touch ? ['touch', 'gamepad'] : ['keyboard', 'gamepad'];
  let kind: ControlKind = ControlKindOf(device);
  if (!kinds.includes(kind)) kind = kinds[0];

  const labelsFor = (k: ControlKind): ControlLabels => (device && ControlKindOf(device) === k ? LabelsFor(device) : LabelsForKind(k));

  const columns = h('div', { class: 'htp-columns' });
  const note = h('p', { class: 'muted small htp-note' });
  const keysButton = button('Change keys', () => pushScreen(createSettingsScreen('controls')), { kind: 'ghost', icon: 'keyboard', className: 'htp-keys-btn' });
  const tabs = kinds.map((k) =>
    h('button', { type: 'button', class: 'seg-btn', tabindex: '-1', 'aria-pressed': 'false', dataset: { kind: k }, onclick: () => select(k) }, KIND_NAMES[k]),
  );
  const tabGroup = h('div', { class: 'segmented htp-kinds', role: 'radiogroup', 'aria-label': 'Controls for', tabindex: '0', 'data-nav': true }, ...tabs);
  setNavHandler(tabGroup, (action) => {
    if (action !== 'left' && action !== 'right' && action !== 'accept') return false;
    const i = kinds.indexOf(kind);
    const n = action === 'left' ? Math.max(0, i - 1) : action === 'right' ? Math.min(kinds.length - 1, i + 1) : (i + 1) % kinds.length;
    select(kinds[n]);
    return true;
  });

  const select = (k: ControlKind) => {
    kind = k;
    tabs.forEach((t) => {
      const on = t.dataset.kind === k;
      t.classList.toggle('is-selected', on);
      t.setAttribute('aria-pressed', String(on));
    });
    const labels = labelsFor(k);
    columns.replaceChildren(controlsColumn('With the ball', WITH_BALL, labels), controlsColumn('Without the ball', WITHOUT_BALL, labels));
    note.textContent = KIND_NOTES[k];
    // (.btn sets display, so the hidden attribute alone would not hide it)
    keysButton.style.display = k === 'keyboard' ? '' : 'none';
  };
  select(kind);

  // practice panel
  const home = setup ? getTeamInfo(setup.homeTeamID) : null;
  const away = setup ? getTeamInfo(setup.awayTeamID) : null;
  const record = LoadTutorialRecord();
  const minutes = Math.round(matchDurationMinutes(PRACTICE_DURATION));
  const practice = h(
    'section',
    { class: 'panel htp-practice' },
    h('div', { class: 'htp-kicker' }, icon('whistle'), 'Practice match'),
    h('h2', { class: 'htp-title' }, 'Learn by playing'),
    home && away
      ? h(
          'div',
          { class: 'htp-matchup' },
          h('span', { class: 'htp-team' }, teamCrest(home, 'crest--sm'), h('span', {}, home.name)),
          h('span', { class: 'htp-vs' }, 'vs'),
          h('span', { class: 'htp-team' }, teamCrest(away, 'crest--sm'), h('span', {}, away.name)),
        )
      : null,
    h('p', { class: 'htp-text' }, `A short match (about ${minutes} minutes, ${formatDifficulty(PRACTICE_DIFFICULTY).toLowerCase()} opponents). Tips show each control the moment you need it and move on once you have done it.`),
    h(
      'ol',
      { class: 'htp-steps', 'aria-label': `${TUTORIAL_STEPS.length} tips` },
      TUTORIAL_STEPS.map((step) => h('li', { class: `htp-step htp-step--${step.context}` }, step.name)),
    ),
    record.state === 'done' ? h('p', { class: 'htp-done' }, icon('trophy'), 'You have finished the tips before. Play again any time.') : null,
  );

  const controls = h(
    'section',
    { class: 'panel htp-controls' },
    h('div', { class: 'htp-controls-head' }, h('h2', { class: 'panel-title' }, 'Controls'), tabGroup),
    columns,
    note,
  );

  const start = button('Start practice', () => startPractice(), { kind: 'primary', icon: 'whistle', className: 'btn--kickoff', attrs: { 'data-nav-default': true } });

  const el = screenFrame({
    id: 'howtoplay',
    kicker: 'New to the game?',
    title: 'How to play',
    onBack: () => back(),
    background: 'stadium',
    body: [h('div', { class: 'htp-layout' }, practice, controls)],
    hints: [HINT_NAVIGATE, HINT_SELECT, HINT_BACK],
    actions: [keysButton, start],
  });

  return withNav({ el }, { onBack: () => back() });
}
