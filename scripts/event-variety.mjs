// Event variety report: plays several whole careers headlessly (different seeds, positions and
// personalities) and prints how varied the narrative events were — how many fired, how many
// distinct ones, repeats within a season and a career, text variety of recurring events, and how
// the events spread over the life stages and the on/off-pitch themes.
//
//   node scripts/event-variety.mjs            all six careers
//   node scripts/event-variety.mjs 2          the first two
//   node scripts/event-variety.mjs 6 --json   machine-readable totals
//
// Uses Vite's module runner to load the TypeScript simulation (tests/eventvariety.ts).

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const count = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 6);
const asJson = process.argv.includes('--json');

const { module: V } = await runnerImport(join(root, 'tests', 'eventvariety.ts'), { root, logLevel: 'error' });
const db = JSON.parse(readFileSync(join(root, 'public', 'data', 'databases', 'default', 'database.json'), 'utf-8'));

const base = {
  first: 'Alex', last: 'Morgan', nat: 'ENG', age: 15, birthMonth: 3, birthDay: 12, pos: 'CF', foot: 'R', height: 1.8, weight: 74,
  skin: 1, hair: 'short01', hairColor: 'black', traits: ['professional'], talent: 'promising', clubId: 20, romance: true, difficulty: 'normal', shirt: 9,
};

const all = [];
for (const c of V.VARIETY_CAREERS.slice(0, count)) {
  const t0 = Date.now();
  const run = V.playCareer(c.label, { ...base, ...c.input }, c.seed, db);
  const st = V.varietyStats(run);
  all.push({ st, run });
  if (!asJson) {
    const top = Object.entries(st.counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => `${id}×${n}`).join(', ');
    console.log(`\n== ${c.label} (seed ${c.seed}) — ${st.seasons} seasons, retired ${run.retiredAge ?? '-'} [${((Date.now() - t0) / 1000).toFixed(1)}s]`);
    console.log(`events ${st.events} (${st.perSeason.toFixed(1)}/season), distinct ${st.distinct}, chained ${st.chained}`);
    console.log(`max repeat ${st.maxRepeat.id}×${st.maxRepeat.n}; same-season repeats ${st.seasonRepeats} (worst ${st.maxSeasonRepeat.id}×${st.maxSeasonRepeat.n} in ${st.maxSeasonRepeat.season}); within 60 days ${st.closeRepeats}`);
    console.log(`text variety of recurring events ${(st.textVariety * 100).toFixed(0)}%`);
    console.log(`stages ${V.STAGES.map((s) => `${s} ${st.stages[s].events}/${st.stages[s].distinct}`).join(' · ')}`);
    console.log(`areas ${Object.entries(st.areas).map(([a, n]) => `${a} ${n}`).join(' · ')}`);
    console.log(`top ${top}`);
  }
}

const n = all.length;
const mean = (f) => all.reduce((a, x) => a + f(x.st), 0) / n;
const ids = new Set(all.flatMap((x) => Object.keys(x.st.counts)));
const totals = {
  careers: n,
  seasons: mean((s) => s.seasons),
  events: mean((s) => s.events),
  perSeason: mean((s) => s.perSeason),
  distinct: mean((s) => s.distinct),
  distinctAcrossCareers: ids.size,
  maxRepeat: Math.max(...all.map((x) => x.st.maxRepeat.n)),
  seasonRepeats: mean((s) => s.seasonRepeats),
  seasonRepeatShare: mean((s) => s.seasonRepeats / Math.max(1, s.events)),
  maxSeasonRepeat: Math.max(...all.map((x) => x.st.maxSeasonRepeat.n)),
  closeRepeats: mean((s) => s.closeRepeats),
  textVariety: mean((s) => s.textVariety),
  chained: mean((s) => s.chained),
  stages: Object.fromEntries(V.STAGES.map((st) => [st, { events: mean((s) => s.stages[st].events), distinct: mean((s) => s.stages[st].distinct) }])),
  areas: Object.fromEntries(V.AREAS.map((a) => [a, mean((s) => s.areas[a] ?? 0)])),
};
if (asJson) console.log(JSON.stringify(totals, null, 2));
else {
  const r = (v) => (Math.round(v * 10) / 10).toString();
  console.log(`\n== mean over ${n} careers`);
  console.log(`seasons ${r(totals.seasons)}, events ${r(totals.events)} (${r(totals.perSeason)}/season), distinct per career ${r(totals.distinct)}, distinct across careers ${totals.distinctAcrossCareers}`);
  console.log(`worst career repeat ${totals.maxRepeat}; same-season repeats ${r(totals.seasonRepeats)} (${r(totals.seasonRepeatShare * 100)}% of events), worst in a season ${totals.maxSeasonRepeat}; within 60 days ${r(totals.closeRepeats)}`);
  console.log(`text variety of recurring events ${r(totals.textVariety * 100)}%; chained follow-ups ${r(totals.chained)}`);
  console.log(`stages (events/distinct) ${V.STAGES.map((s) => `${s} ${r(totals.stages[s].events)}/${r(totals.stages[s].distinct)}`).join(' · ')}`);
  console.log(`areas ${Object.entries(totals.areas).map(([a, v]) => `${a} ${r(v)}`).join(' · ')}`);
}
process.exit(0);
