// The commentary line bank (commentator.ts picks and fills them). Templates:
//   {p}  the main player (surname)          {o}   the other player (keeper, assist, offender)
//   {t}  the team of the moment             {opp} the other team
//   {home} {away}  team names               {score} home-away ("2-1")
//   {tscore}  the score from {t}'s side     {min}  ordinal minute ("23rd")
//   {lead} the team ahead  {trail} the team behind  {n} a number (shots, goals)
// Lines avoid pronouns for players (no he/she): the name, the position or the team instead.
// No real players, clubs, competitions or brands.

export const LINES: Record<string, readonly string[]> = {
  // ----- kick-offs
  'kickoff.start': [
    "And we're under way! {home} against {away}.",
    'The referee blows, and {home} versus {away} is up and running.',
    "We're off! A big crowd in tonight for {home} and {away}.",
    'Kick-off! {home} host {away}, and the fans are in fine voice.',
    "Here we go! {home} and {away} get us started.",
    'The ball is rolling. Ninety minutes to settle this one.',
  ],
  'kickoff.second': [
    "The second half is under way. It's {score}.",
    "We're back! Forty-five minutes to go, {home} {score} {away}.",
    'The teams are out again and the second half begins.',
    "Second half, here we go. Plenty still to play for at {score}.",
  ],
  'kickoff.scenario': [
    "We join the action in the {min} minute, {home} {score} {away}. Can it be turned around?",
    "It's the {min} minute and the score is {home} {score} {away}. Time is short!",
    "Here we are in the {min} minute: {home} {score} {away}. Over to you.",
  ],
  'kickoff.restart': ['{t} get us going again.', 'Play restarts, {t} to kick off.', 'And {t} restart.'],

  // ----- build-up
  attack: [
    '{t} on the attack, {p} driving forward.',
    '{p} carries it into the final third.',
    '{t} pushing forward now.',
    'Promising from {t}, {p} with options ahead.',
    '{p} looking for a way through.',
    '{t} probing around the edge of the area.',
    'Good build-up play from {t}.',
    '{p} picks a pass in the final third...',
  ],
  'attack.counter': [
    '{t} break at pace!',
    "It's a counter-attack! {p} leads the charge.",
    'Quick transition from {t}, they could be in here!',
    '{t} on the break, numbers forward!',
    'Swift counter from {t}, {p} racing away.',
  ],
  boxentry: [
    '{p} into the box!',
    '{p} is in the area...',
    'Danger here, {p} in the penalty area!',
    '{t} in behind, {p} in the box!',
    '{p} gets into the box, can a shot be found?',
    'Into the area goes {p}...',
  ],

  // ----- shots
  shot: ['{p} shoots!', '{p} lets fly!', 'A shot from {p}!', '{p} goes for goal!', '{p} pulls the trigger!', '{p} tries a shot...'],
  'shot.long': [
    '{p} tries from distance!',
    '{p} has a go from long range!',
    'Speculative from {p}, from way out!',
    '{p} lets rip from {n} metres!',
    'A long-range effort from {p}!',
  ],
  'shot.header': ['{p} rises to head it!', 'A header from {p}!', '{p} gets a head on it!', 'Up goes {p}!'],

  // ----- saves, blocks
  'save.catch': [
    'Comfortable for {o}, who gathers it.',
    'Straight at {o}. Easy catch.',
    '{o} claims it safely.',
    'Good hands from {o}.',
    '{o} holds on to it.',
  ],
  'save.parry': ['Saved by {o}!', '{o} pushes it away!', 'Parried by {o}!', '{o} gets down to keep it out!', 'Good save from {o}!'],
  'save.big': [
    'What a save from {o}!',
    'Incredible stop by {o}!',
    '{o} denies {p} brilliantly!',
    'Stunning reflexes from {o}!',
    'How has {o} kept that out?!',
    '{o} with a world-class save!',
    'Superb from {o}, that looked a certain goal!',
  ],
  block: ['Blocked!', 'Charged down by {o}!', '{o} throws a body in the way!', 'Great block from {o}!', 'It hits {o} and is cleared.'],

  // ----- misses
  'nearmiss.wide': [
    'Just wide!',
    'Inches wide of the post!',
    'Oh, so close! Past the post!',
    'Agonisingly wide from {p}!',
    'That was heading in... just wide!',
    '{p} so nearly found the corner!',
    'Whistles past the post!',
  ],
  'nearmiss.over': [
    'Just over the bar!',
    'Skims the top of the crossbar!',
    'Over, but only just!',
    '{p} so nearly picked out the top corner!',
    'Grazes the bar on its way over!',
  ],
  'nearmiss.big': [
    'What a chance! {p} should have scored!',
    'How did that not go in?!',
    'A golden opportunity, and {p} misses by a whisker!',
    'The crowd had their arms in the air! So close from {p}!',
  ],
  'miss.wide': ['Wide.', '{p} drags it wide.', 'Off target from {p}.', "That's wide of the mark.", 'Not the best effort from {p}.', 'Pulled wide.'],
  'miss.over': ['Over the bar.', '{p} blazes it over.', 'High and wide.', 'Into the stands it goes.', "That's sailed over.", 'Lifted over the bar.'],
  'miss.big': [
    'A huge chance missed by {p}!',
    '{p} has to score there!',
    "Oh, {p}! That's a sitter missed!",
    "{p} won't want to see that again.",
    "Unbelievable! How has {p} missed?",
  ],
  'miss.long': ['Ambitious, but well off target.', '{p} tried the spectacular. Not this time.', 'From distance, and well over.'],

  // ----- woodwork
  'woodwork.post': [
    'Off the post!',
    'It hits the post!',
    '{p} rattles the post!',
    'The post comes to the rescue!',
    'Denied by the woodwork!',
    'Clang! Off the upright!',
  ],
  'woodwork.bar': ['Off the crossbar!', '{p} smashes the bar!', 'It cannons back off the bar!', 'The crossbar is still shaking!', 'Denied by the crossbar!'],

  // ----- goals: the exclamation
  'goal.generic': [
    'GOAL! {p} scores!',
    "GOAL! It's {p}!",
    'GOAL! {p} finds the net!',
    'GOAL! {p} puts it away!',
    'GOAL! A cool finish from {p}!',
    'GOAL! {p} makes no mistake!',
    'GOAL! {p} slots it home!',
    'GOAL! {p} buries it!',
  ],
  'goal.longrange': [
    'GOAL! What a strike from {p}!',
    'GOAL! {p} from distance! Sensational!',
    'GOAL! An absolute screamer from {p}!',
    'GOAL! {p} unleashes a thunderbolt!',
    'GOAL! From {n} metres! {p}, take a bow!',
  ],
  'goal.header': ['GOAL! {p} heads it in!', 'GOAL! A towering header from {p}!', 'GOAL! {p} nods it home!', 'GOAL! Bullet header from {p}!'],
  'goal.penalty': ['GOAL! {p} converts the penalty!', 'GOAL! {p} sends the keeper the wrong way!', 'GOAL! No mistake from the spot by {p}!', 'GOAL! {p} tucks the penalty away!'],
  'goal.freekick': ['GOAL! From the free kick! {p}!', 'GOAL! {p} punishes the foul!', 'GOAL! A set-piece goal, {p} gets it!'],
  'goal.corner': ['GOAL! From the corner! {p}!', 'GOAL! {p} gets on the end of the corner!', 'GOAL! The corner is converted by {p}!'],
  'goal.woodwork': ['GOAL! In off the post! {p}!', 'GOAL! Off the woodwork and in! {p}!'],
  'goal.hattrick': [
    "HAT-TRICK! {p} has three!",
    'GOAL! And that is a hat-trick for {p}!',
    "GOAL! {p} completes the hat-trick! What a performance!",
  ],
  'goal.many': ['GOAL! {p} again! That is {n} today!', "GOAL! {p} can't stop scoring! That's {n}!"],
  owngoal: [
    'OWN GOAL! {p} turns it into the net!',
    'Oh no! An own goal by {p}!',
    'OWN GOAL! A nightmare for {p}!',
    "OWN GOAL! {p} can't believe it!",
    'Disaster for {opp}! {p} diverts it into the net!',
  ],

  // ----- goals: the context line a moment later
  'goal.ctx.opener': ['The deadlock is broken! {t} lead {tscore}.', '{t} draw first blood! {tscore}.', 'First goal of the game to {t}.', 'And {t} are in front!'],
  'goal.ctx.equaliser': ["{t} are level! It's {score}.", 'All square! {score}.', 'Game on! {t} draw level.', "It's {score}, and we have a contest again!"],
  'goal.ctx.goahead': ['{t} lead {tscore}!', '{t} edge in front, {tscore}.', '{t} take the lead!', 'And now {t} are ahead!'],
  'goal.ctx.extend': ['{t} extend the lead, {tscore}.', "{t} are cruising now, it's {tscore}.", "That should settle the nerves for {t}. {tscore}.", 'Another one for {t}. {tscore}.'],
  'goal.ctx.consolation': ['{t} pull one back. {tscore}.', 'A lifeline for {t}! {tscore}.', 'Is there a twist to come? {t} make it {tscore}.', "Too little, too late? It's {score}."],
  'goal.ctx.latewinner': [
    'Surely that is the winner, in the {min} minute!',
    'Late drama! {t} lead in the {min} minute!',
    'The {min} minute, and {t} could have won it!',
    'Scenes! A late, late goal for {t}!',
  ],
  'goal.ctx.lateequaliser': [
    'A late equaliser! {t} rescue a point... or more?',
    "In the {min} minute! {t} won't be beaten!",
    'Never give up! {t} level it at the death!',
  ],
  'goal.ctx.comeback': [
    'What a comeback from {t}!',
    '{t} have turned this game on its head!',
    'From behind to {tscore}! What a fightback from {t}!',
    'The comeback is on! {t} have done it!',
  ],
  'goal.ctx.brace': ["That's {p}'s second of the game.", '{p} has two now!', 'A brace for {p}.'],
  'goal.ctx.assist': ['Lovely ball from {o} to set it up.', 'And what a pass from {o} for that one.', 'Great work from {o} in the build-up.'],
  'goal.ctx.hero': ['What a moment for {p}!', '{p} is making a name here!', 'Remember the name: {p}!', '{p} delivers when it matters!'],
  'owngoal.ctx': ["It goes down as an own goal. It's {score}.", "Cruel luck. {t} won't mind. {tscore}.", "{t} gratefully accept the gift. {tscore}."],

  // ----- fouls, cards, decisions
  foul: [
    'Foul by {p}.',
    '{p} brings down the attacker. Free kick.',
    'The referee blows for a foul by {p}.',
    'Free kick to {t}.',
    '{p} is late with the challenge.',
    'A clumsy challenge from {p}.',
  ],
  'foul.dangerous': [
    'Free kick to {t}, and that is in a dangerous position.',
    'A foul by {p}, and {t} have a free kick within range!',
    "Free kick to {t}. That's shooting distance.",
    '{p} gives away a free kick on the edge of the area!',
  ],
  advantage: ['The referee plays advantage.', 'Advantage played. Play on!', "Good refereeing, play's allowed to continue."],
  yellow: [
    'Yellow card for {p}.',
    '{p} goes into the book.',
    "The referee shows {p} a yellow card.",
    '{p} is booked.',
    "That's a caution for {p}.",
    'A yellow for {p}, no complaints.',
  ],
  secondyellow: [
    "Second yellow! {p} is off!",
    "That's a second booking for {p}, and it's a red!",
    '{p} has to go! Two yellows means red.',
    '{t} are down to ten! A second yellow for {p}!',
  ],
  red: ['RED CARD! {p} is sent off!', 'Straight red for {p}!', "{p} sees red! {t} are down to ten!", "Off goes {p}! That's a red card!"],
  penalty: [
    'PENALTY to {t}!',
    "The referee points to the spot! Penalty to {t}!",
    "It's a penalty! {p} brings down the attacker!",
    'Penalty! A huge chance for {t}!',
  ],
  corner: ['Corner to {t}.', '{t} win a corner.', "It's a corner for {t}.", 'Behind for a corner. {t} to take it.', '{t} have a corner here.'],
  offside: [
    'Offside. The flag is up against {p}.',
    '{p} strays offside.',
    "The assistant's flag goes up. Offside.",
    '{p} was too early. Offside.',
    'Offside against {t}.',
  ],

  // ----- tackles
  tackle: ['Strong challenge from {p}.', '{p} wins it back.', 'Good tackle by {p}.', '{p} nicks the ball away from {o}.', 'Well timed from {p}.'],
  'tackle.sliding': ['A superb sliding tackle from {p}!', '{p} slides in and wins it cleanly!', 'Great recovery tackle from {p}!', '{p} goes to ground and gets the ball!'],

  // ----- half time, full time
  'halftime.lead': [
    'Half time. {lead} lead {score}.',
    "The referee blows for half time, and it's {home} {score} {away}.",
    'Half time here: {lead} in front, {score}.',
    "That's the break. {lead} will be the happier side at {score}.",
  ],
  'halftime.draw': ["Half time, and it's level at {score}.", 'All square at the break, {score}.', 'Half time. Nothing between the sides, {score}.'],
  'halftime.goalless': ["Half time, and it's goalless.", '0-0 at the break. Still everything to play for.', 'No goals in the first half. {home} 0-0 {away}.'],
  'fulltime.win': [
    'Full time! {lead} win {score}.',
    "It's all over! {home} {score} {away}.",
    'The final whistle goes. {lead} take the points, {score}.',
    "That's it! {lead} win it {score}.",
  ],
  'fulltime.bigwin': ['Full time, and a dominant display from {lead}! {score}.', "It's over! A statement win for {lead}, {score}.", 'Full time. {lead} were in a different class today, {score}.'],
  'fulltime.narrow': ['Full time! {lead} hang on to win {score}!', "The whistle goes! {lead} edge it {score}.", "It's all over, and {lead} squeeze through, {score}."],
  'fulltime.comeback': ['Full time! What a comeback from {lead}! {score}.', "It's over! {lead} came from behind to win {score}!"],
  'fulltime.draw': ["Full time. It finishes {score}, honours even.", "That's the final whistle, {home} {score} {away}. A point apiece.", 'All over, and it ends level, {score}.'],
  'fulltime.goalless': ['Full time, and it finishes goalless.', "It's all over. 0-0, a stalemate.", 'The final whistle. No goals today.'],

  // ----- calm spells, time checks
  calm: [
    'The fans are in good voice here.',
    'Patient stuff in midfield.',
    'A lull in proceedings, the ball being moved around.',
    'The supporters are making themselves heard.',
    'Both sides catching their breath.',
    '{t} keeping the ball, waiting for an opening.',
    'A bit of a chess match at the moment.',
    'Plenty of possession for {t}, not much penetration.',
  ],
  'timecheck.80': ['Ten minutes left to play.', "We're into the last ten minutes. {home} {score} {away}.", 'Ten to go, and it is {score}.'],
  'timecheck.85': ['Five minutes left on the clock.', 'Five minutes to go! {score}.', 'Into the final five minutes.'],
  'timecheck.89': ['We are into the last minute!', 'One minute left of normal time.', 'The clock is ticking down.'],
  'timecheck.stoppage': ['We are into stoppage time.', 'Added time now. Last chance!', 'Stoppage time, and the tension is unbearable.'],
};

/** "23rd", "1st", "11th" */
export function Ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** team name as a commentator says it: "1. FC Silberbach" -> "Silberbach", "Villaserena CF" -> "Villaserena" */
export function SpokenTeamName(name: string): string {
  const words = name.trim().split(/\s+/);
  const abbreviation = (w: string) => /^\d+\.?$/.test(w) || (/^[A-Z]{1,4}\.?$/.test(w) && w.length <= 4);
  while (words.length > 1 && abbreviation(words[0])) words.shift();
  while (words.length > 1 && abbreviation(words[words.length - 1])) words.pop();
  return words.join(' ') || name;
}
