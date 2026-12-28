/* Vault — Learn content, prompts, destinations. Plain data. */
(function (global) {
  'use strict';

  const DESTINATIONS = [
    'Charity: Red Cross',
    'Charity: local food bank',
    'My accountability partner',
    'Friends pool',
    'Anti-charity (a cause I dislike)'
  ];

  const PROMPTS = [
    'What is the smallest bet you would be embarrassed to lose?',
    'Which goal have you been "about to start" for more than a week?',
    'What is the smallest version of your goal you could still do on a bad day?',
    'What got in the way last time, and is it in the way today?',
    'Name a deadline that is honest, not optimistic.',
    'What proof would convince a skeptical friend you actually did it?',
    'What would you bet on if nobody could see the result?',
    'Which habit pays off in a month, not tonight?',
    'When is your willpower lowest today? Set the deadline before that.',
    'What would make tomorrow\'s version of this 1.5× harder, and could you do it?'
  ];

  const LEARN = [
    {
      id: 'how',
      title: 'How Vault works',
      body: [
        '1. Place a bet. Pick a goal, put some credits on it, and set a deadline you actually believe.',
        '2. Prove it before the deadline. Your credits come straight back to your wallet.',
        '3. Miss it and the credits are locked in your Vault. Not gone. Locked.',
        '4. Earn them back. You get three chances to complete a harder version of the goal. Pull it off and the credits are yours again.',
        '5. If you still have credits locked after 30 days, they go to the destination you picked when you placed the bet: a charity, a friend, a pool. Never to the app.'
      ]
    },
    {
      id: 'harder',
      title: 'What counts as "harder"',
      body: [
        'The app checks this for you so you can\'t sneak in an easy one. A redemption challenge has to beat the original bet on at least one of these:',
        'More: at least 1.5× the amount. If the original was a yes/no goal, doing it twice counts.',
        'Faster: half the time window or less.',
        'Stricter: a higher proof level than the original.',
        'Finish all of it and every credit unlocks with no chance used. Finish part of it and you unlock that share, and one chance is used.'
      ]
    },
    {
      id: 'proof',
      title: 'Proof levels',
      body: [
        'Bigger stakes need stronger proof. The level you pick sets the maximum you can bet.',
        'Honor (up to 10 credits). You tick a box saying you did it. For small, everyday goals.',
        'Live photo (up to 50 credits). When you tap Prove it, the app reveals a random challenge for your kind of habit, like "outside: 10 jumping jacks" or "finger on line 4 of the page". You get 2 minutes to take the photo inside the app. No camera-roll uploads, and the challenge and time are stamped on the shot, so an old or staged photo won\'t match.',
        'Partner (up to 200 credits). A person you name sees your proof and approves or rejects it. Coming in Phase 1.',
        'Integration (up to 1000 credits). The proof comes automatically from another app, like a run from Strava or a screen-time report. Coming in Phase 1.',
        'AI will only ever flag obvious mismatches. A human always makes the final call.'
      ]
    },
    {
      id: 'grace',
      title: 'Grace tokens',
      body: [
        'Win three bets in a row and you earn a grace token. You can hold up to three.',
        'Spend one to push a live bet\'s deadline back 24 hours. Each bet can only be extended once.'
      ]
    },
    {
      id: 'promise',
      title: 'The promise',
      body: [
        'Vault never keeps your money. Most apps like this profit when you fail, which gives them a reason to judge you harshly. Vault earns from a subscription and a visible fee, so the app only wins when you do.',
        'Right now everything is play credits stored in your browser. Real money comes later, as an opt-in, after a lawyer has looked at it.'
      ]
    }
  ];

  // Bet templates: prefill the form so placing a bet takes under 30 seconds.
  const TEMPLATES = [
    { label: 'Wake up', title: 'Up and outside by 7am', measure: { kind: 'binary' }, stake: 10, proofTier: 1, deadline: '24h' },
    { label: 'Study', title: 'Study 30 minutes', measure: { kind: 'duration', amount: 30, unit: 'minutes' }, stake: 10, proofTier: 1, deadline: 'tonight' },
    { label: 'Run', title: 'Run 3 km', measure: { kind: 'quantity', amount: 3, unit: 'km' }, stake: 15, proofTier: 1, deadline: '24h' },
    { label: 'Gym', title: 'Go to the gym', measure: { kind: 'binary' }, stake: 15, proofTier: 1, deadline: '24h' },
    { label: 'Read', title: 'Read 20 pages', measure: { kind: 'quantity', amount: 20, unit: 'pages' }, stake: 10, proofTier: 1, deadline: 'tonight' },
    { label: 'Write', title: 'Write 300 words', measure: { kind: 'quantity', amount: 300, unit: 'words' }, stake: 10, proofTier: 1, deadline: 'tonight' },
    { label: 'Sleep', title: 'In bed by 11pm', measure: { kind: 'binary' }, stake: 5, proofTier: 1, deadline: 'tonight' },
    { label: 'Screen time', title: 'No phone after 10pm', measure: { kind: 'binary' }, stake: 5, proofTier: 1, deadline: 'tonight' },
    { label: 'Chores', title: 'Clean my room', measure: { kind: 'binary' }, stake: 5, proofTier: 1, deadline: '24h' }
  ];

  // Live challenges: a random action the photo must show, revealed only when you go to prove it.
  // Rules for writing one: it shows evidence of the habit itself plus something random ({n} or {dir}); it works with ONE
  // phone and one free hand (the camera can't photograph itself, so phone-only numbers get written on paper); and it never asks for a home
  // front, a body, a face, other people, or private text.
  // Catalog habits name their category (see H below). Anything typed is matched on its words, first match wins.
  const CHALLENGE_CATEGORIES = [
    { id: 'honor', label: 'Honor system', match: /^no (?!phone|screens?\b|social|scroll)|\b(quit|without|caffeine-free|alcohol-free|sober|skip (one|a) meal|fast day|fasting)\b/i, items: [
      'Write "I kept it today" and today\'s date on paper, and hold up {n} fingers beside it',
      'Write what you did instead today on paper, with your hand pointing {dir} at it',
      'Write the hardest moment you got through today on paper (keep it short), {n} fingers beside it'
    ] },
    { id: 'dock', label: 'Phone away', match: /\b(no phone|no screens?|screens? off|phone charges|phone-free|offline)\b/i, items: [
      'The spot where this phone stays now, with {n} fingers in the shot. Then leave it there',
      'The charger or shelf this phone is about to go on, with your hand pointing {dir}',
      'What you\'re doing instead of your phone (book, bed, notebook), with {n} fingers beside it'
    ] },
    { id: 'screentime', label: 'Screen time', match: /\b(screen ?time|social media|social apps?|instagram|tiktok|youtube|scroll\w*|doomscroll\w*|grayscale)\b/i, items: [
      'Check Screen Time in Settings, write today\'s total on paper, and hold up {n} fingers beside it',
      'Write your most used app today and its minutes on paper, with your hand pointing {dir} at it',
      'Write today\'s screen time and the time right now on your hand or paper, {n} fingers in the shot'
    ] },
    { id: 'makebed', label: 'Making the bed', match: /\bmake (my|the) bed\b/i, items: [
      'Your made bed with {n} fingers in the shot',
      'Your made bed, with your hand pointing {dir} from the pillow end',
      'One hand flat on the made bed, {n} fingers spread'
    ] },
    { id: 'clean', label: 'Around the house', match: /\b(clean\w*|tidy|laundry|dishes|sink|vacuum|chores?|organi[sz]e|declutter|trash)\b/i, items: [
      'The finished job with {n} fingers in the corner of the shot',
      'The cleared space, with your hand pointing {dir} at the part that was worst',
      'One hand touching what you just cleaned or put away, {n} fingers spread'
    ] },
    { id: 'study', label: 'Studying', match: /\b(study\w*|homework|essay|notes|revise|review|practice problems|flashcards?|pomodoros?|exam)\b/i, items: [
      'The work you just did, with your finger on line {n}',
      'Today\'s notes or problems, with your hand pointing {dir} at the last thing you finished',
      'Write one thing you learned today on paper, next to your work, {n} fingers in the shot'
    ] },
    { id: 'wake', label: 'Waking up', match: /\b(wake|woke|waking|up (by|at|and|on)|alarm|sunrise|outside by|morning routine)\b/i, items: [
      'The nearest window with the light (or dark) outside, and {n} fingers in the shot',
      'Your feet on the floor in shoes or slippers, with your hand pointing {dir}',
      'A full glass of water or your toothbrush, with {n} fingers beside it',
      'The room you\'re in with the light on, out of bed, pointing {dir}'
    ] },
    { id: 'bed', label: 'Bedtime', match: /\b(sleep|bed|bedtime|lights out|asleep|nap)\b/i, items: [
      'Your pillow by lamp light with {n} fingers beside it. No faces needed',
      'The lamp or light switch you\'re about to turn off, with {n} fingers',
      'Your bed ready for tonight, with your hand pointing {dir}'
    ] },
    { id: 'steps', label: 'Steps', match: /\bsteps?\b/i, items: [
      'Write your step count and the time on paper, with {n} fingers beside it',
      'Your watch or tracker showing today\'s steps, {n} fingers beside it. No watch? Write the number down',
      'The shoes you walked in, today\'s step count written on paper beside them, hand pointing {dir}'
    ] },
    { id: 'swim', label: 'Swimming', match: /\b(swim\w*|pool|laps)\b/i, items: [
      'Your wet goggles, cap or towel in your hand, pointing {dir}. Nobody else in the shot',
      'Write your distance or laps on paper beside your swim gear, {n} fingers in the shot',
      'Your swim bag packed up after, with {n} wet fingers in front of it'
    ] },
    { id: 'cardio', label: 'Running & riding', match: /\b(run|ran|running|jog\w*|km|mile|miles|5k|10k|cycl\w*|bike|biking|ride)\b/i, items: [
      'Your shoes or wheels where you finished, with {n} fingers in the shot',
      'Your watch, bike computer or treadmill showing today\'s distance, {n} fingers beside it. No screen? Write it on paper',
      'Stopped somewhere safe on the route, with your hand pointing {dir} the way you came'
    ] },
    { id: 'walk', label: 'Outside', match: /\b(walk\w*|hike|hiking|outside|outdoors|sunlight|fresh air)\b/i, items: [
      'Where you are outside right now, with {n} fingers in the shot',
      'Something growing on your route, with your hand pointing {dir} at it',
      'The ground under you and {n} fingers above it'
    ] },
    { id: 'shower', label: 'Cold water', match: /\b(cold (shower|plunge)|ice bath)\b/i, items: [
      'The tap turned to cold, with your hand pointing {dir} at it. Keep yourself out of the shot',
      '{n} wet fingers in front of the tap set to cold. Only your hand in the shot',
      'Your used towel hung up, with {n} fingers in front of it'
    ] },
    { id: 'reps', label: 'Bodyweight', match: /\b(push-?ups?|pull-?ups?|chin-?ups?|squats?|dips|plank|burpees?|lunges?|sit-?ups?|crunches|jumping jacks|mountain climbers|wall sit|hollow hold|handstand|muscle-?ups?|l-sit|bodyweight)\b/i, items: [
      'Write how you split the sets (like 20 + 20 + 10) on paper, on the spot where you did them, {n} fingers beside it',
      'The floor, bar or wall you just used, with your hand on it and {n} fingers spread',
      'Prop the phone up and get into the starting position, or point {dir} at the spot if you can\'t'
    ] },
    { id: 'stretch', label: 'Yoga & stretching', match: /\b(yoga|stretch\w*|pilates|mobility)\b/i, items: [
      'Your mat or the floor space you used, with {n} fingers on it',
      'The space you stretched in, with your hand pointing {dir}',
      'Write the last move you did on paper, on your mat, {n} fingers beside it'
    ] },
    { id: 'gym', label: 'Gym & workouts', match: /\b(gym|lift|lifting|weights|workout|work out|exercise|train|training)\b/i, items: [
      'The last thing you lifted or used, racked, with your hand on it and {n} fingers spread',
      'Write your last set (move, weight, reps) on paper or your hand, {n} fingers in the shot',
      'The equipment around you, with your hand pointing {dir}. Keep other people out of the shot'
    ] },
    { id: 'sport', label: 'Sport', match: /\b(basketball|soccer|football|tennis|volleyball|baseball|hockey|golf|boxing|climbing|sport)\b/i, items: [
      'The court, field or wall you\'re on, with {n} fingers in the shot. No other people',
      'Your ball, racket or gear in your hand, pointing {dir} at where you played',
      'Write the drill you worked on on paper beside your gear, {n} fingers in the shot'
    ] },
    { id: 'read', label: 'Reading', match: /\b(read|reading|pages?|chapter|book)\b/i, items: [
      'The page you stopped on, with your finger on line {n}',
      'The page number you finished on, with your hand pointing {dir} at it',
      'The book closed on a bookmark to show how far you got, {n} fingers on the cover'
    ] },
    { id: 'journal', label: 'Journaling', match: /\b(journal\w*|gratitude|reflection|reflect|good things|diary|mood)\b/i, items: [
      'Today\'s page covered by your hand, {n} fingers spread. Nobody needs to read it',
      'Your notebook and pen after writing, with your hand pointing {dir}. Keep the words out of the shot',
      'Only today\'s date at the top of your page, with {n} fingers beside it'
    ] },
    { id: 'write', label: 'Writing', match: /\b(write|writing|wrote|words|blog|poem|novel)\b/i, items: [
      'The last line you wrote, with your finger {n} words in',
      'Your word count on screen (or written on paper), with {n} fingers beside it',
      'What you wrote today, with your hand pointing {dir} at where you started'
    ] },
    { id: 'music', label: 'Playing music', match: /\b(guitar|piano|violin|drums|sing|singing|instrument|music|scales|song)\b/i, items: [
      'Your hand on your instrument (or lyrics), holding position {n}',
      'The music or tab you worked on, with your hand pointing {dir} at the hard part',
      'Your instrument where you just played, with {n} fingers in the shot'
    ] },
    { id: 'art', label: 'Making things', match: /\b(draw\w*|sketch\w*|paint\w*|pottery|knit\w*|crochet|sew\w*)\b/i, items: [
      'Today\'s piece with your finger on the part you did last, pointing {dir}',
      'What you made, with your pencil, brush or tool beside it and {n} fingers',
      'Add {n} small dots in a corner of the page and show the whole thing'
    ] },
    { id: 'screenwork', label: 'Computer work', match: /\b(cod(e|ing)|program\w*|project|course|lesson|language|duolingo|application|resume|portfolio|interview|inbox)\b/i, items: [
      'Your screen with today\'s work on it, {n} fingers in front. Hide anything private',
      'The last thing you finished on screen, with your hand pointing {dir} at it. Hide anything private',
      'Write what you finished today on paper beside your screen, {n} fingers in the shot'
    ] },
    { id: 'practice', label: 'Practice', match: /\b(practi[cs]e|rehearse|skill)\b/i, items: [
      'What you practiced with, set down, with {n} fingers beside it',
      'Write the one thing you worked on today on paper beside it, hand pointing {dir}',
      'The place you just practiced, with {n} fingers in the shot'
    ] },
    { id: 'quiet', label: 'Quiet time', match: /\b(meditat\w*|breath\w*|mindful\w*|pray\w*|silence|alone|devotional|sabbath)\b/i, items: [
      'The spot where you sat, with your hand flat on it and {n} fingers spread',
      'What was in front of you while you sat, with your hand pointing {dir}',
      'Write one word for how it went on paper, {n} fingers beside it'
    ] },
    { id: 'water', label: 'Water', match: /\b(water|hydrat\w*)\b/i, items: [
      'Your bottle or glass, empty and upside down, with {n} fingers beside it',
      'Your bottle with a tally of today\'s refills on paper beside it, {n} fingers in the shot',
      'Your last glass of the day, with your hand pointing {dir} at it'
    ] },
    { id: 'food', label: 'Food', match: /\b(eat|meals?|cook\w*|veg\w*|fruit|salad|protein|diet|snack|breakfast|lunch|dinner|servings?|coffee|kitchen)\b/i, items: [
      'The food itself with {n} fingers beside the plate',
      'The pan, box or empty plate, with your hand pointing {dir} at it',
      'Write what you ate or packed on paper beside it, {n} fingers in the shot'
    ] },
    { id: 'care', label: 'Self-care', match: /\b(skincare|floss\w*|teeth|brush)\b/i, items: [
      'What you just used, with {n} fingers beside it',
      'Your products or floss by the sink, with your hand pointing {dir} at the last one',
      'The used floss, cap or towel with {n} fingers beside it. Keep yourself out of the shot'
    ] },
    { id: 'people', label: 'People', match: /\b(text|call|thank|friend|family|mom|dad|networking|hangout|kind)\b/i, items: [
      'Write a first name or initials and what you did on paper, {n} fingers beside it',
      'Write one thing you talked about (nothing private) on paper, with your hand pointing {dir}',
      'Write the time you reached out on your hand or paper, {n} fingers in the shot'
    ] },
    { id: 'place', label: 'Showing up', match: /\b(class|office hours|service|church|mosque|temple|attend|volunteer\w*|group|meeting)\b/i, items: [
      'Where you are, with {n} fingers in the shot. No faces but yours',
      'The door, seat or sign where you are, with your hand pointing {dir}',
      'Something they gave you or you used there, with {n} fingers beside it'
    ] },
    { id: 'money', label: 'Money', match: /\b(budget|purchase|spend\w*|spent|save|money|for sale)\b/i, items: [
      'Your log or budget with every amount covered by your hand, {n} fingers spread',
      'Write how many things you bought or listed today (not the amounts) on paper, {n} fingers beside it',
      'Your notes or list for today, with your hand pointing {dir}. Never show card or account numbers'
    ] },
    { id: 'litter', label: 'Litter', match: /\blitter\b/i, items: [
      'What you picked up, bagged or in a pile, with {n} fingers beside it',
      'The spot you cleared, with your hand pointing {dir}',
      'The bin you put it in, with {n} fingers in the shot'
    ] },
    { id: 'plan', label: 'Planning', match: /\b(plan|planner|top 3|to-?do)\b/i, items: [
      'Your list with your finger on item {n}, or on the last one',
      'Today\'s page of your planner, with your hand pointing {dir}',
      'The list on paper with {n} small dots drawn in a corner'
    ] },
    { id: 'general', label: 'Anything else', match: /.^/, items: [
      'What you did, with {n} fingers in the shot',
      'The finished result, with your hand pointing {dir} at it',
      'Write what you did and the time on paper, beside it if you can, {n} fingers in the shot'
    ] }
  ];

  let byTitle = null;   // catalog title → its category, built on first use (CATALOG is defined further down)
  function challengeCategory(title) {
    if (!byTitle) { byTitle = {}; for (const c of CATALOG) for (const h of c.habits) for (const [, t] of h.levels) byTitle[t.toLowerCase()] = h.proof || c.proof; }
    const t = String(title || '').trim(), own = Object.prototype.hasOwnProperty.call(byTitle, t.toLowerCase()) ? byTitle[t.toLowerCase()] : null;
    return CHALLENGE_CATEGORIES.find(c => c.id === own) || CHALLENGE_CATEGORIES.find(c => c.match.test(t)) || CHALLENGE_CATEGORIES[CHALLENGE_CATEGORIES.length - 1];
  }
  // rand: () => [0,1). Avoids repeating the previous challenge when possible.
  function pickChallenge(title, previous, rand) {
    rand = rand || Math.random;
    const cat = challengeCategory(title);
    let pool = cat.items.map(t => t);
    let text, tries = 0;
    do {
      text = pool[Math.floor(rand() * pool.length)]
        .replace('{n}', String(2 + Math.floor(rand() * 4)))
        .replace('{dir}', ['left', 'right', 'up', 'down'][Math.floor(rand() * 4)]);
    } while (text === previous && ++tries < 5);
    return { text, category: cat.label };
  }

  // Setup flow: what people want to improve, with habits at three difficulty levels.
  const GOALS = [
    { id: 'fitness', label: 'Fitness', habits: ['20 min walk', 'Gym 45 min', 'Train 60 min'] },
    { id: 'sleep', label: 'Sleep', proof: 'bed', habits: ['In bed by 12', 'In bed by 11', 'In bed by 10:30'] },
    { id: 'mornings', label: 'Mornings', habits: ['Up by 8am', 'Up by 7am', 'Up by 6am'] },
    { id: 'focus', label: 'Focus & study', habits: ['Study 30 min', 'Study 1 hour', 'Study 2 hours'] },
    { id: 'reading', label: 'Reading', habits: ['Read 10 pages', 'Read 20 pages', 'Read 40 pages'] },
    { id: 'health', label: 'Eating & health', habits: ['Drink 2L water', 'No junk food', 'Cook every meal'] },
    { id: 'phone', label: 'Less phone', habits: ['No phone in bed', 'No phone after 11pm', 'Under 2h screen time'] },
    { id: 'practice', label: 'Practice a skill', habits: ['Practice 15 min', 'Practice 30 min', 'Practice 1 hour'] },
    { id: 'mind', label: 'Mindfulness', proof: 'quiet', habits: ['Meditate 5 min', 'Journal one page', 'Meditate 20 min'] },
    { id: 'money', label: 'Money', proof: 'money', habits: ['Log every purchase', 'No takeout', 'No-spend day'] }
  ];
  const LEVELS = [
    { id: 'easy', label: 'Easy start', sub: 'Small wins. Build the streak first.', tier: 'mild' },
    { id: 'steady', label: 'Steady', sub: 'Real effort, every day.', tier: 'medium' },
    { id: 'hard', label: 'All in', sub: 'Make it hurt a little.', tier: 'spicy' }
  ];

  // v3 habit catalog: 15 categories → habits → variations by level (1 Light, 2 Steady, 3 Hard, 4 Elite).
  // honor: a photo can't really prove it (shown with a note). proof: which CHALLENGE_CATEGORIES pool the habit draws from
  // (the category's own `proof` when it isn't set here).
  const H = (name, levels, honor, proof) => ({ name, levels, honor: !!honor, proof: honor ? 'honor' : proof || null });
  const CATALOG = [
    { id: 'move', label: 'Fitness & movement', proof: 'gym', habits: [
      H('Steps', [[1, '5k steps'], [2, '8k steps'], [3, '12k steps'], [4, '15k+ steps']], false, 'steps'),
      H('Walking', [[1, '15 min walk'], [2, '30 min walk'], [3, '60 min walk'], [4, '90 min walk or hike']], false, 'walk'),
      H('Running', [[1, 'Run 1 mile'], [2, 'Run 3 km'], [3, 'Run 5 km'], [4, 'Run 10 km']], false, 'cardio'),
      H('Strength', [[1, '10 min bodyweight'], [2, 'Gym 45 min'], [3, 'Gym 60 min on a plan'], [4, 'Two sessions a day']]),
      H('Yoga & stretching', [[1, '5 min stretch'], [2, '15 min yoga'], [3, '30 min yoga'], [4, '60 min class']], false, 'stretch'),
      H('Sport practice', [[2, 'Sport practice 30 min'], [3, 'Sport practice 60 min'], [4, 'Sport practice 90+ min']], false, 'sport'),
      H('Cycling', [[1, '15 min ride'], [2, 'Ride 10 km'], [3, 'Ride 25 km'], [4, 'Ride 50 km']], false, 'cardio'),
      H('Swimming', [[2, 'Swim 15 min'], [3, 'Swim 1 km'], [4, 'Swim 2 km']], false, 'swim'),
      H('Time outside', [[1, '10 min outside'], [2, '30 min of sunlight'], [3, '1 hour outside'], [4, 'Half-day hike']], false, 'walk'),
      H('Cold showers', [[1, '30 sec cold shower'], [2, '2 min cold shower'], [3, '5 min cold shower']], false, 'shower')
    ] },
    { id: 'cali', label: 'Calisthenics', proof: 'reps', habits: [
      H('Push-ups', [[1, '20 push-ups'], [2, '50 push-ups'], [3, '100 push-ups'], [4, '200 push-ups']]),
      H('Pull-ups', [[1, '5 pull-ups'], [2, '15 pull-ups'], [3, '30 pull-ups'], [4, '60 pull-ups']]),
      H('Squats', [[1, '30 squats'], [2, '75 squats'], [3, '150 squats'], [4, '300 squats']]),
      H('Dips', [[1, '10 dips'], [2, '25 dips'], [3, '50 dips'], [4, '100 dips']]),
      H('Plank', [[1, '1 min plank'], [2, '3 min plank'], [3, '5 min plank'], [4, '10 min plank']]),
      H('Burpees', [[1, '15 burpees'], [2, '40 burpees'], [3, '75 burpees'], [4, '150 burpees']]),
      H('Lunges', [[1, '20 lunges'], [2, '50 lunges'], [3, '100 lunges'], [4, '200 lunges']]),
      H('Sit-ups', [[1, '25 sit-ups'], [2, '50 sit-ups'], [3, '100 sit-ups'], [4, '200 sit-ups']]),
      H('Jumping jacks', [[1, '50 jumping jacks'], [2, '150 jumping jacks'], [3, '300 jumping jacks']]),
      H('Mountain climbers', [[1, '40 mountain climbers'], [2, '100 mountain climbers'], [3, '200 mountain climbers']]),
      H('Wall sit', [[1, '1 min wall sit'], [2, '3 min wall sit'], [3, '5 min wall sit']]),
      H('Hollow hold', [[1, '30 sec hollow hold'], [2, '1 min hollow hold'], [3, '3 min hollow hold']]),
      H('Pistol squats', [[2, '10 pistol squats'], [3, '25 pistol squats'], [4, '50 pistol squats']]),
      H('Handstand', [[2, '1 min handstand practice'], [3, '10 min handstand practice'], [4, '20 handstand push-ups']]),
      H('Muscle-ups', [[3, '5 muscle-ups'], [4, '20 muscle-ups']]),
      H('L-sit', [[2, '30 sec L-sit'], [3, '1 min L-sit'], [4, '3 min L-sit']])
    ] },
    { id: 'eat', label: 'Eating & drinking', proof: 'food', habits: [
      H('Water', [[1, 'Drink 2L water'], [2, 'Drink 3L water'], [3, '3L water, no sugary drinks']], false, 'water'),
      H('Fruit & veg', [[1, '1 serving of fruit or veg'], [2, '3 servings'], [3, '5 servings'], [4, 'Veg with every meal']]),
      H('Cook at home', [[1, 'Cook 1 meal'], [2, 'Cook 2 meals'], [3, 'Cook every meal']]),
      H('Meal prep', [[2, "Prep tomorrow's meals"]]),
      H('Breakfast', [[1, 'Eat breakfast'], [2, 'High-protein breakfast']]),
      H('Protein', [[2, 'Hit my protein goal']]),
      H('Packed lunch', [[2, 'Pack lunch']]),
      H('Junk food', [[1, 'No junk food today']], true),
      H('Sugary drinks', [[1, 'No sugary drinks']], true),
      H('Late snacking', [[1, 'Kitchen closed after 9pm']], true),
      H('Caffeine', [[1, 'No caffeine after 2pm'], [2, 'Caffeine-free day']], true),
      H('Alcohol', [[1, 'Alcohol-free day']], true)
    ] },
    { id: 'sleep', label: 'Sleep', proof: 'bed', habits: [
      H('Bedtime', [[1, 'In bed by 12'], [2, 'In bed by 11'], [3, 'In bed by 10:30'], [4, 'In bed by 10']]),
      H('Wind-down', [[1, 'Screens off 15 min before bed'], [2, 'Screens off 30 min before bed'], [3, 'Screens off 60 min before bed']], false, 'dock'),
      H('Consistent wake', [[2, 'Same wake time, ±30 min']], false, 'wake')
    ] },
    { id: 'morning', label: 'Mornings', proof: 'wake', habits: [
      H('Wake-up time', [[1, 'Up by 8am'], [2, 'Up by 7am'], [3, 'Up by 6am'], [4, 'Up by 5am']]),
      H('No snooze', [[2, 'Up on the first alarm']], true),
      H('Make the bed', [[1, 'Make my bed']], false, 'makebed'),
      H('Morning routine', [[1, '3-step morning routine'], [2, 'No phone for the first 30 min'], [3, 'No phone for the first hour']])
    ] },
    { id: 'mind', label: 'Mental health', proof: 'quiet', habits: [
      H('Meditation', [[1, 'Meditate 5 min'], [2, 'Meditate 10 min'], [3, 'Meditate 20 min'], [4, 'Meditate 40 min']]),
      H('Journaling', [[1, 'Journal 3 lines'], [2, 'Journal one page'], [3, 'Three morning pages']], false, 'journal'),
      H('Gratitude', [[1, 'Write down 3 good things']], false, 'journal'),
      H('Breathing', [[1, '5 min breathing exercise']]),
      H('Mood check-in', [[1, 'Log my mood']], false, 'journal'),
      H('Phone-free walk', [[1, '15 min, no phone'], [2, '30 min, no phone'], [3, '60 min, no phone']], false, 'walk'),
      H('Connection', [[1, 'Text a friend'], [2, 'Call a friend or family'], [3, 'Plan a hangout']], false, 'people'),
      H('Therapy homework', [[2, "Do this week's exercise"]], false, 'journal'),
      H('Doomscrolling', [[1, 'No doomscrolling']], true)
    ] },
    { id: 'spirit', label: 'Spiritual', proof: 'quiet', habits: [
      H('Prayer', [[1, 'Pray 5 min'], [2, 'Pray 15 min'], [3, 'Pray 30 min'], [4, 'Set prayer times all day']]),
      H('Sacred reading', [[1, 'Read one verse or passage'], [2, 'Read one chapter'], [3, '30 min of study']], false, 'read'),
      H('Reading plan', [[2, 'Daily reading plan']], false, 'read'),
      H('Devotional', [[1, 'Daily devotional']]),
      H('Gathering', [[2, 'Attend a service or group'], [3, 'Attend and serve']], false, 'place'),
      H('Silence', [[1, '10 min of silence'], [2, '30 min alone'], [3, 'Phone-free morning']]),
      H('Rest day', [[2, 'Sabbath: no work today']]),
      H('Reflection', [[1, 'One line of reflection'], [2, 'Full evening review']], false, 'journal'),
      H('Fasting', [[1, 'Skip one meal'], [2, 'Traditional fast day']], true)
    ] },
    { id: 'school', label: 'School', proof: 'study', habits: [
      H('Study time', [[1, 'Study 30 min'], [2, 'Study 1 hour'], [3, 'Study 2 hours'], [4, 'Study 3+ hours']]),
      H('Focus blocks', [[1, '2 pomodoros'], [2, '4 pomodoros'], [3, '6 pomodoros'], [4, '8 pomodoros']]),
      H('Class attendance', [[2, 'Every class today'], [3, 'Every class, front row']], false, 'place'),
      H('Flashcards', [[1, '20 flashcards'], [2, '50 flashcards'], [3, '100 flashcards'], [4, '200 flashcards']]),
      H('Practice problems', [[1, '5 practice problems'], [2, '10 practice problems'], [3, '20 practice problems'], [4, '30 practice problems']]),
      H('Assigned reading', [[1, 'Skim the reading'], [2, 'Read the chapter'], [3, 'Read it with notes']]),
      H('Writing', [[1, 'Write 150 words'], [2, 'Write 300 words'], [3, 'Write 1,000 words'], [4, 'Write 2,000 words']], false, 'write'),
      H('Homework early', [[2, 'Homework done a day early'], [3, 'Homework done 2 days early']]),
      H('Office hours', [[2, 'Go to office hours']], false, 'place'),
      H('Language', [[1, 'One language lesson'], [2, 'Language 15 min'], [3, 'Language 30 min + speaking'], [4, 'Language 1 hour']], false, 'screenwork'),
      H('Plan tomorrow', [[1, "Write tomorrow's top 3"]], false, 'plan'),
      H('Phone-free study', [[2, '1 hour, phone in another room'], [3, '2 hours, phone in another room']])
    ] },
    { id: 'read', label: 'Reading', proof: 'read', habits: [
      H('Pages', [[1, 'Read 10 pages'], [2, 'Read 20 pages'], [3, 'Read 40 pages'], [4, 'Read 75 pages']])
    ] },
    { id: 'home', label: 'Routine & home', proof: 'clean', habits: [
      H('Tidying', [[1, '10 min tidy'], [2, 'Clean my room'], [3, 'Deep clean one area']]),
      H('Dishes', [[1, 'Sink empty by bed']]),
      H('Laundry', [[2, 'Do laundry']]),
      H('Skincare', [[1, 'AM or PM skincare'], [2, 'AM and PM skincare']], false, 'care'),
      H('Flossing', [[1, 'Floss']], false, 'care'),
      H('Weekly planning', [[2, '20 min weekly review']], false, 'plan'),
      H('Inbox', [[2, 'Inbox zero']], false, 'screenwork')
    ] },
    { id: 'screen', label: 'Phone & screens', proof: 'screentime', habits: [
      H('Screen time', [[1, 'Under 5h screen time'], [2, 'Under 3h screen time'], [3, 'Under 2h screen time'], [4, 'Under 1h screen time']]),
      H('Phone at night', [[1, 'No phone in bed'], [2, 'No phone after 11pm']], false, 'dock'),
      H('Phone dock', [[2, 'Phone charges outside the bedroom']], false, 'dock'),
      H('Social media', [[1, 'No social media before noon'], [2, 'No social media today']], true),
      H('Social media limit', [[2, 'Social media under 30 min']]),
      H('Apps deleted', [[1, 'Social apps deleted']]),
      H('Phone-free meals', [[1, 'One phone-free meal'], [2, 'Every meal phone-free']], false, 'food'),
      H('Grayscale', [[1, 'Grayscale phone all day']])
    ] },
    { id: 'money', label: 'Money', proof: 'money', habits: [
      H('Tracking', [[1, 'Log every purchase'], [2, 'Weekly budget check']]),
      H('Takeout', [[1, 'No takeout today']], true),
      H('Spending', [[1, 'No-spend day']], true),
      H('Bring your own', [[1, 'Coffee from home'], [2, 'Pack lunch']], false, 'food'),
      H('Declutter', [[2, 'List one item for sale']])
    ] },
    { id: 'create', label: 'Creative & skills', proof: 'practice', habits: [
      H('Practice a skill', [[1, 'Practice 15 min'], [2, 'Practice 30 min'], [3, 'Practice 1 hour'], [4, 'Practice 2 hours']]),
      H('Instrument', [[1, 'Instrument 15 min'], [2, 'Instrument 30 min'], [3, 'Instrument 1 hour'], [4, 'Instrument 2 hours']], false, 'music'),
      H('Drawing', [[1, 'One sketch'], [2, 'Draw 30 min'], [3, 'Draw 1 hour'], [4, 'Finish a piece']], false, 'art'),
      H('Coding', [[1, 'One small coding exercise'], [2, 'Code 30 min'], [3, '1 hour on a project'], [4, '2+ hours on a project']], false, 'screenwork'),
      H('Online course', [[1, 'One course lesson'], [2, 'Course 30 min'], [3, 'Course 1 hour']], false, 'screenwork'),
      H('Creative writing', [[1, 'Write 100 words'], [2, 'Write 500 words'], [3, 'Write 1,000 words'], [4, 'Write 2,000 words']], false, 'write')
    ] },
    { id: 'career', label: 'Career', proof: 'screenwork', habits: [
      H('Applications', [[2, '1 application'], [3, '3 applications'], [4, '5 applications']]),
      H('Networking', [[2, 'Send one networking message'], [3, 'Have a coffee chat']], false, 'people'),
      H('Resume & portfolio', [[1, 'Resume work 15 min'], [2, 'Resume work 30 min'], [3, 'Portfolio work 1 hour']]),
      H('Interview prep', [[2, 'Interview prep 30 min'], [3, 'Interview prep 1 hour']])
    ] },
    { id: 'kind', label: 'Kindness & community', proof: 'people', habits: [
      H('Kind acts', [[1, 'One kind act']], true),
      H('Thank-you', [[1, 'Send a thank-you note']]),
      H('Call home', [[2, 'Call family']]),
      H('Litter', [[1, 'Pick up 5 pieces of litter'], [2, 'Fill a bag of litter']], false, 'litter'),
      H('Volunteering', [[2, 'Volunteer 1 hour'], [3, 'Volunteer 3 hours']], false, 'place')
    ] },
    { id: 'quit', label: 'Quitting something', proof: 'honor', habits: [
      H('Nicotine', [[2, 'No nicotine or vaping']], true),
      H('Alcohol', [[1, 'No alcohol today']], true),
      H('Energy drinks', [[1, 'No energy drinks']], true),
      H('Gambling', [[2, 'No betting apps']], true),
      H('Small vice', [[1, 'No nail-biting (or your vice)']], true)
    ] }
  ];
  const LEVEL_NAMES = ['', 'Light', 'Steady', 'Hard', 'Elite'];

  // Personal habit ideas: your goals at your level first, then neighbours, then the rest.
  function suggestionsFor(goalIds, levelId) {
    const li = Math.max(0, LEVELS.findIndex(l => l.id === levelId));
    const picked = GOALS.filter(g => (goalIds || []).includes(g.id));
    const out = [];
    picked.forEach(g => out.push(g.habits[li]));
    picked.forEach(g => g.habits.forEach(h => out.push(h)));
    GOALS.forEach(g => out.push(g.habits[li]));
    return out.filter((h, i) => out.indexOf(h) === i);
  }

  // Habits a photo can't prove: not doing something. Phone habits are left out (the phone's spot can be shown).
  function isHonor(text) {
    const t = String(text || '').trim();
    for (const c of CATALOG) for (const h of c.habits) for (const [, v] of h.levels) if (v.toLowerCase() === t.toLowerCase()) return h.honor;
    return challengeCategory(t).id === 'honor' || /^no (social|scroll)/i.test(t);
  }

  // Grades a habit someone typed themselves: Light 1 … Elite 4. A first pass that reads the numbers and
  // words in it (time, distance, reps, early hours, "no"/"every"), compared with the catalog's own levels.
  function gradeHabit(text) {
    const t = String(text || '').toLowerCase();
    if (!t.trim()) return 1;
    // a close match in the catalog wins
    for (const cat of CATALOG) for (const h of cat.habits) for (const [l, v] of h.levels) if (v.toLowerCase() === t.trim()) return l;
    let score = 1.4;
    const num = (re) => { const m = re.exec(t); return m ? parseFloat(m[1].replace(',', '')) : null; };
    const hours = num(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/), mins = num(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minutes)\b/);
    const time = (hours || 0) * 60 + (mins || 0);
    if (time) score = time >= 120 ? 4 : time >= 60 ? 3.2 : time >= 30 ? 2.4 : time >= 15 ? 1.8 : 1.2;
    const km = num(/(\d+(?:\.\d+)?)\s*(?:km|k)\b/), mi = num(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/);
    const dist = (km || 0) + (mi || 0) * 1.6;
    if (dist) score = Math.max(score, dist >= 15 ? 4 : dist >= 8 ? 3.3 : dist >= 4 ? 2.6 : 1.8);
    const reps = !time && !dist ? num(/(\d{2,4})\b/) : null;
    if (reps) score = Math.max(score, reps >= 200 ? 4 : reps >= 100 ? 3.2 : reps >= 40 ? 2.4 : 1.6);
    const am = num(/\b(\d{1,2})(?::\d{2})?\s*am\b/);
    if (am) score = Math.max(score, am <= 5 ? 4 : am <= 6 ? 3.2 : am <= 7 ? 2.4 : 1.6);
    if (/\b(no|zero|quit|without|never)\b/.test(t)) score += 0.6;
    if (/\b(every|all|twice|two|double|each)\b/.test(t)) score += 0.5;
    if (/\b(marathon|fast|fasting|ice bath|ironman|cold plunge)\b/.test(t)) score += 1.2;
    return Math.max(1, Math.min(isHonor(t) ? 2 : 4, Math.round(score)));   // honor habits stop at Steady (League.HONOR_MAX_LEVEL)
  }

  global.Content = { gradeHabit, isHonor, DESTINATIONS, PROMPTS, LEARN, TEMPLATES, CHALLENGE_CATEGORIES, challengeCategory, pickChallenge, GOALS, LEVELS, suggestionsFor, CATALOG, LEVEL_NAMES };
})(window);
