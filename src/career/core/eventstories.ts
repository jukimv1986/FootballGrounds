// Story events, part two: beats written for each stage of a career so the academy years, the
// breakthrough, the prime and the veteran seasons all have their own moments — plus chains that
// remember what the player chose (the boot deal he turned down, the friend who was released, the
// song he refused to sing) and come back to it months or years later. Off-pitch life (family,
// romance, home, money, the city) lives in eventlife.ts.

import { COURSES, trainingDef, type TrainingKey } from './data/lifestyle';
import { nationName } from './data/geography';
import { randomFemaleName, randomName } from './data/names';
import { agentOptions, checkImprovedContract, hireAgent, inTransferWindow, requestTransfer } from './contracts';
import { seasonStart } from './dates';
import { queueEvent, type EventDef } from './events';
import {
  bump,
  breakingThrough,
  canAfford,
  clubName,
  coachAffinity,
  coachName,
  cost,
  fx,
  hasClub,
  hometownName,
  inAcademy,
  isSeason,
  mate,
  month,
  npcAge,
  opponentName,
  recall,
  relative,
  remember,
  rivalName,
  seniorApps,
  train,
  variant,
  vary,
  veteran,
  wages,
  agentName,
  partnerName,
} from './eventkit';
import { hasTrait, userAge, userOvr } from './footballer';
import { startUserInjury } from './health';
import { club, invalidateSquads } from './index';
import { agent, bumpAffinity, donate, enrollCourse, invest, peopleOf, userIsStudent } from './life';
import { addNotice, formatMoney } from './messages';
import { clamp } from './rng';
import { acceptSponsor, sponsorValue } from './social';
import { bestTrainingFocus } from './training';
import type { CareerState } from './types';
import { LIFE_STORIES } from './eventlife';

/** the next coaching licence he can enrol on, or null when none is open to him */
function nextCoachingCourse(s: CareerState): string | null {
  const done = s.life.education.completed;
  const order = ['coach_c', 'coach_b', 'coach_a', 'coach_pro'];
  const next = order.find((k) => !done.includes(k));
  if (!next) return null;
  const c = COURSES.find((x) => x.key === next)!;
  return userAge(s) >= c.minAge ? next : null;
}

function courseAvailable(s: CareerState, key: string | null): true | string {
  if (!key) return 'No course open to you';
  if (s.life.education.completed.includes(key)) return 'Already completed';
  if (s.life.education.enrolled) return 'You are already enrolled on a course';
  const c = COURSES.find((x) => x.key === key);
  if (c && userAge(s) < c.minAge) return `From age ${c.minAge}`;
  return true;
}

function courseName(key: string | null): string {
  return COURSES.find((c) => c.key === key)?.name ?? 'the course';
}

/** the released academy mate really leaves the club (he stays in the world as a free youth player) */
function releaseFromAcademy(s: CareerState, personId: unknown): void {
  const p = s.life.people.find((x) => x.id === Number(personId));
  const n = p?.npcId !== undefined ? s.world.npcs.find((x) => x.id === p.npcId) : undefined;
  if (n && n.clubId === s.user.clubId && n.squad === 'youth') {
    n.clubId = -1;
    invalidateSquads(s);
  }
}

/** first season in this club's first team (initiations happen once per dressing room) */
function newInFirstTeam(s: CareerState): boolean {
  return !s.user.history.some((h) => h.clubId === s.user.clubId && h.squad === 'first');
}

