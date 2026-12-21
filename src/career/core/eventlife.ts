// Story events, part three: life off the pitch — family, romance, home, money, the city, friends
// and the odd temptation — with follow-ups that pay off (or punish) a choice months later: the
// fund that vanishes, the tax letter, the borrowed money that comes back, the dog and your boots.

import { NAME_POOLS, randomName } from './data/names';
import { queueEvent, type EventDef } from './events';
import { bump, canAfford, cityName, cost, fx, hasClub, hometownName, month, partnerName, recall, relative, remember, rivalName, variant, vary, wages } from './eventkit';
import { hasTrait, userAge } from './footballer';
import { club } from './index';
import { FOUNDATION_COST, agent, bumpAffinity, donate, enrollCourse, livesIn, partner, peopleOf, startFoundation } from './life';
import { formatMoney } from './messages';
import type { CareerState } from './types';

function kidAge(s: CareerState, since: number): number {
  return (s.day - since) / 365;
}

function goalsSince(s: CareerState, day: number): number {
  return s.reports.filter((r) => r.day >= day && !r.youth && r.user).reduce((a, r) => a + (r.user?.goals ?? 0), 0);
}

function courseOpen(s: CareerState, key: string): true | string {
  if (s.life.education.completed.includes(key)) return 'Already completed';
  if (s.life.education.enrolled) return 'You are already enrolled on a course';
  return true;
}