const CAREER_STORIES: EventDef[] = [
  // ------------------------------------------------------------ the academy years
  {
    id: 'academy_report',
    category: 'career',
    tags: ['education', 'coach'],
    trigger: 'weekly',
    condition: (s) => inAcademy(s) && [11, 12, 3, 4].includes(month(s)),
    weight: () => 0.08,
    cooldown: 110,
    perSeason: 2,
    prepare: (s) => {
      const key = bestTrainingFocus(s);
      return { key, area: trainingDef(key).name.toLowerCase() };
    },
    title: (_s, c) => variant(c, ['Academy report card', 'The half-term review', 'Your development plan']),
    text: (s, c) =>
      vary(s, c, [
        'The academy manager slides your half-term report across the desk. Attitude: good. Potential: "significant". One line is underlined twice: {area} needs work.',
        'Video room, just you and two coaches. They pause the clip on a moment you would rather forget. "This is the gap between you and a professional contract: {area}."',
        'Your development plan arrives by email, colour-coded. Mostly green. One big red box: {area}. Your mum has already printed it and stuck it on the fridge.',
      ]),
    choices: [
      {
        label: 'Work on it every afternoon',
        hint: 'extra work on your weak spot · −energy, +coach',
        auto: (s) => (hasTrait(s.user, 'professional') ? 2.5 : 1.6),
        apply: (s, c) => {
          const what = train(s, String(c.key) as TrainingKey, 4);
          fx(s, { energy: -10, prof: 2, coach: 4 });
          return `Cones, rebounders and a coach who stays late. By the end of the month your ${what} is visibly sharper.`;
        },
      },
      {
        label: 'Go through it with your dad',
        hint: '+family, a little extra work',
        auto: 1,
        apply: (s, c) => {
          train(s, String(c.key) as TrainingKey, 1.5);
          fx(s, { family: 5 });
          return `${relative(s, 'father')?.first ?? 'Your dad'} studies it like a legal document. By Sunday there is a cone course in the back garden.`;
        },
      },
      {
        label: 'File it in a drawer',
        hint: '+morale · −professionalism',
        auto: 0.3,
        apply: (s) => {
          fx(s, { prof: -2, morale: 2 });
          return 'Coaches always find something. There is plenty of time. Probably.';
        },
      },
    ],
  },
  {
    id: 'first_boots_deal',
    category: 'money',
    tags: ['money', 'career'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && userAge(s) >= 15.8 && userAge(s) < 19.5 && !s.life.sponsors.some((d) => d.category === 'Boots'),
    weight: () => 0.035,
    prepare: (s) => ({ monthly: Math.max(150, Math.round((sponsorValue(s, 0) * 0.6) / 10) * 10) }),
    title: () => 'Your first boot deal',
    text: (s, c) => `A rep from Stryde turns up at an academy game with a box under his arm. "Free boots for two years, ${formatMoney(s, Number(c.monthly))} a month, and your photo on our junior range." ${relative(s, 'father')?.first ?? 'Your dad'} reads the contract three times.`,
    choices: [
      {
        label: 'Sign with Stryde',
        hint: 'a small boot deal, +followers',
        auto: 2,
        apply: (s, c) => {
          acceptSponsor(s, { brand: 'Stryde', category: 'Boots', monthly: Number(c.monthly), months: 24, duties: 1 });
          remember(s, 'bootDeal', 'Stryde');
          fx(s, { followers: 150, morale: 4 });
          return 'A cupboard full of boots and a monthly payment. You are, technically, a sponsored athlete.';
        },
      },
      {
        label: 'Hold out for something better',
        hint: 'a gamble on your own future',
        remember: 'bootsHeldOut',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 1.4 : 0.6),
        apply: (s, _c, rng) => {
          queueEvent(s, 'boots_come_back', rng.int(320, 620));
          fx(s, { morale: 1 });
          return '"Your call," says the rep, packing the box away. "Do not come crying when you are on the bench."';
        },
      },
      {
        label: 'Stay loyal to your old boots',
        hint: '+morale, +family',
        remember: 'luckyBoots',
        auto: 0.8,
        apply: (s) => {
          fx(s, { morale: 4, family: 3 });
          return 'The battered pair your dad bought you at fourteen stay in your bag. They have never let you down.';
        },
      },
    ],
  },
  {
    id: 'boots_come_back',
    category: 'money',
    tags: ['money', 'career'],
    trigger: 'queued',
    once: true,
    condition: (s) => Math.max(s.user.rep.national, s.user.rep.local * 0.5) >= 15 && !s.life.sponsors.some((d) => d.category === 'Boots'),
    prepare: (s) => ({ monthly: Math.round((sponsorValue(s, 3) * 1.1) / 50) * 50 }),
    title: () => 'The boot rep is back',
    text: (s, c) => `Remember the rep who said you would regret turning him down? He is back in your agent's office with a contract worth ${formatMoney(s, Number(c.monthly))} a month. "We got it wrong about you," he admits, not quite looking at you.`,
    choices: [
      {
        label: 'Make him pay for it',
        hint: 'a big boot deal, +followers',
        auto: 2,
        apply: (s, c) => {
          acceptSponsor(s, { brand: 'Stryde', category: 'Boots', monthly: Number(c.monthly), months: 24, duties: 2 });
          remember(s, 'bootDeal', 'Stryde');
          fx(s, { followers: 0.02, morale: 6 });
          return 'Holding out paid off. Your face is on the side of a bus by the end of the month.';
        },
      },
      {
        label: '"I remember what you said."',
        hint: '+morale · no deal',
        auto: 0.4,
        apply: (s) => {
          fx(s, { morale: 3, prof: 1 });
          return 'You walk out. It is not good business. It feels fantastic.';
        },
      },
    ],
  },
  {
    id: 'academy_curfew',
    category: 'social',
    tags: ['teammates'],
    trigger: 'evening',
    condition: (s) => inAcademy(s) && userAge(s) >= 16 && peopleOf(s, 'teammate').length > 0 && ['digs', 'family', 'shared'].includes(s.life.housing.kind),
    weight: (s) => (hasTrait(s.user, 'party') ? 0.02 : 0.01),
    cooldown: 150,
    perSeason: 1,
    prepare: (s, rng) => {
      const m = mate(s, rng);
      return m ? { mate: m.first, mateId: m.id } : null;
    },
    title: (_s, c) => variant(c, ['After curfew', 'Lights out?']),
    text: (s, c) =>
      vary(s, c, [
        '{mate} taps on your window at eleven. "Party at the sixth-formers\' house, ten minutes away. The warden is asleep. Coming?"',
        'The group chat lights up at midnight: {mate} has found a way past the academy\'s security camera, and there is a birthday party in {city}. "Do not be boring."',
      ]),
    choices: [
      {
        label: 'Sneak out',
        hint: '+social, +teammates · if you are caught…',
        auto: (s) => (hasTrait(s.user, 'party') ? 1.4 : 0.4),
        apply: (s, c, rng) => {
          fx(s, { social: 10, teammates: 3, energy: -12, sleep: 0.6, prof: -2 });
          bump(s, c.mateId, 6);
          if (rng.chance(0.4)) {
            fx(s, { coach: -8, family: -6, prof: -3 });
            return 'Caught climbing back in at 2am. The academy manager rings your parents before breakfast.';
          }
          return 'Back at 2am without anyone noticing. Your legs at training tell a different story.';
        },
      },
      {
        label: 'Stay in',
        hint: '+professionalism',
        auto: 2,
        apply: (s, c) => {
          fx(s, { prof: 2, sleep: 1.05, social: -2 });
          return `${c.mate} sends photos all night. You reply with a sleeping emoji.`;
        },
      },
      {
        label: 'Talk them out of it',
        hint: '+coach if it works · the lads may sulk',
        auto: (s) => (hasTrait(s.user, 'leader') ? 1.6 : 0.5),
        apply: (s, _c, rng) => {
          if (hasTrait(s.user, 'leader') || rng.chance(0.5)) {
            fx(s, { teammates: 1, prof: 1, coach: 2 });
            return 'Nobody goes. At breakfast the warden wonders why everyone looks so pleased with themselves.';
          }
          fx(s, { teammates: -4 });
          return 'They go without you — and they do not invite you next time.';
        },
      },
    ],
  },
  {
    id: 'released_friend',
    category: 'club',
    tags: ['teammates', 'friends'],
    trigger: 'weekly',
    once: true,
    condition: (s) => inAcademy(s) && userAge(s) >= 16 && [4, 5].includes(month(s)) && peopleOf(s, 'teammate').length > 0,
    weight: () => 0.12,
    prepare: (s, rng) => {
      const m = mate(s, rng);
      return m ? { mate: m.first, mateId: m.id } : null;
    },
    title: () => 'Released',
    text: (_s, c) => `${c.mate} comes out of the academy manager's office and does not stop walking. Released: no scholarship, no contract. You have been inseparable since your first week, and his bag is already packed.`,
    choices: [
      {
        label: 'Stay up all night with him',
        hint: 'a friend for life · −energy',
        auto: 2,
        apply: (s, c, rng) => {
          releaseFromAcademy(s, c.mateId);
          const p = bump(s, c.mateId, 15);
          if (p) {
            p.role = 'friend';
            p.job = 'academy mate (released)';
            delete p.npcId;
          }
          remember(s, 'releasedFriend', String(c.mate));
          fx(s, { energy: -10, sleep: 0.8, social: 4 });
          queueEvent(s, 'released_friend_returns', rng.int(700, 1300), { mate: String(c.mate), mateId: Number(c.mateId) });
          return 'You talk until the sun comes up: about the unfairness of it, about what he will do next. You promise to stay in touch — and you mean it.';
        },
      },
      {
        label: 'Ask the academy manager to reconsider',
        hint: '−coach · maybe a second chance',
        auto: 0.8,
        apply: (s, c, rng) => {
          fx(s, { coach: -5 });
          if (rng.chance(0.25)) {
            bump(s, c.mateId, 20);
            fx(s, { morale: 6 });
            remember(s, 'savedFriend', String(c.mate));
            return 'He gets a three-month trial extension. He will never forget who knocked on that door.';
          }
          releaseFromAcademy(s, c.mateId);
          const p = bump(s, c.mateId, 10);
          if (p) {
            p.role = 'friend';
            p.job = 'academy mate (released)';
            delete p.npcId;
          }
          remember(s, 'releasedFriend', String(c.mate));
          queueEvent(s, 'released_friend_returns', rng.int(700, 1300), { mate: String(c.mate), mateId: Number(c.mateId) });
          return 'The decision stands. He is grateful you tried.';
        },
      },
      {
        label: 'Keep your distance — it could be you next',
        hint: 'focus · −morale',
        auto: 0.3,
        apply: (s, c) => {
          releaseFromAcademy(s, c.mateId);
          const p = bump(s, c.mateId, -12);
          if (p) p.gone = true;
          fx(s, { morale: -3, prof: 1 });
          return 'You mumble something about the gym and leave. It is the worst thing you have done in football, and you know it.';
        },
      },
    ],
  },
  {
    id: 'released_friend_returns',
    category: 'social',
    tags: ['friends', 'charity'],
    trigger: 'queued',
    once: true,
    title: () => 'An old friend',
    text: (s, c) => `${c.mate}, the academy mate who was released all those years ago, sends a message out of the blue. He coaches at a grassroots club in ${hometownName(s)} now, and has just been put in charge of the under-12s. "They would lose their minds if you came down."`,
    choices: [
      {
        label: 'Surprise the kids at training',
        hint: '+local reputation, +friendship · −energy',
        auto: 2,
        apply: (s, c) => {
          bump(s, c.mateId, 12);
          fx(s, { repLocal: 2, morale: 5, energy: -8 });
          s.life.charity.points += 2;
          return `Thirty eleven-year-olds, one very proud coach and a session you will remember longer than some cup finals. ${c.mate} cannot stop grinning.`;
        },
      },
      {
        label: 'Send a bag of signed kit',
        hint: '+friendship',
        auto: 1,
        apply: (s, c) => {
          bump(s, c.mateId, 6);
          fx(s, { money: -cost(s, 300), moneyLabel: 'Signed kit' });
          return 'The photo of the kids in your shirts is now his phone wallpaper.';
        },
      },
      {
        label: 'Pay for new kit and floodlights',
        hint: '++friendship, +charity · costs money',
        available: (s) => canAfford(s, cost(s, 15000)),
        auto: 1,
        apply: (s, c) => {
          const amount = cost(s, 15000);
          bump(s, c.mateId, 15);
          fx(s, { money: -amount, moneyLabel: 'Grassroots club donation', repLocal: 1, morale: 4 });
          s.life.charity.donated += amount;
          s.life.charity.points += 4;
          return `The club names the new floodlights after you. ${c.mate} sends a photo: thirty kids celebrating like you.`;
        },
      },
    ],
  },
  {
    id: 'school_vs_training',
    category: 'life',
    tags: ['education', 'coach'],
    trigger: 'weekly',
    condition: (s) => inAcademy(s) && userIsStudent(s) && ![5, 6, 7, 8].includes(month(s)),
    weight: () => 0.05,
    cooldown: 200,
    perSeason: 1,
    title: (_s, c) => variant(c, ['Homework or first team?', 'A clash on Thursday']),
    text: (s, c) =>
      vary(s, c, [
        'Your form tutor emails your parents: coursework is late and your grades are slipping. The same afternoon {coach} asks if you want to join the first team\'s Thursday sessions.',
        'A maths mock on Thursday morning. A chance to train with the first team on Thursday morning. {mum} has opinions. So does the academy manager.',
      ]),
    choices: [
      {
        label: 'Catch up on schoolwork',
        hint: '+school, +family · miss the session',
        auto: 1.4,
        apply: (s) => {
          s.life.school.attended += 10;
          fx(s, { family: 6, coach: -1, prof: 1 });
          return 'Two late nights and the coursework is in. Your mum stops sighing every time you walk past.';
        },
      },
      {
        label: 'Train with the first team',
        hint: '+tactics, +coach · −school, −family',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 2 : 1.2),
        apply: (s) => {
          train(s, 'tactical', 3);
          s.life.school.missed += 10;
          fx(s, { coach: 4, family: -4, morale: 3 });
          return 'You keep up with the senior pros — just. One of them asks your name afterwards.';
        },
      },
      {
        label: 'Do both and sleep less',
        hint: 'a bit of both · −energy, mental fatigue',
        auto: 0.8,
        apply: (s) => {
          s.life.school.attended += 5;
          train(s, 'tactical', 1.5);
          fx(s, { energy: -12, mental: 8, sleep: 0.85 });
          return 'Revision cards on the bus, sprints in the afternoon, an essay at midnight. You are running on fumes, but nothing is dropped.';
        },
      },
    ],
  },
  {
    id: 'digs_landlady',
    category: 'life',
    tags: ['housing'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && s.life.housing.kind === 'digs',
    weight: () => 0.06,
    prepare: (s, rng) => {
      const n = randomFemaleName(rng, club(s, s.user.clubId)?.countryKey ?? s.user.nat);
      return { first: n.first, last: n.last };
    },
    title: () => 'House rules',
    text: (_s, c) => `Mrs ${c.last}, your landlady at the club digs, runs a tight ship: shoes off at the door, lights out at ten, and dinner at six that could feed a back four. Tonight it is her famous pie. Again.`,
    choices: [
      {
        label: 'Clear your plate and compliment the chef',
        hint: '+home · she adopts you',
        auto: 2,
        apply: (s, c) => {
          s.life.people.push({ id: s.life.nextPersonId++, first: String(c.first), last: String(c.last), role: 'friend', affinity: 66, lastContact: s.day, since: s.day, job: 'your landlady at the digs', cityId: s.life.cityId });
          fx(s, { home: 8, family: 2, fitness: -1 });
          return 'Second helpings, a hot-water bottle and the life story of every player who ever lodged here. Two of them played for their country.';
        },
      },
      {
        label: 'Ask to cook your own meals',
        hint: '+professionalism, +fitness · she is a little hurt',
        auto: (s) => (hasTrait(s.user, 'professional') ? 1.8 : 0.8),
        apply: (s) => {
          fx(s, { prof: 2, fitness: 2, home: -2, money: -cost(s, 20), moneyLabel: 'Groceries' });
          return 'She clears a shelf in the fridge for your chicken and rice, muttering about young people and their protein.';
        },
      },
      {
        label: 'Ask the club to move you',
        hint: 'more freedom, emptier evenings',
        auto: 0.4,
        apply: (s) => {
          fx(s, { home: -3, social: 3, coach: -1 });
          return 'The new digs across town have a games console and no curfew. Some nights you miss the pie.';
        },
      },
    ],
  },
  {
    id: 'youth_tournament_abroad',
    category: 'career',
    tags: ['career', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => inAcademy(s) && userAge(s) >= 15.5 && [2, 3, 4].includes(month(s)),
    weight: () => 0.06,
    prepare: (s, rng) => {
      const abroad = s.world.countries.filter((c) => c.key !== s.user.nat);
      const sib = relative(s, 'sibling');
      return { country: abroad.length ? rng.pick(abroad).name : 'Europe', occasion: sib ? `${sib.first}'s birthday` : 'your grandparents\' golden wedding anniversary' };
    },
    title: () => 'An international tournament',
    text: (_s, c) => `The academy has picked you for its squad at an international youth tournament in ${c.country}: a match every day and scouts from all over the continent. It is the same weekend as ${c.occasion}.`,
    choices: [
      {
        label: 'Go to the tournament',
        hint: '+national reputation, +followers · −family',
        auto: 1.6,
        apply: (s, c, rng) => {
          fx(s, { repNat: 2, followers: 100, morale: 4, family: -5 });
          train(s, 'tactical', 1);
          if (rng.chance(0.35)) {
            fx(s, { repNat: 2 });
            return 'You are named in the team of the tournament. Your phone fills with messages from people you have not heard from in years.';
          }
          return `Knocked out in the quarter-finals, but you play well — and swap shirts with a kid from ${c.country} who is already being called the next big thing.`;
        },
      },
      {
        label: 'Stay for the family',
        hint: '++family · the coaches may wonder',
        auto: (s) => (hasTrait(s.user, 'family') ? 1.8 : 0.6),
        apply: (s) => {
          fx(s, { family: 10, coach: -3, morale: 1 });
          return 'Cake, embarrassing speeches and your whole family in one room. The academy sends a slightly frosty email.';
        },
      },
      {
        label: 'Go, and record a video for home',
        hint: '+national reputation · a little −family',
        auto: 1,
        apply: (s) => {
          fx(s, { repNat: 1.5, family: -1, morale: 2, followers: 50 });
          return 'Your video gets played at the party between the speeches. Your gran asks why you are wearing a vest indoors.';
        },
      },
    ],
  },
  {
    id: 'first_team_call',
    category: 'club',
    tags: ['coach', 'teammates'],
    trigger: 'morning',
    once: true,
    condition: (s) => inAcademy(s) && userAge(s) >= 16 && !s.user.injury && isSeason(s),
    weight: () => 0.006,
    prepare: (s) => {
      const seniors = s.world.npcs.filter((n) => n.clubId === s.user.clubId && n.squad === 'first').sort((a, b) => a.born - b.born);
      if (!seniors.length) return null;
      return { star: `${seniors[0].first} ${seniors[0].last}`, starFirst: seniors[0].first };
    },
    title: () => 'Called up to senior training',
    text: (s, c) => `Half the first team is injured, so you are told to report to senior training at nine. ${coachName(s)} nods at you once. In the first rondo you are up against club captain ${c.star}.`,
    choices: [
      {
        label: 'Keep it simple, never lose the ball',
        hint: '+coach',
        auto: 2,
        apply: (s) => {
          fx(s, { coach: 5, prof: 1 });
          return 'Two touches, short passes, no heroics. Afterwards the coach asks the academy manager how old you are.';
        },
      },
      {
        label: 'Try to nutmeg the captain',
        hint: 'a gamble: a legend — or flattened',
        auto: (s) => (hasTrait(s.user, 'flair') ? 1.5 : 0.6),
        apply: (s, c, rng) => {
          if (rng.chance(hasTrait(s.user, 'flair') ? 0.65 : 0.45)) {
            remember(s, 'nutmeggedCaptain', String(c.star));
            fx(s, { morale: 6, coach: 2, followers: 120 });
            return `Through his legs. The senior pros howl. ${c.starFirst} laughs, ruffles your hair — and kicks you on the very next ball.`;
          }
          fx(s, { morale: -3, energy: -10 });
          return 'He reads it and takes the ball and you, in that order. "Nice try, kid."';
        },
      },
      {
        label: 'Ask the senior pros for advice afterwards',
        hint: '+tactics, +professionalism',
        auto: 1.2,
        apply: (s, c) => {
          train(s, 'tactical', 2);
          fx(s, { prof: 1, coach: 1 });
          return `${c.starFirst} spends twenty minutes on how to receive on the half-turn. You write it all down on the bus home.`;
        },
      },
    ],
  },
  {
    id: 'parents_sacrifice',
    category: 'family',
    tags: ['family', 'money'],
    trigger: 'weekly',
    once: true,
    condition: (s) => inAcademy(s) && !!relative(s, 'father') && s.life.money < 20000,
    weight: () => 0.03,
    title: () => 'Night shifts',
    text: (s) => `${relative(s, 'mother')?.first ?? 'Your mum'} lets it slip on the phone: your dad has been doing extra night shifts for months to pay for your boots, the physio and the petrol to every away game. He made her promise not to tell you.`,
    choices: [
      {
        label: 'Tell him to stop — you will pay your own way',
        hint: '++family · costs you money',
        auto: 1.5,
        apply: (s) => {
          fx(s, { family: 8, money: -Math.min(Math.max(0, Math.round(s.life.money * 0.3)), cost(s, 300)), moneyLabel: 'Paying your own way' });
          return 'He argues for ten minutes and then goes quiet. "When did you grow up?"';
        },
      },
      {
        label: 'Promise him something special when you make it',
        hint: '+family · a promise to keep',
        remember: 'promisedDad',
        auto: 1.5,
        apply: (s) => {
          fx(s, { family: 5, morale: 3, prof: 1 });
          return '"One day I will buy you that car you always point at." He laughs it off. You do not.';
        },
      },
      {
        label: 'Train even harder so it is all worth it',
        hint: '+professionalism, +effort',
        auto: 1,
        apply: (s) => {
          s.user.effort = clamp(s.user.effort + 0.08, 0, 1);
          fx(s, { prof: 3, family: 2, energy: -5 });
          return 'Every extra sprint now has his name on it.';
        },
      },
    ],
  },
  {
    id: 'promise_kept',
    category: 'family',
    tags: ['family', 'money'],
    trigger: 'weekly',
    once: true,
    condition: (s) => recall(s, 'promisedDad') !== undefined && s.user.contract.wage >= 4000 && s.life.money >= cost(s, 40000) && !!relative(s, 'father'),
    weight: () => 0.15,
    title: () => 'A promise is a promise',
    text: (s) => `Years ago, when your dad was working night shifts to keep you in boots, you made him a promise. Your weekly wage is now more than he used to earn in a month — and the car he always pointed at is sitting in a showroom in ${hometownName(s)}.`,
    choices: [
      {
        label: 'Buy him the car',
        hint: '+++family · a big cheque',
        available: (s) => canAfford(s, cost(s, 35000)),
        auto: 2,
        apply: (s) => {
          fx(s, { money: -cost(s, 35000), moneyLabel: 'A car for your dad', family: 18, morale: 8, followers: 0.01 });
          remember(s, 'promiseKept');
          addNotice(s, 'You kept your promise to your dad.', 'gold');
          return 'You hand him the keys in the showroom. He walks round it three times before he can say anything.';
        },
      },
      {
        label: 'Send your parents on the holiday of a lifetime',
        hint: '++family',
        available: (s) => canAfford(s, cost(s, 12000)),
        auto: 1,
        apply: (s) => {
          fx(s, { money: -cost(s, 12000), moneyLabel: 'Parents\' holiday', family: 12, morale: 5 });
          remember(s, 'promiseKept');
          return 'Two weeks on an island. Your mum sends forty photos a day; your dad sends one, of a fish.';
        },
      },
      {
        label: 'Not yet',
        hint: '−family',
        auto: 0.2,
        apply: (s) => {
          fx(s, { family: -2 });
          return 'He never mentions it. That makes it worse.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ breaking through
  {
    id: 'debut_nerves',
    category: 'career',
    tags: ['career', 'teammates'],
    trigger: 'matchEve',
    once: true,
    condition: (s) => hasClub(s) && s.user.squad === 'first' && seniorApps(s) < 2 && userAge(s) < 23 && !s.user.injury,
    weight: () => 0.35,
    prepare: (s, rng) => {
      const m = mate(s, rng);
      return { mate: m?.first ?? 'the captain', mateId: m?.id ?? -1, opp: opponentName(s) };
    },
    title: () => 'The night before',
    text: (_s, c) => `Tomorrow could be the day: the coach has been hinting all week that you will get minutes against ${c.opp}. It is midnight and you are staring at the ceiling, replaying every scenario.`,
    choices: [
      {
        label: 'Call home',
        hint: '+family, +morale',
        auto: 1.5,
        apply: (s) => {
          fx(s, { family: 6, morale: 3 });
          return 'Your mum cries, your dad gives you a tactical briefing and everyone wants tickets. You fall asleep smiling.';
        },
      },
      {
        label: 'Watch clips of your best moments',
        hint: '+morale, +form',
        auto: 1,
        apply: (s) => {
          fx(s, { morale: 5, form: 3, sleep: 0.95 });
          return 'Ten minutes of your best goals and tackles. You remember why you are here.';
        },
      },
      {
        label: 'Message a senior teammate for advice',
        hint: '+teammate, +morale',
        auto: 1.2,
        apply: (s, c) => {
          bump(s, c.mateId, 8);
          fx(s, { morale: 3 });
          return `${c.mate} replies within a minute: "Enjoy it. First touch simple, first pass forward, and never forget you earned this."`;
        },
      },
      {
        label: 'The sports psychologist\'s breathing routine',
        hint: 'sleep better, −mental fatigue',
        auto: (s) => (hasTrait(s.user, 'professional') ? 1.8 : 0.8),
        apply: (s) => {
          fx(s, { mental: -8, sleep: 1.1, prof: 1 });
          return 'In for four, hold for four, out for six. You are asleep before the tenth breath.';
        },
      },
    ],
  },
  {
    id: 'initiation_song',
    category: 'club',
    tags: ['teammates'],
    trigger: 'evening',
    condition: (s) => hasClub(s) && s.user.squad === 'first' && newInFirstTeam(s) && !s.events.flags[`initiation-${s.user.clubId}`] && peopleOf(s, 'teammate').length > 0 && isSeason(s),
    weight: () => 0.04,
    cooldown: 60,
    prepare: (s, rng) => {
      const m = mate(s, rng);
      return m ? { mate: m.first, mateId: m.id } : null;
    },
    title: (_s, c) => variant(c, ['Initiation night', 'Sing for your supper', 'The chair in the middle of the room']),
    text: (s, c) => {
      const before = recall(s, 'initiationSong');
      const refused = recall(s, 'refusedInitiation') !== undefined;
      const base = `Team hotel, after dinner on your first away trip with ${clubName(s)}. ${c.mate} drags a chair into the middle of the room and hands you a spoon for a microphone. "New signings sing. Those are the rules."`;
      if (before === 'ballad') return `${base} Somebody has already found the video of your power ballad at your old club.`;
      if (before === 'rap') return `${base} Word of your rap about your old coach has travelled.`;
      if (refused) return `${base} Last time you refused, and it took months to win the dressing room back.`;
      return base;
    },
    choices: [
      {
        label: 'Belt out a power ballad',
        hint: '+teammates, +social',
        auto: 1.6,
        apply: (s, c) => {
          s.events.flags[`initiation-${s.user.clubId}`] = s.day;
          remember(s, 'initiationSong', 'ballad');
          bump(s, c.mateId, 5);
          fx(s, { teammates: 6, social: 5, morale: 3, followers: 0.005 });
          return 'Key change, eyes closed, one knee on the carpet. A standing ovation. Somebody filmed it, obviously.';
        },
      },
      {
        label: 'Rap about the coach',
        hint: '++teammates · the coach might not laugh',
        auto: (s) => (hasTrait(s.user, 'flair') || hasTrait(s.user, 'media') ? 1.4 : 0.6),
        apply: (s, _c, rng) => {
          s.events.flags[`initiation-${s.user.clubId}`] = s.day;
          remember(s, 'initiationSong', 'rap');
          fx(s, { teammates: 8, social: 5 });
          if (rng.chance(0.5)) {
            fx(s, { coach: 3 });
            return `Sixteen bars about ${coachName(s)}'s touchline jacket. He laughs loudest of all.`;
          }
          fx(s, { coach: -4 });
          return `The lads are crying with laughter. ${coachName(s)} smiles with his mouth, not his eyes.`;
        },
      },
      {
        label: 'Refuse — you are here to play football',
        hint: '−teammates · they will not forget',
        remember: 'refusedInitiation',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 0.9 : 0.25),
        apply: (s, c, rng) => {
          s.events.flags[`initiation-${s.user.clubId}`] = s.day;
          fx(s, { teammates: -7, prof: 1 });
          queueEvent(s, 'initiation_payback', rng.int(20, 60));
          return `Silence. Then booing. ${c.mate} shakes his head: "Big mistake, new boy."`;
        },
      },
    ],
  },
  {
    id: 'initiation_payback',
    category: 'club',
    tags: ['teammates'],
    trigger: 'queued',
    condition: (s) => hasClub(s) && s.user.squad === 'first',
    title: () => 'Payback',
    text: () => 'You come out of the shower after training to find your clothes gone, your car keys frozen in a block of ice and a sign on your locker: "SINGERS ONLY". The senior players have long memories.',
    choices: [
      {
        label: 'Take it on the chin — sing at the Christmas party',
        hint: '++teammates',
        auto: 2,
        apply: (s) => {
          remember(s, 'initiationSong', 'late');
          fx(s, { teammates: 9, morale: 2 });
          return 'Better late than never. Your festive classic gets a standing ovation and the hatchet is buried.';
        },
      },
      {
        label: 'Walk to your car in a towel',
        hint: '+teammates, +followers',
        auto: 1,
        apply: (s) => {
          fx(s, { teammates: 5, followers: 0.01, repLocal: 0.5 });
          return 'Someone films you defrosting your keys in a towel. It is the club channel\'s most-watched video of the month.';
        },
      },
      {
        label: 'Complain to the coach',
        hint: '+coach · −−teammates',
        auto: 0.3,
        apply: (s) => {
          fx(s, { teammates: -8, coach: 1 });
          return 'The coach sighs and has a word. The lads stop sitting with you at lunch.';
        },
      },
    ],
  },
  {
    id: 'agent_poaching',
    category: 'career',
    tags: ['agent', 'money'],
    trigger: 'weekly',
    cooldown: 500,
    condition: (s) => hasClub(s) && !!agent(s) && Math.max(s.user.rep.national, s.user.rep.world) >= 20,
    weight: () => 0.02,
    prepare: (s) => {
      const cur = agent(s);
      const rep = Math.max(s.user.rep.national, s.user.rep.world, s.user.rep.local * 0.5);
      const opts = agentOptions(s);
      const idx = opts.map((a, i) => ({ a, i })).filter(({ a }) => a.skill > (cur?.skill ?? 0.5) + 0.05 && rep >= a.minRep && a.last !== cur?.last).pop()?.i;
      if (idx === undefined) return null;
      return { name: `${opts[idx].first} ${opts[idx].last}`, idx };
    },
    title: (_s, c) => variant(c, ['A rival agent', 'Poached?']),
    text: (s, c) => `${c.name} — one of the most powerful agents in football — sits down opposite you in a hotel bar. "${agentName(s)} is a nice person. Nice people get you nice contracts. I get you the contract." The business card is black.`,
    choices: [
      {
        label: 'Stay loyal to your agent',
        hint: '++agent relationship',
        remember: 'loyalToAgent',
        auto: (s) => (hasTrait(s.user, 'loyal') ? 2.5 : 1.4),
        apply: (s, c) => {
          const a = agent(s);
          if (a) bumpAffinity(a, 12);
          fx(s, { morale: 1 });
          return `You tell ${c.name} you are happy where you are. When you mention it to your agent there is a long silence — then a heartfelt thank-you.`;
        },
      },
      {
        label: 'Switch agents',
        hint: 'a stronger agent · a termination fee',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 1.5 : 0.7),
        apply: (s, c) => {
          const old = agentName(s);
          const a = agentOptions(s)[Number(c.idx)];
          if (!a) return 'The deal falls through at the last minute.';
          const err = hireAgent(s, a);
          return err ?? `${a.first} ${a.last} is your new agent. ${old} gets a polite email and a termination fee.`;
        },
      },
      {
        label: 'Use it to cut your agent\'s fee',
        hint: 'a lower agent fee · −agent relationship',
        auto: 0.8,
        apply: (s) => {
          const a = agent(s);
          if (!a) return 'There is no one left to negotiate with.';
          a.fee = Math.max(0.04, Math.round(((a.fee ?? 0.08) - 0.02) * 100) / 100);
          bumpAffinity(a, -8);
          return `Your agent's fee drops to ${Math.round((a.fee ?? 0) * 100)}%. The phone calls get a little shorter.`;
        },
      },
    ],
  },
  {
    id: 'first_payslip',
    category: 'money',
    tags: ['money', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && s.user.contract.kind === 'pro' && userAge(s) < 23 && s.user.contract.wage >= 400,
    weight: () => 0.25,
    title: () => 'Your first proper payslip',
    text: (s) => `Your first professional payslip lands: ${formatMoney(s, s.user.contract.wage)} a week. More than ${relative(s, 'mother')?.first ?? 'your mum'} earns in a month. Suddenly old classmates want to "catch up".`,
    choices: [
      {
        label: 'Treat your parents',
        hint: '++family',
        available: (s) => canAfford(s, cost(s, 800)),
        auto: 1.6,
        apply: (s) => {
          fx(s, { money: -cost(s, 800), moneyLabel: 'A treat for your parents', family: 10, morale: 3 });
          remember(s, 'treatedParents');
          return 'A slap-up dinner and a new washing machine for your mum. Your dad pretends not to be impressed and tells the whole street.';
        },
      },
      {
        label: 'Put most of it aside',
        hint: 'savings · +money happiness',
        auto: (s) => (hasTrait(s.user, 'professional') ? 2 : 1),
        apply: (s) => {
          if (s.life.money > 2000) invest(s, 'savings', Math.round(s.life.money * 0.4));
          s.life.happiness.money = clamp(s.life.happiness.money + 5, 0, 100);
          fx(s, { prof: 1 });
          return 'A savings account, a budget spreadsheet and a very boring, very sensible feeling.';
        },
      },
      {
        label: 'New watch, new wardrobe',
        hint: '+morale, +followers · −money, −professionalism',
        available: (s) => canAfford(s, cost(s, 2000)),
        auto: (s) => (hasTrait(s.user, 'party') || hasTrait(s.user, 'media') ? 1.6 : 0.5),
        apply: (s) => {
          fx(s, { money: -cost(s, 2000), moneyLabel: 'Shopping spree', morale: 5, followers: 0.02, prof: -1 });
          return 'The watch is heavier than it looks. So is the bill.';
        },
      },
    ],
  },
  {
    id: 'loan_talk',
    category: 'career',
    tags: ['career', 'coach'],
    trigger: 'weekly',
    cooldown: 300,
    condition: (s) => hasClub(s) && s.user.contract.kind === 'pro' && s.user.squad === 'first' && userAge(s) < 22 && inTransferWindow(s.day) && s.day - seasonStart(s.season) > 35 && s.user.season.league.apps + s.user.season.cup.apps < 4,
    weight: () => 0.12,
    title: () => 'Out on loan?',
    text: (s) => `${coachName(s)} calls you into his office. "You are not going to play many minutes here this season. A loan would do you good — real games, real pressure. Think about it."`,
    choices: [
      {
        label: 'Go and play every week',
        hint: 'the club looks for a loan move',
        auto: 1.4,
        apply: (s) => {
          s.events.flags.wantsLoan = s.day;
          fx(s, { coach: 2, morale: 1 });
          return 'The club starts making calls. A loan offer should follow within days.';
        },
      },
      {
        label: 'Stay and fight for your place',
        hint: '+coach, +professionalism · −morale',
        auto: 1,
        apply: (s) => {
          s.user.effort = clamp(s.user.effort + 0.05, 0, 1);
          fx(s, { coach: 3, prof: 2, morale: -2 });
          return '"Then show me." You are first out on the training pitch every morning.';
        },
      },
      {
        label: 'Ask your agent to find a permanent move',
        hint: 'transfer interest · −coach',
        available: (s) => (agent(s) ? true : 'You have no agent'),
        auto: 0.5,
        apply: (s) => {
          s.events.flags.agentPush = s.day;
          fx(s, { coach: -5 });
          return 'Your agent starts calling round. The coach hears about it by lunchtime.';
        },
      },
    ],
  },
  {
    id: 'viral_skill',
    category: 'media',
    tags: ['media', 'fans'],
    trigger: 'morning',
    cooldown: 400,
    condition: (s) => hasClub(s) && userAge(s) < 26 && s.user.followers < 300000 && !s.user.injury,
    weight: (s) => (hasTrait(s.user, 'flair') ? 0.006 : 0.003),
    title: (_s, c) => variant(c, ['Gone viral', 'Ten million views']),
    text: (s, c) =>
      vary(s, c, [
        'Someone filmed you in training: a rainbow flick over a defender and a volley into the top corner. Overnight the clip has more views than {hometown} has people.',
        'A fan\'s video from the stands — your outrageous back-heel assist — is everywhere. Even your old PE teacher has shared it.',
        'The club posted a slow-motion clip of your first touch from a sixty-yard pass. Three million views and counting; every comment is a fire emoji.',
      ]),
    choices: [
      {
        label: 'Repost it with a cheeky caption',
        hint: '++followers · the coach prefers modesty',
        auto: (s) => (hasTrait(s.user, 'media') ? 2 : 1),
        apply: (s) => {
          fx(s, { followers: Math.max(1500, s.user.followers * 0.2), coach: -2, prof: -1, morale: 4 });
          return 'Your caption gets more likes than the clip. The coach mentions "staying grounded" at training. Twice.';
        },
      },
      {
        label: 'Credit your teammates',
        hint: '+followers, +teammates',
        auto: 1.5,
        apply: (s) => {
          fx(s, { followers: Math.max(600, s.user.followers * 0.08), teammates: 3, repLocal: 1 });
          return '"None of it happens without the lads." The dressing room approves.';
        },
      },
      {
        label: 'Stay off your phone',
        hint: '+professionalism',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 2 : 0.6),
        apply: (s) => {
          fx(s, { prof: 2, coach: 1 });
          return 'You find out how viral it went from your mum, two days later.';
        },
      },
    ],
  },
  {
    id: 'fake_account',
    category: 'media',
    tags: ['media', 'fans', 'integrity'],
    trigger: 'evening',
    cooldown: 900,
    condition: (s) => s.user.followers > 8000,
    weight: () => 0.0025,
    title: () => 'Not you',
    text: () => 'Fans keep thanking you for "the giveaway". Someone has set up an account with your name and photos, promising signed shirts in exchange for bank details — and hundreds of people have already paid.',
    choices: [
      {
        label: 'Get the club\'s lawyers on it',
        hint: 'costs money · sorted quickly',
        auto: 1.5,
        apply: (s) => {
          fx(s, { money: -cost(s, 1500), moneyLabel: 'Legal fees', repLocal: 1 });
          return 'The account disappears within a day and the platform refunds most of the victims.';
        },
      },
      {
        label: 'Post a warning video',
        hint: '+followers, +local reputation',
        auto: 1.2,
        apply: (s) => {
          fx(s, { followers: 0.03, repLocal: 1.5, energy: -2 });
          return '"If it does not have the blue tick, it is not me." Shared a hundred thousand times.';
        },
      },
      {
        label: 'Pay the victims back yourself',
        hint: '++local reputation · costs money',
        available: (s) => canAfford(s, cost(s, 6000)),
        auto: 0.8,
        apply: (s) => {
          fx(s, { money: -cost(s, 6000), moneyLabel: 'Refunding scam victims', repLocal: 3, repNat: 1 });
          s.life.charity.points += 2;
          return 'Every fan who was scammed gets their money back — and a signed photo. A real one.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ national team and agent
  {
    id: 'youth_international',
    category: 'national',
    tags: ['national', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => ['U17', 'U19', 'U21'].includes(s.user.national),
    weight: () => 0.4,
    title: () => 'Picked for your country',
    text: (s) => `An email from the federation: you are in the ${nationName(s.user.nat)} ${s.user.national} squad for the next international window. Your name, in the same list as players you have watched on TV.`,
    choices: [
      {
        label: 'Fly the family out to watch',
        hint: '++family · costs money',
        available: (s) => canAfford(s, cost(s, 600)),
        auto: 1.4,
        apply: (s) => {
          fx(s, { family: 10, morale: 5, money: -cost(s, 600), moneyLabel: 'Family travel' });
          return 'Your mum brings a flag bigger than she is. You can hear her during the anthem.';
        },
      },
      {
        label: 'Celebrate with your clubmates',
        hint: '+teammates, +social',
        auto: 1,
        apply: (s) => {
          fx(s, { teammates: 3, social: 5, morale: 4 });
          return 'Pizza in the canteen and a lot of jokes about your new tracksuit.';
        },
      },
      {
        label: 'Treat it as just another week',
        hint: '+professionalism',
        auto: (s) => (hasTrait(s.user, 'professional') ? 1.6 : 0.6),
        apply: (s) => {
          fx(s, { prof: 2, coach: 1 });
          return 'Same routine, same bedtime. You pack your boots the night before and sleep fine.';
        },
      },
    ],
  },
  {
    id: 'first_callup',
    category: 'national',
    tags: ['national', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => s.user.national === 'senior' && s.user.caps === 0,
    weight: () => 0.6,
    title: () => 'The call-up',
    text: (s) => `Your phone rings during dinner. The ${nationName(s.user.nat)} national coach's assistant: "You are in the senior squad for the next internationals. Congratulations." You have dreamed about this call since you were six.`,
    choices: [
      {
        label: 'Call your parents first',
        hint: '++family, +morale',
        auto: 2,
        apply: (s) => {
          remember(s, 'firstCallup');
          fx(s, { family: 10, morale: 6 });
          return `${relative(s, 'father')?.first ?? 'Your dad'} goes completely silent. Then you hear him shouting the news out of the window to the whole street.`;
        },
      },
      {
        label: 'Post the news',
        hint: '++followers, +national reputation',
        auto: (s) => (hasTrait(s.user, 'media') ? 2 : 1),
        apply: (s) => {
          remember(s, 'firstCallup');
          fx(s, { followers: 0.05, repNat: 1, morale: 5 });
          return 'A photo of you aged six in a national shirt three sizes too big. The likes do not stop for days.';
        },
      },
      {
        label: 'Keep it quiet until it is official',
        hint: '+professionalism, +coach',
        auto: 0.8,
        apply: (s) => {
          remember(s, 'firstCallup');
          fx(s, { prof: 1, coach: 2, morale: 4 });
          return 'You tell nobody, and grin through training like an idiot. The coach knows exactly why.';
        },
      },
    ],
  },
  {
    id: 'tournament_fever',
    category: 'national',
    tags: ['national', 'fans'],
    trigger: 'weekly',
    cooldown: 600,
    condition: (s) => s.user.national === 'senior' && month(s) === 6 && s.fixtures.some((f) => f.national && !f.played && f.day >= s.day && f.day < s.day + 25 && s.nationalTeams.some((t) => (t.id === f.home || t.id === f.away) && t.nation === s.user.nat && t.level === 'senior')),
    weight: () => 0.5,
    title: (_s, c) => variant(c, ['Tournament fever', 'A nation holds its breath']),
    text: (s, c) =>
      vary(s, c, [
        'The whole of {nation} is painted in national colours. Your face is on a cereal box, {hometown} has hung flags from every lamp post and the team hotel is surrounded by fans.',
        'The tournament starts in a week. Every advert on TV is about the national team, and your old school has renamed its football pitch after you "for the summer".',
      ]),
    choices: [
      {
        label: 'Media blackout — total focus',
        hint: '+professionalism, −mental fatigue',
        auto: 1.4,
        apply: (s) => {
          fx(s, { prof: 2, mental: -6 });
          return 'Phone in a drawer, curtains shut, just football. The noise stays outside.';
        },
      },
      {
        label: 'Fly the family out',
        hint: '++family · costs money',
        available: (s) => canAfford(s, cost(s, 6000)),
        auto: 1.4,
        apply: (s) => {
          fx(s, { family: 10, morale: 4, money: -cost(s, 6000), moneyLabel: 'Family at the tournament' });
          return 'Your family in the stand for every game. Your mum learns the words to every chant.';
        },
      },
      {
        label: 'Visit the fan zone',
        hint: '+national reputation, +followers · −energy',
        auto: 1,
        apply: (s) => {
          fx(s, { repNat: 3, followers: 0.02, energy: -5 });
          return 'Ten thousand fans, one stage and you leading the singing. The clip opens the evening news.';
        },
      },
    ],
  },
  {
    id: 'agent_transfer_push',
    category: 'career',
    tags: ['agent', 'career'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => hasClub(s) && !!agent(s) && s.user.contract.kind === 'pro' && s.user.squad === 'first' && !s.user.transferRequest && userAge(s) >= 22 && userAge(s) < 31 && s.user.rep.national >= 20,
    weight: () => 0.008,
    title: () => 'Force the move?',
    text: (s) => `${agentName(s)} is pacing your kitchen. "${clubName(s)} will never sell you at the right price unless you make them. Hand in a transfer request, and the big clubs will come. Trust me."`,
    choices: [
      {
        label: 'Hand in the request',
        hint: 'more transfer interest · −coach, −fans',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 1 : 0.2),
        apply: (s) => {
          requestTransfer(s);
          return 'The request is on the chairman\'s desk by lunchtime. The fans find out by dinner.';
        },
      },
      {
        label: 'Ask him to sound out clubs quietly',
        hint: 'transfer interest · no fuss',
        auto: 1.2,
        apply: (s) => {
          s.events.flags.agentPush = s.day;
          const a = agent(s);
          if (a) bumpAffinity(a, 3);
          return 'A few discreet phone calls. If someone wants you, they will make it known in the window.';
        },
      },
      {
        label: 'Tell him you are happy here',
        hint: '+club, +fans · −agent relationship',
        remember: 'happyHere',
        auto: (s) => (hasTrait(s.user, 'loyal') ? 2.5 : 1.2),
        apply: (s) => {
          const a = agent(s);
          if (a) bumpAffinity(a, -6);
          fx(s, { coach: 2, repLocal: 1 });
          return 'He sighs and puts his phone away. "Your career, your call."';
        },
      },
    ],
  },

  // ------------------------------------------------------------ the prime years
  {
    id: 'rival_club_interest',
    category: 'career',
    tags: ['career', 'fans'],
    trigger: 'weekly',
    cooldown: 900,
    condition: (s) => {
      const c = club(s, s.user.clubId);
      return !!c && c.rivalId >= 0 && c.rivalId !== c.id && s.user.contract.kind === 'pro' && s.user.squad === 'first' && s.user.rep.local > 20;
    },
    weight: () => 0.008,
    title: () => 'The enemy calls',
    text: (s) => `${agent(s) ? 'Your agent sounds nervous on the phone' : 'A director you have never met calls your mobile'}: "Do not shoot the messenger. ${rivalName(s)} want you. Big wages. They know exactly what it would do to the fans at ${clubName(s)}."`,
    choices: [
      {
        label: '"Never. Not them."',
        hint: '++fans, +morale',
        remember: 'snubbedRival',
        auto: (s) => (hasTrait(s.user, 'loyal') ? 3 : 1.5),
        apply: (s) => {
          fx(s, { repLocal: 6, morale: 3, coach: 2 });
          return 'It leaks — and for once that is good news. A new banner appears at the next home game: your face and the words "ONE OF OUR OWN".';
        },
      },
      {
        label: 'Listen to the offer',
        hint: 'they will bid in the window · the fans may find out',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 1 : 0.4),
        apply: (s, _c, rng) => {
          const c = club(s, s.user.clubId)!;
          s.events.flags.tappedBy = c.rivalId;
          s.events.flags.tappedDay = s.day;
          if (rng.chance(0.4)) {
            fx(s, { repLocal: -8, coach: -4, followers: -0.01 });
            return 'The meeting leaks. Your car is egged in the training-ground car park.';
          }
          return 'Discreet coffee, impressive numbers. They will move when the window opens.';
        },
      },
      {
        label: 'Use it to get a better contract',
        hint: 'a possible new deal · a little −coach',
        auto: 1,
        apply: (s, _c, rng) => {
          delete s.events.flags.lastImproved;
          checkImprovedContract(s, rng);
          fx(s, { coach: -2 });
          return 'Your interest is made known upstairs. Funny how quickly the board finds money for a new deal.';
        },
      },
    ],
  },
  {
    id: 'injured_teammate_secret',
    category: 'club',
    tags: ['teammates', 'health'],
    trigger: 'morning',
    cooldown: 600,
    condition: (s) => hasClub(s) && s.user.squad === 'first' && isSeason(s) && peopleOf(s, 'teammate').length > 0,
    weight: () => 0.003,
    prepare: (s, rng) => {
      const m = mate(s, rng);
      return m ? { mate: m.first, mateId: m.id } : null;
    },
    title: () => 'Keep it between us',
    text: (_s, c) => `In the physio room you catch ${c.mate} swallowing painkillers before training. "My knee has been killing me for weeks. If I tell them, I lose my place. Big game on Saturday. Keep it between us, yeah?"`,
    choices: [
      {
        label: 'Tell the physio',
        hint: '+coach, +professionalism · he will be furious',
        auto: 1.4,
        apply: (s, c) => {
          bump(s, c.mateId, -15);
          fx(s, { coach: 4, prof: 2 });
          return 'The scan shows a small tear: another week on it and he would have been out for months. He does not speak to you for a fortnight. Then he buys you a coffee.';
        },
      },
      {
        label: 'Keep his secret',
        hint: '+friendship · if his knee goes…',
        remember: 'keptSecret',
        auto: 1,
        apply: (s, c, rng) => {
          bump(s, c.mateId, 10);
          if (rng.chance(0.5)) {
            fx(s, { teammates: -2, morale: -4, coach: -2 });
            return 'He lasts twenty minutes on Saturday before the knee goes. Four months out. The physio looks at you for a little too long.';
          }
          return 'He gets through the game and the knee settles. This time.';
        },
      },
      {
        label: 'Persuade him to see the doctor himself',
        hint: 'it might work · +friendship',
        auto: (s) => (hasTrait(s.user, 'leader') ? 2 : 1.1),
        apply: (s, c, rng) => {
          if (rng.chance(hasTrait(s.user, 'leader') ? 0.8 : 0.6)) {
            bump(s, c.mateId, 6);
            fx(s, { coach: 2 });
            return 'It takes an hour and a lot of coffee, but he goes. Caught just in time.';
          }
          bump(s, c.mateId, -2);
          return 'He refuses. You have done what you can — and now you are carrying his secret too.';
        },
      },
    ],
  },
  {
    id: 'charity_match',
    category: 'social',
    tags: ['charity', 'fans'],
    trigger: 'weekly',
    cooldown: 330,
    perSeason: 1,
    condition: (s) => [6, 7].includes(month(s)) && Math.max(s.user.rep.national, s.user.rep.local * 0.6) >= 15 && !s.user.injury,
    weight: () => 0.1,
    title: (_s, c) => variant(c, ['Charity match', 'Stars for a good cause', 'The summer charity game']),
    text: (s, c) =>
      vary(s, c, [
        'A celebrity charity match at the {city} stadium: musicians, actors, a few retired legends and a sold-out crowd raising money for the children\'s hospital. They want you on the team sheet.',
        'A retired pro is organising a summer charity game for the hospice in {hometown}, and has asked for you personally. Forty thousand tickets, live on TV, and a very unfit comedian at right-back.',
        'The players\' union summer match is on again: this year the money goes to grassroots pitches. The organisers promise "a gentle run-out". They say that every year.',
      ]),
    choices: [
      {
        label: 'Play the full ninety',
        hint: '+charity, +reputation · a small injury risk',
        auto: 1.4,
        apply: (s, _c, rng) => {
          s.life.charity.points += 4;
          fx(s, { repNat: 2, repLocal: 2, followers: 0.02, energy: -10 });
          if (rng.chance(0.06)) {
            startUserInjury(s, rng, 'activity');
            return 'A crunching tackle from a former boxer turned TV chef. You leave on a stretcher, to a standing ovation.';
          }
          return 'Two assists, one nutmeg on a pop star and a cheque the size of a door for the cause.';
        },
      },
      {
        label: 'Twenty minutes, then sign autographs',
        hint: '+charity, +local reputation',
        auto: 1.6,
        apply: (s, _c, rng) => {
          s.life.charity.points += 3;
          fx(s, { repLocal: 2, followers: 0.01, energy: -4 });
          if (rng.chance(0.015)) startUserInjury(s, rng, 'activity');
          return 'A cameo, a penalty in the bottom corner and two hours of selfies by the tunnel.';
        },
      },
      {
        label: 'Donate instead',
        hint: '+charity · costs money',
        available: (s) => canAfford(s, wages(s, 1, 1500)),
        auto: 0.8,
        apply: (s) => {
          const amount = wages(s, 1, 1500);
          donate(s, amount);
          return `You send ${formatMoney(s, amount)} and a signed shirt for the auction. It goes for twice your donation.`;
        },
      },
      {
        label: 'Rest — pre-season is coming',
        hint: '+energy',
        auto: 0.5,
        apply: (s) => {
          fx(s, { energy: 10, morale: -1 });
          return 'You watch it on TV from the sofa. The comedian scores.';
        },
      },
    ],
  },
  {
    id: 'national_politics',
    category: 'national',
    tags: ['national', 'media'],
    trigger: 'weekly',
    cooldown: 500,
    condition: (s) => hasClub(s) && s.user.national !== 'senior' && !s.events.flags.intlRetired && s.user.rep.national >= 30 && userAge(s) >= 21 && userAge(s) <= 32,
    weight: () => 0.015,
    prepare: (s) => {
      const rivals = s.world.npcs.filter((n) => n.nat === s.user.nat && n.pos === s.user.pos && n.clubId >= 0 && n.clubId !== s.user.clubId && n.squad === 'first').sort((a, b) => b.ovr - a.ovr);
      if (!rivals.length) return null;
      const n = rivals[0];
      return { other: `${n.first} ${n.last}`, otherClub: club(s, n.clubId)?.name ?? 'his club' };
    },
    title: () => 'Left out — again',
    text: (s, c) => `The ${nationName(s.user.nat)} squad is announced and your name is missing again. ${c.other} of ${c.otherClub} — who played for the national coach at his old club — is in. A journalist asks for your reaction.`,
    choices: [
      {
        label: 'Bite your tongue',
        hint: '+professionalism, +reputation',
        auto: 2,
        apply: (s) => {
          fx(s, { prof: 1, repNat: 1, morale: -2 });
          return '"I will keep working." Dull, dignified — and the national coach notices.';
        },
      },
      {
        label: 'Speak out',
        hint: '+fans who agree · the national coach may hold a grudge',
        auto: (s) => (hasTrait(s.user, 'hothead') ? 1.5 : 0.4),
        apply: (s) => {
          s.events.flags.nationalSnub = s.day;
          fx(s, { followers: 0.02, repLocal: 2, morale: 2 });
          return 'Half the country agrees with you. The national coach is not in that half.';
        },
      },
      {
        label: 'Ask for a meeting with the national coach',
        hint: 'clear the air',
        auto: 1,
        apply: (s, _c, rng) => {
          if (rng.chance(0.5)) {
            s.events.flags.nationalNod = s.day;
            fx(s, { repNat: 1, morale: 2 });
            return 'He listens, and tells you exactly what he wants to see. "Keep this form and you will be in the next squad."';
          }
          return 'He is too busy. His assistant sends a polite email with the national coach\'s best wishes.';
        },
      },
    ],
  },
  {
    id: 'captain_bonus_talks',
    category: 'club',
    tags: ['teammates', 'money'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => hasClub(s) && s.user.squad === 'first' && isSeason(s) && peopleOf(s, 'teammate').length > 0 && (!!s.events.flags[`captain-${s.user.clubId}`] || (hasTrait(s.user, 'leader') && userAge(s) >= 24)),
    weight: () => 0.015,
    prepare: (s, rng) => ({ mate: mate(s, rng)?.first ?? 'the goalkeeper' }),
    title: () => 'Players\' representative',
    text: (s, c) => `The squad want a better bonus scheme for the cup run, and they have chosen you to take it to the board of ${clubName(s)}. The chief executive's opening offer is, in ${c.mate}'s words, "an insult".`,
    choices: [
      {
        label: 'Fight hard for the lads',
        hint: '+teammates, +money · the board will remember',
        auto: 1.5,
        apply: (s, _c, rng) => {
          fx(s, { teammates: 6, money: wages(s, 0.5, 500), moneyLabel: 'Squad bonus scheme', coach: -1, morale: 3 });
          if (rng.chance(0.3)) {
            fx(s, { repLocal: -1.5 });
            return 'You get the deal — but someone leaks the numbers and the papers paint the squad as greedy.';
          }
          return 'Three meetings and one slammed door later, the board doubles its offer. The lads chant your name in the canteen.';
        },
      },
      {
        label: 'Accept the first offer',
        hint: '+club · −teammates',
        auto: 0.5,
        apply: (s) => {
          fx(s, { coach: 3, teammates: -5 });
          return 'The chief executive shakes your hand warmly. The dressing room is noticeably cooler.';
        },
      },
      {
        label: 'Tie the bonus to a charity donation',
        hint: '+charity, +reputation',
        auto: 1.2,
        apply: (s) => {
          s.life.charity.points += 3;
          fx(s, { repLocal: 3, teammates: 2, coach: 1 });
          return 'Every goal in the cup run now pays for a hospital bed as well. Not even the board can say no to that.';
        },
      },
    ],
  },
  {
    id: 'teammate_wedding',
    category: 'social',
    tags: ['teammates', 'friends'],
    trigger: 'weekly',
    cooldown: 600,
    condition: (s) => hasClub(s) && [6, 7].includes(month(s)) && userAge(s) >= 21 && peopleOf(s, 'teammate').some((p) => p.affinity > 50),
    weight: () => 0.04,
    perSeason: 1,
    prepare: (s, rng) => {
      const list = peopleOf(s, 'teammate').filter((p) => p.affinity > 50);
      if (!list.length) return null;
      const m = rng.pick(list);
      return { mate: m.first, mateId: m.id, place: rng.pick(['a vineyard in the hills', 'a castle by a lake', 'a beach on an island', 'his home village', 'a converted barn in the countryside']) };
    },
    title: (_s, c) => variant(c, ['Wedding invitation', 'Save the date']),
    text: (_s, c) => `${c.mate} is getting married at ${c.place} this summer and you are on the guest list — one of only three teammates. Flights, a suit, a gift… and the stag weekend.`,
    choices: [
      {
        label: 'Go, with a generous gift',
        hint: '++friendship, +teammates · costs money',
        available: (s) => canAfford(s, cost(s, 3000)),
        auto: 1.5,
        apply: (s, c) => {
          bump(s, c.mateId, 15);
          fx(s, { teammates: 2, money: -cost(s, 3000), moneyLabel: 'Wedding gift and travel', social: 6, energy: -6 });
          return `You dance badly, cry during the vows and give a gift ${c.mate} will actually use. A great weekend.`;
        },
      },
      {
        label: 'Go for the day',
        hint: '+friendship',
        auto: 1.2,
        apply: (s, c) => {
          bump(s, c.mateId, 8);
          fx(s, { money: -cost(s, 800), moneyLabel: 'Wedding travel', social: 4 });
          return 'In for the ceremony, out after the first dance. He is just happy you came.';
        },
      },
      {
        label: 'Send a gift and your apologies',
        hint: 'a little −friendship',
        auto: 0.5,
        apply: (s, c) => {
          bump(s, c.mateId, -3);
          fx(s, { money: -cost(s, 300), moneyLabel: 'Wedding gift' });
          return `${c.mate} says he understands. The photos suggest you missed a great party.`;
        },
      },
    ],
  },
  {
    id: 'podcast_invite',
    category: 'media',
    tags: ['media'],
    trigger: 'weekly',
    cooldown: 300,
    perSeason: 1,
    condition: (s) => hasClub(s) && s.user.followers > 15000,
    weight: () => 0.02,
    prepare: (_s, rng) => ({ show: rng.pick(['The Far Post', 'Boots Off', 'Half-Time Oranges', 'The Dressing Room Door', 'Back of the Net']) }),
    title: (_s, c) => variant(c, ['Podcast invitation', 'On the mic']),
    text: (s, c) =>
      vary(s, c, [
        '"{show}", the most popular football podcast in the country, wants you as a guest. Two hours, no press officer, "just a chat between mates".',
        'The hosts of "{show}" have been begging your agent for months. They promise it will be fun. Podcasts always promise that.',
        '"{show}" is recording a live episode in {city}, in front of eight hundred fans, and wants you on stage for the second half.',
      ]),
    choices: [
      {
        label: 'Open up about the mental side',
        hint: '+national reputation, −mental fatigue',
        auto: 1.4,
        apply: (s) => {
          fx(s, { repNat: 2, followers: 0.02, mental: -8, morale: 2 });
          return 'You talk about pressure, anxiety and the nights you could not sleep. Hundreds of messages arrive from people who needed to hear it.';
        },
      },
      {
        label: 'Tell dressing-room stories',
        hint: '++followers · teammates and coach wince',
        auto: (s) => (hasTrait(s.user, 'media') ? 1.6 : 0.6),
        apply: (s) => {
          fx(s, { followers: 0.05, teammates: -4, coach: -3 });
          return 'The story about the kit man and the goat goes viral. The kit man is not amused.';
        },
      },
      {
        label: 'Plug your sponsor',
        hint: '+money',
        available: (s) => (s.life.sponsors.length ? true : 'You have no sponsor'),
        auto: 0.8,
        apply: (s) => {
          fx(s, { money: wages(s, 0.2, 400), moneyLabel: 'Sponsor bonus', followers: 0.01 });
          return 'Smooth, professional, slightly robotic. The sponsor sends a fruit basket.';
        },
      },
      {
        label: 'Decline',
        hint: '+professionalism',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 2 : 0.5),
        apply: (s) => {
          fx(s, { prof: 1 });
          return 'Your agent sends the usual polite no.';
        },
      },
    ],
  },
  {
    id: 'coach_position_switch',
    category: 'club',
    tags: ['coach'],
    trigger: 'morning',
    cooldown: 900,
    condition: (s) => hasClub(s) && s.user.squad === 'first' && s.user.pos !== 'GK' && userAge(s) >= 20 && userAge(s) < 31 && isSeason(s) && coachAffinity(s) > 35,
    weight: () => 0.0015,
    prepare: (s) => {
      const roles: Record<string, string> = { CF: 'out wide on the left', AM: 'as a false nine', CM: 'in the holding role', DM: 'at centre-back', CB: 'at right-back', LB: 'as a left wing-back', RB: 'as a right wing-back', LM: 'up front', RM: 'up front' };
      return { role: roles[s.user.pos] ?? 'in a new role' };
    },
    title: () => 'A new role',
    text: (s, c) => `${coachName(s)} has an idea. With injuries piling up he wants to try you ${c.role}. "Different angles, different demands. I think you have it in you."`,
    choices: [
      {
        label: 'Give it a go',
        hint: '+coach, +tactics · a learning curve',
        remember: 'versatile',
        auto: 1.5,
        apply: (s) => {
          train(s, 'tactical', 3);
          fx(s, { coach: 8, morale: -1, form: -3 });
          return 'Your first game there is a little chaotic. Your second is good. The coach starts calling you his Swiss army knife.';
        },
      },
      {
        label: 'Ask to stay in your best position',
        hint: '+morale · −coach',
        auto: 0.8,
        apply: (s) => {
          fx(s, { coach: -4, morale: 2 });
          return '"Fine. But do not complain if someone else takes the chance." Fair enough.';
        },
      },
      {
        label: 'Ask for video sessions first',
        hint: '+coach, +tactics · −energy',
        auto: 1.2,
        apply: (s) => {
          train(s, 'tactical', 2);
          fx(s, { coach: 5, energy: -6 });
          return 'Three evenings with the analysts and a pile of clips. When you play there, you know every run.';
        },
      },
    ],
  },
  {
    id: 'fan_wedding',
    category: 'social',
    tags: ['fans', 'city'],
    trigger: 'weekly',
    cooldown: 500,
    perSeason: 1,
    condition: (s) => hasClub(s) && s.user.rep.local > 25,
    weight: () => 0.012,
    prepare: (s, rng) => ({ fan: randomName(rng, club(s, s.user.clubId)?.countryKey ?? s.user.nat).first }),
    title: (_s, c) => variant(c, ['A wedding request', 'Your biggest fan is getting married']),
    text: (s, c) =>
      vary(s, c, [
        'A letter arrives at the club: "{fan} has supported {club} since he could walk. He is getting married on Saturday and thinks it is a joke that we invited you. Please prove him wrong." The fiancée has underlined "please" three times.',
        'The groom has your name tattooed on his calf, the cake is in {club} colours and the best man has written to every player in the squad. You are the only one who answered.',
      ]),
    choices: [
      {
        label: 'Turn up in your suit',
        hint: '++local reputation, +followers · −energy',
        auto: 1.4,
        apply: (s, c) => {
          fx(s, { repLocal: 2.5, followers: 0.01, morale: 4, energy: -6 });
          return `You walk in during the speeches. ${c.fan} cries harder than he did at the vows. The video is everywhere by Sunday.`;
        },
      },
      {
        label: 'Record a video message',
        hint: '+local reputation',
        auto: 1.2,
        apply: (s) => {
          fx(s, { repLocal: 1, morale: 1 });
          return 'Thirty seconds, a joke about the groom\'s haircut and a toast. The room erupts.';
        },
      },
      {
        label: 'Send a signed shirt',
        auto: 0.8,
        apply: (s) => {
          fx(s, { repLocal: 0.5 });
          return 'The shirt is framed above the top table.';
        },
      },
    ],
  },
  {
    id: 'old_coach_call',
    category: 'social',
    tags: ['charity', 'career'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && userAge(s) >= 22 && s.life.money > 20000,
    weight: () => 0.012,
    prepare: (s, rng) => {
      const n = randomName(rng, s.user.nat);
      return { name: `${n.first} ${n.last}`, first: n.first };
    },
    title: () => 'Your first coach',
    text: (s, c) => `${c.name}, who coached you at your first club when you were seven, rings out of the blue. The little club in ${hometownName(s)} is about to lose its pitch: the drainage has gone and the council will not pay. "I would not ask if it was not serious."`,
    choices: [
      {
        label: 'Pay for a new pitch',
        hint: '++charity, +morale · a big cheque',
        available: (s) => canAfford(s, cost(s, 40000)),
        auto: 1.4,
        apply: (s, c) => {
          const amount = cost(s, 40000);
          fx(s, { money: -amount, moneyLabel: 'A pitch for your first club', repLocal: 1, morale: 6, family: 3 });
          s.life.charity.donated += amount;
          s.life.charity.points += 6;
          remember(s, 'academyPitch');
          addNotice(s, `The ${s.user.last} Pitch opens in ${hometownName(s)}.`, 'gold');
          return `Six months later you cut the ribbon on the "${s.user.last} Pitch". ${c.first} gives a speech and gets the year you joined wrong.`;
        },
      },
      {
        label: 'Visit and run a session for the kids',
        hint: '+charity, +morale, +family · −energy',
        auto: 1.4,
        apply: (s) => {
          s.life.charity.points += 3;
          fx(s, { morale: 5, energy: -8, family: 3 });
          return 'Wellies, a muddy pitch and forty kids. You have Sunday dinner at your parents\' afterwards.';
        },
      },
      {
        label: 'Share the appeal online',
        hint: '+charity',
        auto: 0.8,
        apply: (s) => {
          s.life.charity.points += 1;
          fx(s, { followers: 0.005 });
          return 'Your post raises half the money in two days. Even fans of your rivals chip in.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ the veteran years
  {
    id: 'young_rival',
    category: 'career',
    tags: ['career', 'teammates'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => veteran(s) && ['regular', 'key', 'star'].includes(s.user.contract.role),
    weight: () => 0.02,
    prepare: (s) => {
      const kids = s.world.npcs.filter((n) => n.clubId === s.user.clubId && n.pos === s.user.pos && npcAge(s, n.born) < 23 && n.ovr > userOvr(s.user) - 14).sort((a, b) => b.peak - a.peak);
      if (!kids.length) return null;
      const n = kids[0];
      return { name: `${n.first} ${n.last}`, first: n.first, age: npcAge(s, n.born) };
    },
    title: () => 'The heir',
    text: (s, c) => `Everyone at ${clubName(s)} is talking about ${c.name}: ${c.age}, quick, fearless — and playing in your position. The papers have already written your football obituary under the headline "${s.user.last.toUpperCase()}'S HEIR".`,
    choices: [
      {
        label: 'Welcome him, show him the ropes',
        hint: '+coach, +teammates · he may take your place sooner',
        auto: (s) => (hasTrait(s.user, 'leader') || hasTrait(s.user, 'humble') ? 2 : 1.2),
        apply: (s, c) => {
          remember(s, 'heir', String(c.name));
          fx(s, { coach: 5, teammates: 3, morale: -1, repLocal: 1 });
          return `Extra finishing after training, dinners at your place, the lecture about sleep. ${c.first} calls you "the professor". You pretend to hate it.`;
        },
      },
      {
        label: 'Make him earn every minute',
        hint: '+form, +professionalism · −energy',
        auto: (s) => (hasTrait(s.user, 'ambitious') ? 2 : 1),
        apply: (s, c) => {
          s.user.effort = clamp(s.user.effort + 0.1, 0, 1);
          fx(s, { prof: 2, energy: -8, form: 4 });
          return `First in, last out. If ${c.first} wants your shirt, he will have to rip it off your back.`;
        },
      },
      {
        label: 'Ask the coach where you stand',
        hint: 'clarity · it can go either way',
        auto: 0.7,
        apply: (s) => {
          if (coachAffinity(s) > 60) {
            fx(s, { coach: 2, morale: 4 });
            return '"You start. He learns from the bench." Clear enough.';
          }
          fx(s, { coach: -4, morale: -4 });
          if (coachAffinity(s) < 45 && (s.user.contract.role === 'star' || s.user.contract.role === 'key')) {
            s.user.contract.role = s.user.contract.role === 'star' ? 'key' : 'regular';
            return 'He is honest: the future is the kid, and you will play less. Your role in the squad has changed.';
          }
          return '"Everybody competes." Not the answer you wanted.';
        },
      },
    ],
  },
  {
    id: 'coaching_offer',
    category: 'career',
    tags: ['education', 'career'],
    trigger: 'weekly',
    cooldown: 600,
    condition: (s) => hasClub(s) && userAge(s) >= 29 && !s.life.education.enrolled && !!nextCoachingCourse(s),
    weight: () => 0.02,
    title: (_s, c) => variant(c, ['The under-16s need a coach', 'Coach on Wednesdays']),
    text: (s) => `The academy director catches you in the canteen at ${clubName(s)}: the under-16 coach has left mid-season. "Two afternoons a week until we find someone. The kids worship you — and you would be surprised how much it teaches you about your own game."`,
    choices: [
      {
        label: 'Yes — and start your badges',
        hint: 'enrol on the next coaching licence · −energy',
        available: (s) => courseAvailable(s, nextCoachingCourse(s)),
        auto: 1.6,
        apply: (s) => {
          const key = nextCoachingCourse(s);
          const err = key ? enrollCourse(s, key) : 'No course open to you';
          remember(s, 'coachedKids');
          train(s, 'tactical', 1.5);
          s.life.charity.points += 1;
          fx(s, { energy: -6, coach: 4, morale: 3 });
          return err ?? `Cones, bibs and twenty teenagers who all want to be you. You are enrolled on the ${courseName(key)}.`;
        },
      },
      {
        label: 'Guest coach once a month',
        hint: '+morale, +local reputation',
        auto: 1.2,
        apply: (s) => {
          fx(s, { morale: 3, repLocal: 1, coach: 2 });
          return 'One session a month, one very excited group of kids and one tired senior pro.';
        },
      },
      {
        label: 'Not while you are still playing',
        hint: '+professionalism',
        auto: 0.6,
        apply: (s) => {
          fx(s, { prof: 1 });
          return '"Playing is a full-time job." The director understands.';
        },
      },
    ],
  },
  {
    id: 'body_maintenance',
    category: 'health',
    tags: ['health'],
    trigger: 'weekly',
    cooldown: 365,
    perSeason: 1,
    condition: (s) => hasClub(s) && userAge(s) >= 29,
    weight: () => 0.025,
    title: (_s, c) => variant(c, ['The body talks back', 'Maintenance', 'Thirty-something']),
    text: (s, c) =>
      vary(s, c, [
        'Getting out of bed takes two attempts now. Your hamstrings creak like an old door and the physio has started calling you "the classic car". Time to invest in the body?',
        'Your recovery numbers are slipping: it takes three days to feel normal after a match, not one. The sports scientist slides a list of options across the desk.',
        'After a game you ice your knees, your ankles and your back — and that is before breakfast. Something has to change if you want more seasons out of this body.',
      ]),
    choices: [
      {
        label: 'Hire a personal physio',
        hint: '+fitness, slower decline · costs money',
        available: (s) => canAfford(s, cost(s, 20000)),
        auto: 1.4,
        apply: (s) => {
          fx(s, { money: -cost(s, 20000), moneyLabel: 'Personal physio', fitness: 6, energy: 6, prof: 1 });
          return 'Daily treatment, a plan for every muscle and someone who tells you off for skipping mobility work.';
        },
      },
      {
        label: 'Yoga and pilates',
        hint: '+fitness, −mental fatigue',
        auto: 1.4,
        apply: (s) => {
          fx(s, { money: -cost(s, 600), moneyLabel: 'Yoga classes', fitness: 3, mental: -6, morale: 1 });
          return 'You were the stiffest person in the class. By week six you can touch your toes. Nearly.';
        },
      },
      {
        label: 'A cryotherapy chamber at home',
        hint: '+fitness, +followers · very expensive',
        available: (s) => canAfford(s, cost(s, 60000)),
        auto: 0.6,
        apply: (s) => {
          fx(s, { money: -cost(s, 60000), moneyLabel: 'Home cryo chamber', fitness: 5, energy: 8, followers: 0.005 });
          return 'Three minutes at minus 110 every morning. Your teammates queue up to try it.';
        },
      },
      {
        label: 'Old school: ice baths and early nights',
        hint: '+professionalism',
        auto: 1,
        apply: (s) => {
          fx(s, { prof: 2, sleep: 1.1, fitness: 1 });
          return 'A wheelie bin full of ice in the garden and lights out by ten. Your neighbours have questions.';
        },
      },
    ],
  },
  {
    id: 'farewell_tour',
    category: 'career',
    tags: ['fans', 'career'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && s.events.flags.retireAtSeasonEnd === s.season && isSeason(s),
    weight: () => 0.15,
    title: () => 'A standing ovation',
    text: () => 'Your last visit to an old rival\'s ground. Fans who booed you for fifteen years stand and applaud as you are substituted. A kid in the front row holds up a sign: "LAST CHANCE — SWAP SHIRTS?"',
    choices: [
      {
        label: 'Give the kid your shirt',
        hint: '+reputation, +followers',
        auto: 2,
        apply: (s) => {
          fx(s, { repNat: 2, repLocal: 1, followers: 0.02, morale: 5 });
          return 'His face is the photo of the weekend. His dad mouths "thank you" across the barrier.';
        },
      },
      {
        label: 'Applaud all four stands',
        hint: '+national reputation, +morale',
        auto: 1.5,
        apply: (s) => {
          fx(s, { repNat: 3, morale: 6 });
          return 'A slow lap of applause. You did not expect to feel this much.';
        },
      },
      {
        label: 'Head down — you hate the fuss',
        hint: '+professionalism',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 2 : 0.5),
        apply: (s) => {
          fx(s, { prof: 1, morale: 2 });
          return 'A quick wave and straight down the tunnel. You allow yourself a smile in the dressing room.';
        },
      },
    ],
  },
  {
    id: 'wonderkid_roommate',
    category: 'national',
    tags: ['national', 'teammates'],
    trigger: 'weekly',
    cooldown: 800,
    condition: (s) => s.user.national === 'senior' && userAge(s) >= 27,
    weight: () => 0.025,
    prepare: (s) => {
      const kids = s.world.npcs.filter((n) => n.nat === s.user.nat && n.clubId >= 0 && npcAge(s, n.born) < 20).sort((a, b) => b.ovr - a.ovr);
      if (!kids.length) return null;
      const n = kids[0];
      return { name: `${n.first} ${n.last}`, first: n.first, club: club(s, n.clubId)?.name ?? 'his club' };
    },
    title: () => 'The wonderkid',
    text: (s, c) => `At the ${nationName(s.user.nat)} camp you are rooming with ${c.name} of ${c.club}: eighteen, already called the best young player in the country, four suitcases, two phones and no idea how a washing machine works.`,
    choices: [
      {
        label: 'Take him under your wing',
        hint: '+national reputation, +morale · −energy',
        auto: 1.6,
        apply: (s, c) => {
          remember(s, 'nationalProtege', String(c.name));
          fx(s, { repNat: 2, morale: 3, energy: -4 });
          return `Late-night talks about pressure, money and calling his mum more. ${c.first} scores on his debut and runs to the bench to point at you.`;
        },
      },
      {
        label: 'Keep to yourself',
        hint: 'rest · −mental fatigue',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 1.8 : 0.6),
        apply: (s) => {
          fx(s, { prof: 1, mental: -3 });
          return 'Headphones on, curtains shut. He learns the washing machine from a video.';
        },
      },
      {
        label: 'Prank him',
        hint: '+squad spirit · he might not see the funny side',
        auto: 0.8,
        apply: (s, _c, rng) => {
          if (rng.chance(0.7)) {
            fx(s, { repNat: 0.5, morale: 4 });
            return 'Clingfilm over the toilet. The whole squad hears the scream. Initiation complete.';
          }
          fx(s, { morale: -1 });
          return 'He sulks for two days and tells a journalist you are "a bit of a dinosaur".';
        },
      },
    ],
  },
  {
    id: 'pundit_trial',
    category: 'media',
    tags: ['media', 'career'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => hasClub(s) && userAge(s) >= 29 && (s.user.followers > 15000 || s.user.rep.national > 35),
    weight: () => 0.015,
    title: () => 'In the studio',
    text: (s) => `A TV channel wants you on its Sunday highlights show as a guest pundit${s.user.injury ? ' while you are injured' : ' on your free weekend'}. Bright lights, a tight suit and a presenter who wants "strong opinions".`,
    choices: [
      {
        label: 'Be honest and sharp',
        hint: '+followers, +reputation · some players will not like it',
        remember: 'punditAudition',
        auto: (s) => (hasTrait(s.user, 'media') ? 2 : 1.2),
        apply: (s) => {
          fx(s, { followers: 0.03, repNat: 2, teammates: -1 });
          return 'You break down a defender\'s mistake so clearly that the clip trends. The channel asks you back.';
        },
      },
      {
        label: 'Sign up for a broadcasting course',
        hint: 'enrol on Media & Communication',
        available: (s) => courseAvailable(s, 'media'),
        auto: 0.8,
        apply: (s) => {
          const err = enrollCourse(s, 'media');
          fx(s, { repNat: 1 });
          return err ?? 'The producer gives you the number of a broadcasting course. You enrol the next morning.';
        },
      },
      {
        label: 'Play it safe',
        auto: 0.8,
        apply: (s) => {
          fx(s, { repNat: 0.3 });
          return '"Credit to both teams." The producer stifles a yawn.';
        },
      },
      {
        label: 'Decline',
        hint: '+professionalism',
        auto: (s) => (hasTrait(s.user, 'introvert') ? 2 : 0.4),
        apply: (s) => {
          fx(s, { prof: 1 });
          return 'Studios can wait. There are still games to win.';
        },
      },
    ],
  },
  {
    id: 'retirement_plans',
    category: 'career',
    tags: ['education', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && userAge(s) >= 32,
    weight: () => 0.04,
    title: () => 'Life after football',
    text: (s) => `Over dinner ${partnerName(s) === 'your partner' ? (relative(s, 'mother')?.first ?? 'your mum') : partnerName(s)} asks the question you have been avoiding: "What will you actually do when you stop playing?" Your agent asked the same thing last week.`,
    choices: [
      {
        label: 'Coaching — start the badges now',
        hint: 'enrol on the next coaching licence',
        available: (s) => courseAvailable(s, nextCoachingCourse(s)),
        auto: 1.5,
        apply: (s) => {
          const key = nextCoachingCourse(s);
          const err = key ? enrollCourse(s, key) : 'No course open to you';
          remember(s, 'afterFootball', 'coaching');
          return err ?? `Tracksuit, clipboard, whistle. You are enrolled on the ${courseName(key)}.`;
        },
      },
      {
        label: 'Business — learn it properly',
        hint: 'enrol on Business Management',
        available: (s) => courseAvailable(s, 'business'),
        auto: 1,
        apply: (s) => {
          const err = enrollCourse(s, 'business');
          remember(s, 'afterFootball', 'business');
          return err ?? 'Spreadsheets, case studies and a lecturer who supports your rivals. You are enrolled.';
        },
      },
      {
        label: 'Media — the studio is calling',
        hint: 'enrol on Media & Communication',
        available: (s) => courseAvailable(s, 'media'),
        auto: (s) => (hasTrait(s.user, 'media') ? 1.6 : 0.6),
        apply: (s) => {
          const err = enrollCourse(s, 'media');
          remember(s, 'afterFootball', 'media');
          return err ?? 'Voice coaching, autocue practice and a lot of mock highlights shows. You are enrolled.';
        },
      },
      {
        label: 'Family first',
        hint: '+family, +romance',
        auto: (s) => (hasTrait(s.user, 'family') ? 2 : 0.8),
        apply: (s) => {
          remember(s, 'afterFootball', 'family');
          fx(s, { family: 8, partner: 6, morale: 3 });
          return '"School runs, holidays in August, every birthday." Saying it out loud feels good.';
        },
      },
    ],
  },
  {
    id: 'veteran_initiation',
    category: 'club',
    tags: ['teammates'],
    trigger: 'evening',
    cooldown: 900,
    condition: (s) => veteran(s) && isSeason(s) && peopleOf(s, 'teammate').length > 0,
    weight: () => 0.003,
    prepare: (s) => {
      const kids = s.world.npcs.filter((n) => n.clubId === s.user.clubId && n.squad === 'first' && npcAge(s, n.born) < 21);
      if (!kids.length) return null;
      const n = kids[0];
      return { kid: n.first };
    },
    title: () => 'The chair in the middle of the room',
    text: (s, c) => {
      const song = recall(s, 'initiationSong');
      const base = `Team hotel, after dinner. ${c.kid}, nineteen and terrified, has been pushed onto the chair in the middle of the room. All eyes turn to you, the senior pro: the tradition is yours to keep or break.`;
      if (song === 'ballad') return `${base} Somebody shouts that nothing will ever top your power ballad. They are right.`;
      if (song === 'rap') return `${base} Somebody starts chanting your old rap about the coach. You still know every word.`;
      if (song === 'late' || recall(s, 'refusedInitiation') !== undefined) return `${base} You once refused to sing on a night like this. You remember how long it took to win the dressing room back.`;
      return base;
    },
    choices: [
      {
        label: 'Make him sing — tradition is tradition',
        hint: '+teammates',
        auto: 1.2,
        apply: (s, c) => {
          fx(s, { teammates: 3, morale: 2 });
          return `${c.kid} murders a boy-band classic. He gets a standing ovation anyway. That is the point.`;
        },
      },
      {
        label: 'Sing with him',
        hint: '++teammates, +morale',
        auto: (s) => (hasTrait(s.user, 'leader') ? 2 : 1.2),
        apply: (s) => {
          fx(s, { teammates: 6, morale: 4, followers: 0.005 });
          return 'A duet nobody asked for and everybody filmed. The kid will remember it for ever.';
        },
      },
      {
        label: 'Scrap the tradition',
        hint: 'the youngsters love you · some senior pros grumble',
        auto: 0.5,
        apply: (s) => {
          fx(s, { teammates: -2, coach: 1, repLocal: 0.5 });
          return '"Not on my watch." The kids exhale. Two senior players mutter about the game going soft.';
        },
      },
    ],
  },
];

/** every story event (career stages and off-pitch life) */
export const STORY_EVENTS: EventDef[] = [...CAREER_STORIES, ...LIFE_STORIES];