export const LIFE_STORIES: EventDef[] = [
  // ------------------------------------------------------------ growing up
  {
    id: 'driving_test',
    category: 'life',
    tags: ['city', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && userAge(s) >= 17.2 && userAge(s) < 21 && ['bus', 'bike'].includes(s.life.transport),
    weight: () => 0.03,
    title: () => 'L-plates',
    text: (s) => `Every morning you take two buses to training while the senior players glide past in their cars. ${relative(s, 'father')?.first ?? 'Your dad'} thinks it is time you learned to drive.`,
    choices: [
      {
        label: 'Book an intensive course',
        hint: 'costs money · a good chance to pass',
        available: (s) => canAfford(s, cost(s, 900)),
        auto: 1.5,
        apply: (s, _c, rng) => {
          fx(s, { money: -cost(s, 900), moneyLabel: 'Driving lessons', energy: -6 });
          if (rng.chance(0.65 + s.user.professionalism / 500)) {
            remember(s, 'drivingLicence');
            fx(s, { morale: 5, social: 3 });
            return 'Parallel parking, an emergency stop and an examiner who asks for a selfie afterwards. Passed first time.';
          }
          queueEvent(s, 'driving_retest', rng.int(30, 50));
          fx(s, { morale: -4 });
          return 'You clip the kerb on a roundabout and the examiner\'s pen starts moving. Failed. Again in a month.';
        },
      },
      {
        label: 'Let your dad teach you',
        hint: '+family · cheaper, less likely to pass',
        available: (s) => (relative(s, 'father') ? true : 'Your dad is not around'),
        auto: 1.2,
        apply: (s, _c, rng) => {
          fx(s, { family: 8, money: -cost(s, 200), moneyLabel: 'Driving test' });
          if (rng.chance(0.45)) {
            remember(s, 'drivingLicence');
            fx(s, { morale: 5 });
            return 'Six Sunday mornings in the supermarket car park, your dad gripping the handle above the door. You pass. He takes the credit.';
          }
          queueEvent(s, 'driving_retest', rng.int(30, 50));
          return 'Your dad taught you to brake like he does: late and loudly. The examiner was not a fan. Failed.';
        },
      },
      {
        label: 'Not yet — the bus is fine',
        hint: '+professionalism',
        auto: 0.6,
        apply: (s) => {
          fx(s, { prof: 1 });
          return 'Headphones in, hood up, forty minutes to training. Nobody recognises you on the bus. Yet.';
        },
      },
    ],
  },
  {
    id: 'driving_retest',
    category: 'life',
    tags: ['city'],
    trigger: 'queued',
    title: () => 'The retest',
    text: () => 'Your second driving test is tomorrow morning. Same test centre, same roundabout. Possibly the same examiner.',
    choices: [
      {
        label: 'Go again',
        hint: 'a good chance this time',
        auto: 2,
        apply: (s, _c, rng) => {
          if (rng.chance(0.75)) {
            remember(s, 'drivingLicence');
            fx(s, { morale: 5, social: 2 });
            return 'Mirror, signal, manoeuvre — and a pass certificate. The lads give you a round of applause at training.';
          }
          fx(s, { morale: -3 });
          return 'The roundabout wins again. You buy a bike and decide it is better for your fitness anyway.';
        },
      },
      {
        label: 'Forget it for now',
        auto: 0.5,
        apply: (s) => {
          fx(s, { morale: -1 });
          return 'You cancel the test. The bus timetable becomes your closest companion.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ family
  {
    id: 'sibling_trouble',
    category: 'family',
    tags: ['family', 'money'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => !!relative(s, 'sibling') && userAge(s) >= 18,
    weight: () => 0.012,
    prepare: (s, rng) => {
      const sib = relative(s, 'sibling');
      if (!sib) return null;
      return { name: sib.first, id: sib.id, trouble: rng.pick(['has run up debts on a betting app', 'has dropped out of university without telling anyone', 'was arrested after a fight outside a nightclub', 'has lost their job and cannot pay the rent']) };
    },
    title: (_s, c) => variant(c, ['Trouble at home', `${c.name} needs help`]),
    text: (s, c) => `${relative(s, 'mother')?.first ?? 'Your mum'} calls late at night, trying not to sound worried: ${c.name} ${c.trouble}. "Do not tell your father I told you."`,
    choices: [
      {
        label: 'Pay to sort it out',
        hint: '++family · costs money',
        available: (s) => canAfford(s, cost(s, 6000)),
        auto: 1.4,
        apply: (s, c) => {
          bump(s, c.id, 12);
          fx(s, { money: -cost(s, 6000), moneyLabel: `Helping ${c.name}`, family: 6 });
          return `Money cannot fix everything, but it fixes this. ${c.name} hugs you at the station and promises it will not happen again.`;
        },
      },
      {
        label: 'Tough love: they sort it themselves',
        hint: '−family · they might grow up',
        auto: 0.8,
        apply: (s, c, rng) => {
          bump(s, c.id, -10);
          fx(s, { family: -3 });
          if (rng.chance(0.55)) return `Harsh words on the phone. Three months later ${c.name} has a job and has not asked anyone for a penny. You are still not sure you were right — but it worked.`;
          return `${c.name} stops answering your calls. Your mum says to give it time.`;
        },
      },
      {
        label: 'Let them stay with you for a while',
        hint: '+family, ++sibling · less peace at home',
        auto: 1,
        apply: (s, c) => {
          bump(s, c.id, 16);
          fx(s, { family: 8, home: -6, social: 3 });
          return 'Your spare room fills with clothes, takeaway boxes and late-night gaming. You would not have it any other way. Mostly.';
        },
      },
    ],
  },
  {
    id: 'grandparent_ill',
    category: 'family',
    tags: ['family', 'health'],
    trigger: 'weekly',
    once: true,
    condition: (s) => hasClub(s) && userAge(s) >= 19,
    weight: () => 0.006,
    prepare: (s, rng) => {
      const pool = NAME_POOLS[s.user.nat] ?? NAME_POOLS.ENG;
      const gran = rng.chance(0.55);
      return { who: gran ? 'grandmother' : 'grandfather', name: rng.pick(gran ? pool.female : pool.first), short: gran ? 'Gran' : 'Grandad' };
    },
    title: (_s, c) => String(c.short),
    text: (s, c) => `Your ${c.who} ${c.name} — who came to every one of your junior games with a flask of tea — is in hospital in ${hometownName(s)}. The doctors say there is not much time. ${relative(s, 'mother')?.first ?? 'Your mum'} asks if you can come home.`,
    choices: [
      {
        label: 'Go home straight away',
        hint: '++family · miss training',
        auto: 2,
        apply: (s, c, rng) => {
          s.events.flags.skipTrainingDay = s.day;
          fx(s, { family: 12, coach: -1, energy: -8, money: -cost(s, 200), moneyLabel: 'Travel home' });
          queueEvent(s, 'grandparent_goodbye', rng.int(20, 70), { name: String(c.name), short: String(c.short) });
          return `You sit with ${c.name} for two days, holding a hand that used to clap at every one of your goals.`;
        },
      },
      {
        label: 'Promise to score for them on Saturday',
        hint: '+morale, +family',
        auto: 1,
        apply: (s, c, rng) => {
          remember(s, 'promiseGran', s.day);
          fx(s, { family: 5, morale: 4 });
          queueEvent(s, 'grandparent_goodbye', rng.int(20, 70), { name: String(c.name), short: String(c.short) });
          return `${c.name} squeezes the phone with both hands. "Make it a good one."`;
        },
      },
      {
        label: 'Video call every evening',
        hint: '+family',
        auto: 0.8,
        apply: (s, c, rng) => {
          fx(s, { family: 4 });
          queueEvent(s, 'grandparent_goodbye', rng.int(20, 70), { name: String(c.name), short: String(c.short) });
          return 'Every evening at seven, a slightly blurry screen and the same question: "Are you eating properly?"';
        },
      },
    ],
  },
  {
    id: 'grandparent_goodbye',
    category: 'family',
    tags: ['family'],
    trigger: 'queued',
    once: true,
    title: () => 'Goodbye',
    text: (s, c) => {
      const promised = recall(s, 'promiseGran');
      const kept = promised !== undefined && goalsSince(s, Number(promised)) > 0;
      const line = promised === undefined ? 'The nurses say the radio was always tuned to your games.' : kept ? 'You kept your promise: the nurses played the radio commentary of your goal at the bedside.' : 'You never got that goal. The nurses say it did not matter — they listened to every minute.';
      return `${c.name} passed away peacefully this morning. ${line} The funeral is on the morning of your next match.`;
    },
    choices: [
      {
        label: 'Ask for compassionate leave',
        hint: '++family · −sharpness',
        auto: 1.5,
        apply: (s) => {
          s.events.flags.skipTrainingDay = s.day;
          fx(s, { family: 10, sharpness: -6, coach: 1, morale: -6 });
          return 'The club tells you to take all the time you need. The whole family is together for the first time in years.';
        },
      },
      {
        label: 'Play — for them',
        hint: '+form, the fans applaud · −family',
        auto: 1,
        apply: (s) => {
          fx(s, { morale: -2, form: 4, repLocal: 2, family: -2 });
          return 'Black armband, a minute\'s applause and your mum in the stand. You play like a man possessed.';
        },
      },
      {
        label: 'Pay for a memorial bench in their favourite park',
        hint: '+family',
        auto: 0.8,
        apply: (s, c) => {
          fx(s, { money: -cost(s, 2500), moneyLabel: 'Memorial bench', family: 6, morale: -3 });
          return `A bench facing the pitches where ${c.name} watched you play. The plaque says: "Best seat in the house".`;
        },
      },
    ],
  },
  {
    id: 'kids_school',
    category: 'family',
    tags: ['family', 'education'],
    trigger: 'weekly',
    condition: (s) => peopleOf(s, 'child').some((k) => kidAge(s, k.since) >= 4 && kidAge(s, k.since) < 5.5 && !s.events.flags[`school-${k.id}`]),
    weight: () => 0.25,
    cooldown: 60,
    prepare: (s) => {
      const k = peopleOf(s, 'child').find((x) => kidAge(s, x.since) >= 4 && kidAge(s, x.since) < 5.5 && !s.events.flags[`school-${x.id}`]);
      return k ? { name: k.first, id: k.id } : null;
    },
    title: (_s, c) => `${c.name} starts school`,
    text: (s, c) => `${c.name} starts school in September and ${partner(s) ? partnerName(s) + ' has' : 'you have'} toured three: the primary round the corner, a private school with a swimming pool and a waiting list, and the international school across ${cityName(s)}.`,
    choices: [
      {
        label: 'The local primary',
        hint: '+family, +home',
        auto: 1.5,
        apply: (s, c) => {
          s.events.flags[`school-${c.id}`] = s.day;
          bump(s, c.id, 5);
          fx(s, { family: 6, home: 4 });
          return `${c.name} walks in holding your hand and walks out holding a new best friend's. Two minutes from your front door.`;
        },
      },
      {
        label: 'The private school',
        hint: 'the best facilities · costs money',
        available: (s) => canAfford(s, cost(s, 25000)),
        auto: 1,
        apply: (s, c) => {
          s.events.flags[`school-${c.id}`] = s.day;
          bump(s, c.id, 3);
          fx(s, { money: -cost(s, 25000), moneyLabel: 'School fees', family: 3, partner: 4 });
          return `Blazers, a school crest and fees that make your agent wince. ${c.name} loves the swimming pool.`;
        },
      },
      {
        label: 'The international school',
        hint: 'languages · costs money, a longer school run',
        available: (s) => canAfford(s, cost(s, 15000)),
        auto: 0.8,
        apply: (s, c) => {
          s.events.flags[`school-${c.id}`] = s.day;
          bump(s, c.id, 4);
          fx(s, { money: -cost(s, 15000), moneyLabel: 'School fees', family: 4, energy: -3 });
          return `${c.name} comes home on the first day counting to ten in three languages.`;
        },
      },
    ],
  },
  {
    id: 'best_man',
    category: 'social',
    tags: ['friends'],
    trigger: 'weekly',
    cooldown: 900,
    condition: (s) => userAge(s) >= 22 && peopleOf(s, 'friend').some((p) => p.affinity > 60),
    weight: () => 0.01,
    prepare: (s) => {
      const f = peopleOf(s, 'friend').filter((p) => p.affinity > 60).sort((a, b) => b.affinity - a.affinity)[0];
      return f ? { name: f.first, id: f.id } : null;
    },
    title: () => 'Best man',
    text: (_s, c) => `${c.name}, one of your oldest friends, is getting married and wants you as best man. The stag weekend is abroad, the wedding is in the middle of the season, and his mum has already told the whole town.`,
    choices: [
      {
        label: 'Yes — and pay for the stag weekend',
        hint: '++friendship · money, energy',
        available: (s) => canAfford(s, cost(s, 4000)),
        auto: 1.2,
        apply: (s, c) => {
          bump(s, c.id, 18);
          fx(s, { money: -cost(s, 4000), moneyLabel: 'Stag weekend', social: 10, energy: -10, sleep: 0.8, prof: -1 });
          return `A weekend you are contractually obliged never to discuss. Your speech makes ${c.name}'s nan cry with laughter.`;
        },
      },
      {
        label: 'Yes, but skip the stag weekend',
        hint: '+friendship',
        auto: 1.4,
        apply: (s, c) => {
          bump(s, c.id, 8);
          fx(s, { social: 4 });
          return `You miss the stag, but nail the speech. ${c.name} forgives you somewhere between the jokes and the toast.`;
        },
      },
      {
        label: 'You cannot — not in the season',
        hint: '−−friendship',
        auto: 0.3,
        apply: (s, c) => {
          bump(s, c.id, -14);
          fx(s, { prof: 1 });
          return `${c.name} says he understands. He asks his cousin instead.`;
        },
      },
    ],
  },

  // ------------------------------------------------------------ romance
  {
    id: 'meet_the_parents',
    category: 'romance',
    tags: ['romance', 'family'],
    trigger: 'weekly',
    condition: (s) => {
      const p = partner(s);
      return !!p && ['dating', 'partner'].includes(p.stage ?? '') && !s.events.flags[`metParents-${p.id}`];
    },
    weight: () => 0.06,
    cooldown: 60,
    prepare: (s, rng) => ({ dad: randomName(rng, s.user.nat).first }),
    title: () => 'Meet the parents',
    text: (s, c) => `Sunday lunch with ${partnerName(s)}'s parents. Their dad, ${c.dad}, answers the door in a ${rivalName(s)} shirt — a season-ticket holder for thirty years — and does not smile.`,
    choices: [
      {
        label: 'Talk football all afternoon',
        hint: 'risky · it could break the ice',
        auto: 1,
        apply: (s, c, rng) => {
          const p = partner(s);
          if (p) s.events.flags[`metParents-${p.id}`] = s.day;
          if (rng.chance(0.6)) {
            fx(s, { partner: 8, romance: 4 });
            return `By dessert ${c.dad} is showing you his programme collection. You have been invited back for the derby.`;
          }
          fx(s, { partner: -4 });
          return 'A heated debate about a penalty from twenty years ago ends in a long silence over the gravy.';
        },
      },
      {
        label: 'Bring flowers and charm their mum',
        hint: '+romance',
        auto: 1.4,
        apply: (s) => {
          const p = partner(s);
          if (p) s.events.flags[`metParents-${p.id}`] = s.day;
          fx(s, { partner: 6, romance: 3 });
          return 'Their mum loves you. Their dad tolerates you. That counts as a win.';
        },
      },
      {
        label: 'Give him signed tickets — for the away end',
        hint: '+romance, a laugh',
        auto: 1,
        apply: (s, c) => {
          const p = partner(s);
          if (p) s.events.flags[`metParents-${p.id}`] = s.day;
          fx(s, { partner: 7, repLocal: 0.3 });
          return `${c.dad} tries very hard not to laugh. He fails.`;
        },
      },
    ],
  },
  {
    id: 'anniversary',
    category: 'romance',
    tags: ['romance'],
    trigger: 'weekly',
    cooldown: 330,
    perSeason: 1,
    condition: (s) => {
      const p = partner(s);
      return !!p && p.stage !== 'dating' && s.day - p.since >= 300;
    },
    weight: () => 0.04,
    title: (_s, c) => variant(c, ['Anniversary', 'Another year together', 'The date on the calendar']),
    text: (s, c) =>
      vary(s, c, [
        'It is your anniversary with {partner} on Saturday — the same day as an away match. You have known for months. You remembered this morning.',
        '{partner} has circled a date on the kitchen calendar with three hearts. Your anniversary. You have exactly two days and no plan.',
        'Another year with {partner}. At breakfast your teammates swap anniversary disaster stories; you would rather not add one of your own.',
      ]),
    choices: [
      {
        label: 'A surprise weekend away',
        hint: '++romance · money, energy',
        available: (s) => canAfford(s, cost(s, 1500)),
        auto: 1.4,
        apply: (s) => {
          fx(s, { partner: 14, romance: 8, money: -cost(s, 1500), moneyLabel: 'Anniversary weekend', energy: -5 });
          return 'A cottage by the sea, phones in a drawer, long walks. You both come back lighter.';
        },
      },
      {
        label: 'Cook dinner at home',
        hint: '+romance',
        auto: 1.4,
        apply: (s) => {
          fx(s, { partner: 8, romance: 4, money: -cost(s, 60), moneyLabel: 'Anniversary dinner' });
          return 'The risotto is a little crunchy. Nobody cares.';
        },
      },
      {
        label: 'Flowers and a card — you are busy',
        hint: 'a little +romance',
        auto: 0.6,
        apply: (s) => {
          fx(s, { partner: 2 });
          return '"Lovely." The tone suggests otherwise.';
        },
      },
    ],
  },
  {
    id: 'partner_job_offer',
    category: 'romance',
    tags: ['romance', 'career'],
    trigger: 'weekly',
    cooldown: 900,
    condition: (s) => {
      const p = partner(s);
      return !!p && ['partner', 'living', 'engaged', 'married'].includes(p.stage ?? '') && p.affinity > 45 && hasClub(s);
    },
    weight: () => 0.008,
    prepare: (s, rng) => {
      const others = s.world.cities.filter((c) => c.id !== s.life.cityId);
      return others.length ? { where: rng.pick(others).name } : null;
    },
    title: (_s, c) => variant(c, ['A dream job', 'Their big chance']),
    text: (s, c) => `${partnerName(s)} has been offered a dream job in ${c.where}: more money, a bigger role, the career they have worked towards for years. "I would not even consider it if it was not perfect. But it is perfect."`,
    choices: [
      {
        label: '"Take it — we will make it work."',
        hint: '++romance · long distance for now',
        auto: 1.4,
        apply: (s, c) => {
          remember(s, 'partnerAway', String(c.where));
          fx(s, { partner: 12, romance: -4, home: -6, social: -2 });
          return 'Weekends on trains and late-night video calls. It is hard. You are proud of them anyway.';
        },
      },
      {
        label: 'Ask your agent about clubs near there',
        hint: '+romance · transfer interest',
        available: (s) => (agent(s) ? true : 'You have no agent'),
        auto: 1,
        apply: (s, c) => {
          s.events.flags.agentPush = s.day;
          fx(s, { partner: 10 });
          return `Your agent starts calling clubs within reach of ${c.where}. ${partnerName(s)} cannot stop smiling.`;
        },
      },
      {
        label: '"Please stay."',
        hint: '−−romance',
        auto: 0.4,
        apply: (s) => {
          fx(s, { partner: -15, romance: -6 });
          return 'They stay. They never say it, but they will always wonder.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ home
  {
    id: 'house_renovation',
    category: 'life',
    tags: ['housing', 'money'],
    trigger: 'weekly',
    cooldown: 900,
    condition: (s) => s.life.housing.owned && ['apartment', 'house', 'villa'].includes(s.life.housing.kind),
    weight: () => 0.015,
    prepare: (s) => {
      const home = s.life.properties.find((p) => livesIn(s, p));
      return { budget: Math.round(Math.max(cost(s, 15000), (home?.value ?? 300000) * 0.06) / 500) * 500 };
    },
    title: (_s, c) => variant(c, ['Builders', 'The renovation']),
    text: (s, c) => `The kitchen extension was supposed to take six weeks. It is week eleven, the builders have found "a structural issue", the budget has doubled to ${formatMoney(s, Number(c.budget))} and there is a portable toilet on your drive.`,
    choices: [
      {
        label: 'Pay to finish it properly',
        hint: '+home, the house is worth more · costs money',
        available: (s, c) => canAfford(s, Number(c.budget)),
        auto: 1.5,
        apply: (s, c) => {
          const budget = Number(c.budget);
          fx(s, { money: -budget, moneyLabel: 'Renovation', home: 10 });
          const home = s.life.properties.find((p) => livesIn(s, p));
          if (home) home.value = Math.round(home.value + budget * 1.3);
          return 'Three weeks later it is finished, and it is beautiful. The estate agent says it has added a fortune to the value.';
        },
      },
      {
        label: 'Finish it in stages',
        hint: 'cheaper · months of dust',
        auto: 1,
        apply: (s, c) => {
          fx(s, { money: -Math.round(Number(c.budget) * 0.5), moneyLabel: 'Renovation', home: -6, mental: 4 });
          return 'Half a kitchen, a microwave on the stairs and dust in places you did not know you had.';
        },
      },
      {
        label: 'Fire the builders and sue',
        hint: 'a gamble',
        auto: 0.5,
        apply: (s, c, rng) => {
          fx(s, { money: -cost(s, 4000), moneyLabel: 'Legal fees' });
          if (rng.chance(0.5)) {
            fx(s, { money: Math.round(Number(c.budget) * 0.4), moneyLabel: 'Builder compensation', home: -3 });
            return 'The builders settle out of court. A new firm finishes the job in a month.';
          }
          fx(s, { home: -8 });
          return 'The builders vanish, the case drags on, and the portable toilet stays.';
        },
      },
    ],
  },
  {
    id: 'neighbour_dispute',
    category: 'life',
    tags: ['housing', 'city'],
    trigger: 'evening',
    cooldown: 700,
    perSeason: 1,
    condition: (s) => ['apartment', 'house', 'villa'].includes(s.life.housing.kind),
    weight: () => 0.002,
    title: (_s, c) => variant(c, ['The neighbours', 'A knock at the door', 'A strongly worded letter']),
    text: (s, c) =>
      vary(s, c, [
        'Your neighbour knocks at 11pm in a dressing gown: your car alarm has gone off three nights running and he has a newborn baby. He also supports {rival}.',
        'The teenager next door practises the drums every evening from nine until midnight. You have a match tomorrow. It is a very enthusiastic drum solo.',
        'A polite but firm letter from the neighbours: your hedge, your security lights and "the constant photographers" are making their lives a misery.',
      ]),
    choices: [
      {
        label: 'Apologise with a signed shirt',
        hint: '+home, +local reputation',
        auto: 1.5,
        apply: (s) => {
          fx(s, { home: 4, repLocal: 0.5, money: -cost(s, 80), moneyLabel: 'Peace offering' });
          return 'A signed shirt and a bottle of something nice. Peace in the street.';
        },
      },
      {
        label: 'Stand your ground',
        hint: '−home',
        auto: 0.5,
        apply: (s) => {
          fx(s, { home: -4, morale: -1 });
          return 'Frosty nods over the fence from now on.';
        },
      },
      {
        label: 'Invite them round for a barbecue',
        hint: '+home, +social · −energy',
        auto: 1.2,
        apply: (s) => {
          fx(s, { home: 6, social: 4, energy: -4 });
          return 'By the end of the evening they are showing you baby photos and wearing your shirt. Rivalries have limits.';
        },
      },
    ],
  },
  {
    id: 'fans_at_gate',
    category: 'social',
    tags: ['fans', 'housing'],
    trigger: 'evening',
    cooldown: 600,
    condition: (s) => s.user.followers > 60000 && ['house', 'villa'].includes(s.life.housing.kind),
    weight: () => 0.002,
    title: () => 'Visitors',
    text: () => 'A group of fans has found your address online. There are fifteen of them at your gate with shirts, phones and a banner, singing your name at a volume your neighbours will remember.',
    choices: [
      {
        label: 'Go out and sign everything',
        hint: '+local reputation, +followers · −home',
        auto: 1.5,
        apply: (s) => {
          fx(s, { repLocal: 2, followers: 0.01, home: -4, energy: -3 });
          return 'Forty minutes of selfies at the gate. They leave happy — and so, eventually, do your neighbours.';
        },
      },
      {
        label: 'Call club security',
        hint: '+home · −local reputation',
        auto: 0.8,
        apply: (s) => {
          fx(s, { home: 2, repLocal: -1 });
          return 'A polite word and they move on. One posts that you "have changed".';
        },
      },
      {
        label: 'Wave from the window and close the curtains',
        auto: 1,
        apply: (s) => {
          fx(s, { home: -1 });
          return 'A wave, a cheer, the curtains. They sing for another ten minutes and go home.';
        },
      },
    ],
  },
  {
    id: 'pet_dog',
    category: 'life',
    tags: ['housing', 'family'],
    trigger: 'weekly',
    once: true,
    condition: (s) => userAge(s) >= 21 && ['apartment', 'house', 'villa'].includes(s.life.housing.kind),
    weight: () => 0.008,
    prepare: (s, rng) => ({ dog: rng.pick(['Biscuit', 'Pepper', 'Ziggy', 'Nala', 'Boots', 'Olive', 'Captain', 'Mango']), who: partner(s) ? partnerName(s) : relative(s, 'sibling')?.first ?? relative(s, 'mother')?.first ?? 'Your mum' }),
    title: () => 'Puppy eyes',
    text: (_s, c) => `${c.who} has been sending you photos from the rescue centre all week: a scruffy little dog called ${c.dog} who, according to the volunteers, "only needs a garden and someone patient".`,
    choices: [
      {
        label: 'Adopt the dog',
        hint: '+home, +morale · a new responsibility',
        auto: 1.5,
        apply: (s, c, rng) => {
          remember(s, 'dog', String(c.dog));
          fx(s, { home: 10, morale: 4, partner: 4, money: -cost(s, 600), moneyLabel: 'Rescue dog' });
          queueEvent(s, 'dog_mischief', rng.int(30, 120), { dog: String(c.dog) });
          return `${c.dog} explores every room, chooses your side of the bed and falls asleep. Home feels different.`;
        },
      },
      {
        label: 'Not now — you travel too much',
        hint: 'a little −morale',
        auto: 0.8,
        apply: (s) => {
          fx(s, { partner: -2, morale: -1 });
          return 'You say no. The photos keep coming for another week.';
        },
      },
    ],
  },
  {
    id: 'dog_mischief',
    category: 'life',
    tags: ['housing'],
    trigger: 'queued',
    once: true,
    title: (_s, c) => `${c.dog}!`,
    text: (_s, c) => `You come home from training to find ${c.dog} asleep in a nest made of your match boots — or what is left of them. Kick-off is tomorrow.`,
    choices: [
      {
        label: 'Laugh and post the photo',
        hint: '+followers, +morale',
        auto: 1.6,
        apply: (s, c) => {
          fx(s, { followers: 0.02, morale: 4, money: -cost(s, 200), moneyLabel: 'New boots' });
          return `"${c.dog} has better taste in boots than the kit man." The post gets more likes than your last goal.`;
        },
      },
      {
        label: 'Book a dog trainer',
        hint: '+home · costs money',
        auto: 1,
        apply: (s) => {
          fx(s, { money: -cost(s, 500), moneyLabel: 'Dog trainer', home: 3 });
          return 'Six sessions later the dog sits, stays and ignores your boots. Mostly.';
        },
      },
      {
        label: 'Wear your spare pair and hope',
        hint: '−form',
        auto: 0.6,
        apply: (s) => {
          fx(s, { form: -2, morale: 1 });
          return 'The spare pair pinches. You blame the dog for every misplaced pass.';
        },
      },
    ],
  },

  // ------------------------------------------------------------ the city and the public eye
  {
    id: 'city_festival',
    category: 'life',
    tags: ['city', 'fans'],
    trigger: 'weekly',
    cooldown: 330,
    perSeason: 1,
    condition: (s) => hasClub(s),
    weight: () => 0.02,
    title: (s, c) => variant(c, [`${cityName(s)} festival`, 'Carnival time', 'Lights in the old town']),
    text: (s, c) =>
      vary(s, c, [
        '{city} is celebrating its summer festival: street food, live music and a parade through the old town. The club has a float and wants players on it.',
        'It is carnival week in {city}. The whole city is in fancy dress, and the organisers want you to crown the carnival king and queen on Saturday afternoon.',
        'The Christmas lights are going on in {city} tonight and the mayor wants a footballer to flick the switch. The last one was booed; he played for {rival}.',
      ]),
    choices: [
      {
        label: 'Join in',
        hint: '+local reputation, +followers · −energy',
        auto: 1.4,
        apply: (s) => {
          fx(s, { repLocal: 2, followers: 0.005, energy: -6, morale: 3 });
          return 'Waving, dancing badly and posing for photos with half the city. They will talk about it for weeks.';
        },
      },
      {
        label: 'Take your family',
        hint: '+family, +home',
        auto: 1.2,
        apply: (s) => {
          fx(s, { family: 5, home: 4, partner: 3, morale: 2 });
          return 'Candyfloss, fairground rides and a hat you will never wear again. A perfect day.';
        },
      },
      {
        label: 'Stay at home',
        hint: '+energy',
        auto: 0.6,
        apply: (s) => {
          fx(s, { energy: 6 });
          return 'You hear the music from your sofa.';
        },
      },
    ],
  },
  {
    id: 'social_media_storm',
    category: 'media',
    tags: ['media', 'integrity'],
    trigger: 'weekly',
    once: true,
    condition: (s) => s.user.followers > 15000 && userAge(s) >= 19,
    weight: () => 0.008,
    title: () => 'Your old posts',
    text: () => 'Someone has dug up posts you wrote at fifteen: daft jokes, worse spelling and one comment about a rival player that has aged very badly. It is the top story on every football site.',
    choices: [
      {
        label: 'Apologise sincerely',
        hint: '−a little reputation · it blows over',
        auto: 2,
        apply: (s) => {
          fx(s, { repNat: -1, followers: -0.01, prof: 1 });
          return 'A short, honest video. Most people remember being fifteen. The story is gone in two days.';
        },
      },
      {
        label: 'Delete everything and say nothing',
        hint: 'a gamble',
        auto: 0.8,
        apply: (s, _c, rng) => {
          if (rng.chance(0.5)) return 'Nobody notices the deleted posts. The internet moves on.';
          fx(s, { repNat: -4, repLocal: -2 });
          return 'Deleting looks like guilt. The screenshots are already everywhere.';
        },
      },
      {
        label: '"It was a joke. Get over it."',
        hint: '+followers · −reputation, sponsors wobble',
        auto: (s) => (hasTrait(s.user, 'hothead') ? 1 : 0.2),
        apply: (s) => {
          fx(s, { followers: 0.03, repNat: -5 });
          for (const d of s.life.sponsors) d.monthly = Math.round(d.monthly * 0.9);
          return 'Your fans love the defiance. Your sponsors\' lawyers do not.';
        },
      },
    ],
  },
  {
    id: 'book_deal',
    category: 'media',
    tags: ['media', 'money'],
    trigger: 'weekly',
    once: true,
    condition: (s) => userAge(s) >= 27 && s.user.rep.national >= 40,
    weight: () => 0.01,
    prepare: (s) => ({ advance: Math.round(Math.max(30000, Math.min(1_500_000, s.user.followers * 0.3)) / 1000) * 1000 }),
    title: () => 'Your life story',
    text: (s, c) => `A publisher offers ${formatMoney(s, Number(c.advance))} for your autobiography, ghost-written by a well-known sports journalist. "Readers want the truth: the fallings-out, the coaches you could not stand, the nights out."`,
    choices: [
      {
        label: 'Tell it all',
        hint: '++money, ++followers · old teammates and coaches will be furious',
        auto: (s) => (hasTrait(s.user, 'media') ? 1.2 : 0.5),
        apply: (s, c) => {
          fx(s, { money: Math.round(Number(c.advance) * 1.5), moneyLabel: 'Book advance', followers: 0.08, teammates: -5, coach: -6, repNat: 1 });
          return 'A bestseller, three furious phone calls from former coaches and one lawyer\'s letter. Worth it?';
        },
      },
      {
        label: 'An honest but kind story',
        hint: '+money, +reputation',
        auto: 1.5,
        apply: (s, c) => {
          fx(s, { money: Number(c.advance), moneyLabel: 'Book advance', repNat: 2, followers: 0.03 });
          return 'Your mum reads it twice and cries both times. The reviews call it "refreshingly decent".';
        },
      },
      {
        label: 'Wait until you retire',
        hint: 'maybe later',
        remember: 'bookLater',
        auto: 0.8,
        apply: (s) => {
          fx(s, { prof: 1 });
          return 'The best chapters have not happened yet.';
        },
      },
    ],
  },
  {
    id: 'charity_foundation_offer',
    category: 'social',
    tags: ['charity'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => !s.life.charity.foundation && s.life.money > FOUNDATION_COST * 1.4 && userAge(s) >= 23,
    weight: () => 0.015,
    title: () => 'Your own foundation',
    text: (s) => `The director of a children's charity you have supported asks for a meeting. "You could do so much more with your own foundation: your name, your causes, your city." Setting it up would take ${formatMoney(s, FOUNDATION_COST)}.`,
    choices: [
      {
        label: 'Start the foundation',
        hint: '++charity, ++reputation · a big donation',
        available: (s) => canAfford(s, FOUNDATION_COST),
        auto: 1.2,
        apply: (s) => (startFoundation(s) ? 'Lawyers, trustees and a launch night in a school gym. Your foundation is live.' : 'The paperwork stalls. Maybe another time.'),
      },
      {
        label: 'Become their ambassador',
        hint: '+charity, +local reputation · −energy',
        auto: 1.4,
        apply: (s) => {
          s.life.charity.points += 4;
          fx(s, { repLocal: 2, energy: -4 });
          return 'Hospital visits, a fundraising run and your face on their posters.';
        },
      },
      {
        label: 'A one-off donation',
        hint: '+charity · costs money',
        auto: 1,
        apply: (s) => {
          const amount = wages(s, 2, 5000);
          return donate(s, amount) ? `${formatMoney(s, amount)} goes straight to the children's ward.` : 'The transfer bounces. Awkward.';
        },
      },
      {
        label: 'Not now',
        auto: 0.4,
        apply: () => 'You promise to think about it.',
      },
    ],
  },

  // ------------------------------------------------------------ money and temptation
  {
    id: 'investment_scam',
    category: 'money',
    tags: ['money', 'integrity'],
    trigger: 'weekly',
    cooldown: 900,
    condition: (s) => s.life.money > 80000 && userAge(s) >= 20,
    weight: () => 0.012,
    prepare: (s, rng) => ({ firm: rng.pick(['Meridian Wealth Partners', 'Blackwater Ridge Capital', 'Goldcrest Forestry Bonds', 'Apex Digital Yield']), amount: Math.round(Math.min(s.life.money * 0.25, 400000) / 1000) * 1000 }),
    title: () => 'Guaranteed returns',
    text: (s, c) => `A smooth adviser from ${c.firm} has a client list full of famous names — "I cannot say who, obviously". He promises 30% a year, guaranteed, if you put in ${formatMoney(s, Number(c.amount))}. "Half your dressing room is already in. Do not miss the boat."`,
    choices: [
      {
        label: 'Invest',
        hint: '30% a year — guaranteed?',
        auto: 0.2,
        apply: (s, c, rng) => {
          fx(s, { money: -Number(c.amount), moneyLabel: `Investment: ${c.firm}` });
          remember(s, 'scamFirm', String(c.firm));
          queueEvent(s, 'scam_collapse', rng.int(60, 160), { firm: String(c.firm), amount: Number(c.amount) });
          return 'The first statement shows a healthy profit. Easiest money you have ever made.';
        },
      },
      {
        label: 'Ask an independent adviser first',
        hint: 'a small fee · probably wise',
        remember: 'dodgedScam',
        auto: 2,
        apply: (s, c) => {
          fx(s, { money: -cost(s, 1000), moneyLabel: 'Financial adviser', morale: 2 });
          const a = agent(s);
          if (a) bumpAffinity(a, 3);
          return `Two phone calls is all it takes: ${c.firm} is not registered anywhere and its office is a postbox. You dodge a bullet.`;
        },
      },
      {
        label: 'Report him to the regulator',
        hint: '+reputation if he is a crook',
        auto: 1,
        apply: (s) => {
          fx(s, { prof: 1, repLocal: 1 });
          return 'Six months later the papers report the arrest of a man who conned footballers out of millions. An investigator thanks you for the tip.';
        },
      },
    ],
  },
  {
    id: 'scam_collapse',
    category: 'money',
    tags: ['money', 'integrity'],
    trigger: 'queued',
    once: true,
    title: () => 'Gone',
    text: (s, c) => `${c.firm}'s website has vanished, the phone line is dead and the adviser's office is an empty room. Your ${formatMoney(s, Number(c.amount))} — and the savings of a dozen other players — is gone.`,
    choices: [
      {
        label: 'Hire lawyers and chase it',
        hint: 'costs money · might recover some',
        auto: 1.2,
        apply: (s, c, rng) => {
          fx(s, { money: -cost(s, 8000), moneyLabel: 'Lawyers' });
          if (rng.chance(0.35)) {
            fx(s, { money: Math.round(Number(c.amount) * 0.5), moneyLabel: 'Recovered funds' });
            return 'Two years of letters and court dates, and half of it comes back.';
          }
          fx(s, { morale: -4 });
          return 'The lawyers send big invoices and bad news: the money is offshore, for good.';
        },
      },
      {
        label: 'Go public to warn others',
        hint: '+reputation · the embarrassment stings',
        auto: 1,
        apply: (s) => {
          fx(s, { repLocal: 2, repNat: 1, morale: -4, followers: 0.02 });
          return 'Your interview stops three younger players from falling for the same man.';
        },
      },
      {
        label: 'Write it off quietly',
        hint: '−morale',
        auto: 0.6,
        apply: (s) => {
          fx(s, { morale: -8, mental: 6 });
          return 'You tell nobody. You think about it every time you check your bank balance.';
        },
      },
    ],
  },
  {
    id: 'tax_scheme',
    category: 'money',
    tags: ['money', 'integrity'],
    trigger: 'weekly',
    cooldown: 1200,
    condition: (s) => s.life.money > 250000 && userAge(s) >= 22,
    weight: () => 0.008,
    prepare: (s) => ({ saving: Math.round((s.life.money * 0.04) / 1000) * 1000 }),
    title: () => 'A clever structure',
    text: (s, c) => `An accountant recommended by a teammate explains an "image-rights structure" run through a company abroad. "Completely legal. Well — legal-ish. Everybody does it. It would save you about ${formatMoney(s, Number(c.saving))} this year."`,
    choices: [
      {
        label: 'Sign up',
        hint: '+money now · if the tax office looks closely…',
        auto: 0.3,
        apply: (s, c, rng) => {
          fx(s, { money: Number(c.saving), moneyLabel: 'Tax saved', prof: -2 });
          remember(s, 'taxScheme');
          if (rng.chance(0.5)) queueEvent(s, 'tax_investigation', rng.int(240, 600), { saving: Number(c.saving) });
          return 'Some forms, a signature and a company you will never visit. Your accountant is very pleased with himself.';
        },
      },
      {
        label: 'Pay your taxes like everyone else',
        hint: '+professionalism',
        auto: 2,
        apply: (s) => {
          fx(s, { prof: 1, morale: 1 });
          return 'Boring, honest and nothing to worry about at three in the morning.';
        },
      },
      {
        label: 'Get a second opinion',
        hint: 'costs a fee',
        auto: 1,
        apply: (s) => {
          fx(s, { money: -cost(s, 1500), moneyLabel: 'Second opinion' });
          return 'The second accountant reads the paperwork and calls it "a court case with a bow on top". You shred it.';
        },
      },
    ],
  },
  {
    id: 'tax_investigation',
    category: 'money',
    tags: ['money', 'integrity', 'media'],
    trigger: 'queued',
    once: true,
    title: () => 'A letter from the tax office',
    text: (s, c) => `Your image-rights company is under investigation. The tax authority wants ${formatMoney(s, Number(c.saving) * 3)} in unpaid tax and penalties — and the papers have the story.`,
    choices: [
      {
        label: 'Pay up and apologise',
        hint: 'costs money · −reputation',
        auto: 1.5,
        apply: (s, c) => {
          fx(s, { money: -Number(c.saving) * 3, moneyLabel: 'Tax and penalties', repNat: -2, repLocal: -2, morale: -4 });
          return 'An expensive lesson and an uncomfortable week of headlines. Then the news moves on.';
        },
      },
      {
        label: 'Fight it in court',
        hint: 'a gamble · lawyers are expensive',
        auto: 0.8,
        apply: (s, c, rng) => {
          fx(s, { money: -cost(s, 20000), moneyLabel: 'Tax lawyers' });
          if (rng.chance(0.4)) {
            fx(s, { repNat: -1 });
            return 'The judge rules the structure was, technically, legal. Technically.';
          }
          fx(s, { money: -Number(c.saving) * 4, moneyLabel: 'Tax and penalties', repNat: -5, repLocal: -4, morale: -8 });
          return 'You lose on every count, in public, with the cameras outside.';
        },
      },
    ],
  },
  {
    id: 'teammate_gambling',
    category: 'club',
    tags: ['teammates', 'money', 'integrity'],
    trigger: 'weekly',
    cooldown: 800,
    condition: (s) => hasClub(s) && userAge(s) >= 19 && peopleOf(s, 'teammate').length > 0,
    weight: () => 0.006,
    prepare: (s, rng) => {
      const list = peopleOf(s, 'teammate');
      if (!list.length) return null;
      const m = rng.pick(list);
      return { mate: m.first, mateId: m.id, debt: Math.round(Math.max(cost(s, 3000), s.user.contract.wage * 2) / 100) * 100 };
    },
    title: () => 'Just till payday',
    text: (s, c) => `${c.mate} corners you in the car park, eyes red. After months of betting on his phone he owes ${formatMoney(s, Number(c.debt))} to people who do not send polite reminders. "Just till payday, I swear."`,
    choices: [
      {
        label: 'Lend him the money',
        hint: '+friendship · will you see it again?',
        available: (s, c) => canAfford(s, Number(c.debt)),
        auto: 1,
        apply: (s, c, rng) => {
          bump(s, c.mateId, 12);
          fx(s, { money: -Number(c.debt), moneyLabel: `Loan to ${c.mate}` });
          if (rng.chance(0.55)) queueEvent(s, 'loan_repaid', rng.int(60, 200), { mate: String(c.mate), mateId: Number(c.mateId), debt: Number(c.debt) });
          return 'He hugs you so hard your ribs hurt. "You will get every penny back."';
        },
      },
      {
        label: 'Get him help from the players\' union',
        hint: '+friendship, +professionalism · no money',
        auto: 1.5,
        apply: (s, c) => {
          bump(s, c.mateId, 6);
          fx(s, { prof: 1 });
          return 'The union\'s counsellor sees him that week. It is the start of a long road — but it is a start.';
        },
      },
      {
        label: 'Tell the club',
        hint: '+coach · he will feel betrayed',
        auto: 0.4,
        apply: (s, c) => {
          bump(s, c.mateId, -14);
          fx(s, { coach: 3, prof: 1 });
          return 'The club gets him into a programme. He knows who told them.';
        },
      },
    ],
  },
  {
    id: 'loan_repaid',
    category: 'club',
    tags: ['teammates', 'money'],
    trigger: 'queued',
    title: () => 'Paid back',
    text: (s, c) => `${c.mate} hands you an envelope after training: every penny of the ${formatMoney(s, Number(c.debt))}, and a note. "Six months clean. Thanks for not giving up on me."`,
    choices: [
      {
        label: 'Tell him to put it towards his family',
        hint: '++friendship, +morale',
        auto: 1,
        apply: (s, c) => {
          bump(s, c.mateId, 10);
          fx(s, { morale: 4 });
          return 'He tries to argue. You win. His kids get new bikes.';
        },
      },
      {
        label: 'Take it — and buy him dinner',
        hint: '+money, +friendship',
        auto: 1.4,
        apply: (s, c) => {
          bump(s, c.mateId, 6);
          fx(s, { money: Number(c.debt) - cost(s, 150), moneyLabel: 'Loan repaid', morale: 3 });
          return 'Steak, sparkling water and a long chat about everything except betting.';
        },
      },
    ],
  },
  {
    id: 'university_course',
    category: 'life',
    tags: ['education'],
    trigger: 'weekly',
    cooldown: 700,
    condition: (s) => hasClub(s) && userAge(s) >= 19 && userAge(s) < 32 && !s.life.education.enrolled,
    weight: () => 0.012,
    title: (_s, c) => variant(c, ['Back to school?', 'A degree on the side']),
    text: () => 'The players\' union is offering part-time degree places for professional footballers: lectures online, exams in the summer. "Football lasts fifteen years if you are lucky. A degree lasts for ever."',
    choices: [
      {
        label: 'Sports science',
        hint: 'enrol · better training once completed',
        available: (s) => courseOpen(s, 'sports_science'),
        auto: 1.2,
        apply: (s) => enrollCourse(s, 'sports_science') ?? 'You are enrolled on the Sports Science diploma. The first lecture is on sleep. You take notes.',
      },
      {
        label: 'Business management',
        hint: 'enrol · better investments once completed',
        available: (s) => courseOpen(s, 'business'),
        auto: 1,
        apply: (s) => enrollCourse(s, 'business') ?? 'You are enrolled on Business Management. Your agent is suddenly very interested in your homework.',
      },
      {
        label: 'Not now',
        auto: 1,
        apply: () => 'Maybe next year. There is always next year.',
      },
    ],
  },
  {
    id: 'former_teammate_struggles',
    category: 'social',
    tags: ['friends', 'money'],
    trigger: 'weekly',
    cooldown: 1000,
    condition: (s) => userAge(s) >= 27 && s.user.history.some((h) => h.clubId !== s.user.clubId && h.squad === 'first'),
    weight: () => 0.008,
    prepare: (s, rng) => {
      const past = s.user.history.filter((h) => h.clubId !== s.user.clubId && h.squad === 'first');
      if (!past.length) return null;
      const h = rng.pick(past);
      const n = randomName(rng, club(s, h.clubId)?.countryKey ?? s.user.nat);
      return { name: `${n.first} ${n.last}`, first: n.first, oldClub: h.clubName };
    },
    title: () => 'An old teammate',
    text: (_s, c) => `You hear that ${c.name}, your teammate at ${c.oldClub}, is in a bad way: injuries ended his career early, the money has gone and he is sleeping on a friend's sofa.`,
    choices: [
      {
        label: 'Help him with money',
        hint: '+morale · costs money',
        available: (s) => canAfford(s, cost(s, 10000)),
        auto: 1,
        apply: (s, c) => {
          fx(s, { money: -cost(s, 10000), moneyLabel: `Helping ${c.first}`, morale: 3 });
          s.life.charity.points += 1;
          return `A deposit on a flat and a few months' breathing room. ${c.first} sends a voice note you will keep for ever.`;
        },
      },
      {
        label: 'Get him a job at your club\'s academy',
        hint: '+morale · use your influence',
        available: (s) => (hasClub(s) ? true : 'You have no club'),
        auto: 1.4,
        apply: (s, c) => {
          fx(s, { coach: -1, morale: 5, repLocal: 1 });
          return `${c.first} starts as a kit assistant at the academy. Within a year the kids call him "Coach".`;
        },
      },
      {
        label: 'Put him in touch with the players\' union',
        hint: 'a little +morale',
        auto: 1,
        apply: (s) => {
          fx(s, { morale: 1 });
          s.life.charity.points += 1;
          return 'The union has a programme for exactly this. He is on it by Friday.';
        },
      },
    ],
  },
];

