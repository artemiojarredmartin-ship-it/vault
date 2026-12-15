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
  // Each category is matched from the bet title; anything else falls back to "general".
  const CHALLENGE_CATEGORIES = [
    { id: 'wake', label: 'Waking up', match: /\b(wake|woke|waking|up by|up at|up and|alarm|morning|sunrise|early|outside by|\d{1,2}\s?am)\b/i, items: [
      'Step outside and show the sky behind you',
      'Outside: do 10 jumping jacks and snap mid-jump',
      'Touch grass (or a tree) and get your hand in the shot',
      'Outside: hold up {n} fingers with the sky behind you',
      'Show your front door from the outside',
      'Selfie outside with your shoes on and the sky in frame'
    ] },
    { id: 'run', label: 'Running & walking', match: /\b(run|ran|jog|walk|steps|km|mile|miles|5k|10k|hike|cycle|bike|ride)\b/i, items: [
      'Selfie with your running shoes on, outdoors, holding up {n} fingers',
      'Photo of your watch or tracker showing today\'s run, with {n} fingers up',
      'Show your sweaty face and point at the route behind you',
      'Photo of your shoes on pavement or trail, with your hand making a thumbs-up',
      'Selfie at the farthest point of your route, pointing {dir}'
    ] },
    { id: 'gym', label: 'Gym & workouts', match: /\b(gym|lift|lifting|workout|work out|exercise|push-?ups?|squats?|plank|yoga|pilates|train|training|sit-?ups?)\b/i, items: [
      'Mid-rep selfie holding up {n} fingers on your free hand',
      'Photo of the equipment you\'re using with your hand on it, pointing {dir}',
      'Mirror selfie in workout clothes with {n} fingers up',
      'Hold a plank and get the timer and you in the shot',
      'Show the gym sign or your mat, plus a thumbs-up'
    ] },
    { id: 'study', label: 'Studying & reading', match: /\b(study|studying|read|reading|pages?|chapter|book|homework|essay|write|writing|words|notes|revise|review|practice problems|exam|class)\b/i, items: [
      'Photo of the page you\'re on with your finger on line {n}',
      'Your notes from today, with your hand pointing {dir}',
      'Open book or laptop, plus {n} fingers up in the corner',
      'Photo of the last thing you wrote, with your hand pointing {dir}',
      'Show the page number and hold up {n} fingers'
    ] },
    { id: 'phone', label: 'Less phone', match: /\b(phone|screen|scroll|social|instagram|tiktok|youtube|offline|no phone|screen time)\b/i, items: [
      'Photo of your phone face-down across the room, with {n} fingers up',
      'Show your phone in a drawer or charging outside your bedroom',
      'Selfie doing something else (book, walk, cooking) with your phone nowhere in sight'
    ] },
    { id: 'sleep', label: 'Sleep', match: /\b(sleep|bed|bedtime|lights out|asleep|nap)\b/i, items: [
      'Lights off, lamp on: show your pillow and {n} fingers',
      'Show your alarm set for tomorrow and point {dir}',
      'Selfie in bed with your phone charger plugged in across the room'
    ] },
    { id: 'music', label: 'Practice', match: /\b(practice|practise|guitar|piano|violin|drums|sing|singing|instrument|music|scales)\b/i, items: [
      'Hands on your instrument making a {n}-finger chord or position',
      'Show your sheet music or tab, with your hand pointing {dir}',
      'Selfie playing, with {n} fingers up on your free hand'
    ] },
    { id: 'mind', label: 'Meditation & journaling', match: /\b(meditat\w*|journal\w*|breath\w*|mindful\w*|gratitude|pray\w*)\b/i, items: [
      'Show today\'s journal entry with your hand pointing {dir}',
      'Your timer at the end of the session, plus {n} fingers',
      'Photo of where you sat, with your hand flat on the spot'
    ] },
    { id: 'food', label: 'Food & water', match: /\b(water|drink|eat|meal|cook|cooking|veg\w*|fruit|salad|protein|diet|sugar|snack|breakfast|lunch|dinner)\b/i, items: [
      'Your meal or bottle with {n} fingers up next to it',
      'Show the empty bottle and point {dir}',
      'Photo of what you cooked, with a fork in it'
    ] },
    { id: 'clean', label: 'Chores', match: /\b(clean|tidy|laundry|dishes|vacuum|room|chores?|organi[sz]e|declutter|trash)\b/i, items: [
      'Photo of the cleaned space, standing in the doorway, pointing {dir}',
      'Show the finished job with {n} fingers in the corner of the shot',
      'Photo of the full trash bag or laundry basket, plus a thumbs-up'
    ] },
    { id: 'general', label: 'Anything else', match: /.^/, items: [
      'Show what you did with {n} fingers up in the shot',
      'Point {dir} while showing the finished result',
      'Thumbs-up next to the proof of what you did',
      'Show the result and touch it with your hand'
    ] }
  ];

  function challengeCategory(title) {
    return CHALLENGE_CATEGORIES.find(c => c.match.test(title || '')) || CHALLENGE_CATEGORIES[CHALLENGE_CATEGORIES.length - 1];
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
    { id: 'sleep', label: 'Sleep', habits: ['In bed by 12', 'In bed by 11', 'In bed by 10:30'] },
    { id: 'mornings', label: 'Mornings', habits: ['Up by 8am', 'Up by 7am', 'Up by 6am'] },
    { id: 'focus', label: 'Focus & study', habits: ['Study 30 min', 'Study 1 hour', 'Study 2 hours'] },
    { id: 'reading', label: 'Reading', habits: ['Read 10 pages', 'Read 20 pages', 'Read 40 pages'] },
    { id: 'health', label: 'Eating & health', habits: ['Drink 2L water', 'No junk food', 'Cook every meal'] },
    { id: 'phone', label: 'Less phone', habits: ['No phone in bed', 'No phone after 11pm', 'Under 2h screen time'] },
    { id: 'practice', label: 'Practice a skill', habits: ['Practice 15 min', 'Practice 30 min', 'Practice 1 hour'] },
    { id: 'mind', label: 'Mindfulness', habits: ['Meditate 5 min', 'Journal one page', 'Meditate 20 min'] },
    { id: 'money', label: 'Money', habits: ['Log every purchase', 'No takeout', 'No-spend day'] }
  ];
  const LEVELS = [
    { id: 'easy', label: 'Easy start', sub: 'Small wins. Build the streak first.', tier: 'mild' },
    { id: 'steady', label: 'Steady', sub: 'Real effort, every day.', tier: 'medium' },
    { id: 'hard', label: 'All in', sub: 'Make it hurt a little.', tier: 'spicy' }
  ];

  // v3 habit catalog: 15 categories → habits → variations by level (1 Light, 2 Steady, 3 Hard, 4 Elite).
  // honor: a photo can't really prove it (shown with a note).
  const H = (name, levels, honor) => ({ name, levels, honor: !!honor });
  const CATALOG = [
    { id: 'move', label: 'Fitness & movement', habits: [
      H('Steps', [[1, '5k steps'], [2, '8k steps'], [3, '12k steps'], [4, '15k+ steps']]),
      H('Walking', [[1, '15 min walk'], [2, '30 min walk'], [3, '60 min walk'], [4, '90 min walk or hike']]),
      H('Running', [[1, 'Run 1 mile'], [2, 'Run 3 km'], [3, 'Run 5 km'], [4, 'Run 10 km']]),
      H('Strength', [[1, '10 min bodyweight'], [2, 'Gym 45 min'], [3, 'Gym 60 min on a plan'], [4, 'Two sessions a day']]),
      H('Yoga & stretching', [[1, '5 min stretch'], [2, '15 min yoga'], [3, '30 min yoga'], [4, '60 min class']]),
      H('Sport practice', [[2, 'Practice 30 min'], [3, 'Practice 60 min'], [4, 'Practice 90+ min']]),
      H('Cycling', [[1, '15 min ride'], [2, 'Ride 10 km'], [3, 'Ride 25 km'], [4, 'Ride 50 km']]),
      H('Swimming', [[2, 'Swim 15 min'], [3, 'Swim 1 km'], [4, 'Swim 2 km']]),
      H('Time outside', [[1, '10 min outside'], [2, '30 min of sunlight'], [3, '1 hour outside'], [4, 'Half-day hike']]),
      H('Cold showers', [[1, '30 sec cold shower'], [2, '2 min cold shower'], [3, '5 min cold shower']])
    ] },
    { id: 'cali', label: 'Calisthenics', habits: [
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
    { id: 'eat', label: 'Eating & drinking', habits: [
      H('Water', [[1, 'Drink 2L water'], [2, 'Drink 3L water'], [3, '3L water, no sugary drinks']]),
      H('Fruit & veg', [[1, '1 serving of fruit or veg'], [2, '3 servings'], [3, '5 servings'], [4, 'Veg with every meal']]),
      H('Cook at home', [[1, 'Cook 1 meal'], [2, 'Cook 2 meals'], [3, 'Cook every meal'], [4, 'Meal-prep the week']]),
      H('Breakfast', [[1, 'Eat breakfast'], [2, 'High-protein breakfast']]),
      H('Protein', [[2, 'Hit my protein goal']]),
      H('Packed lunch', [[2, 'Pack lunch']]),
      H('Junk food', [[1, 'No junk food today']], true),
      H('Sugary drinks', [[1, 'No sugary drinks']], true),
      H('Late snacking', [[1, 'Kitchen closed after 9pm']], true),
      H('Caffeine', [[1, 'No caffeine after 4pm'], [2, 'No caffeine after 2pm'], [3, 'Caffeine-free day']], true),
      H('Alcohol', [[1, 'Alcohol-free day']], true)
    ] },
    { id: 'sleep', label: 'Sleep', habits: [
      H('Bedtime', [[1, 'In bed by 12'], [2, 'In bed by 11'], [3, 'In bed by 10:30'], [4, 'In bed by 10']]),
      H('Wind-down', [[1, 'Screens off 15 min before bed'], [2, 'Screens off 30 min before bed'], [3, 'Screens off 60 min before bed']]),
      H('Consistent wake', [[2, 'Same wake time, ±30 min']])
    ] },
    { id: 'morning', label: 'Mornings', habits: [
      H('Wake-up time', [[1, 'Up by 8am'], [2, 'Up by 7am'], [3, 'Up by 6am'], [4, 'Up by 5am']]),
      H('No snooze', [[2, 'Up on the first alarm']], true),
      H('Make the bed', [[1, 'Make my bed']]),
      H('Morning routine', [[1, '3-step morning routine'], [2, 'No phone for the first 30 min'], [3, 'No phone for the first hour']])
    ] },
    { id: 'mind', label: 'Mental health', habits: [
      H('Meditation', [[1, 'Meditate 5 min'], [2, 'Meditate 10 min'], [3, 'Meditate 20 min'], [4, 'Meditate 40 min']]),
      H('Journaling', [[1, 'Journal 3 lines'], [2, 'Journal one page'], [3, 'Three morning pages']]),
      H('Gratitude', [[1, 'Write down 3 good things']]),
      H('Breathing', [[1, '5 min breathing exercise']]),
      H('Mood check-in', [[1, 'Log my mood']]),
      H('Phone-free walk', [[1, '15 min, no phone'], [2, '30 min, no phone'], [3, '60 min, no phone']]),
      H('Connection', [[1, 'Text a friend'], [2, 'Call a friend or family'], [3, 'Plan a hangout']]),
      H('Therapy homework', [[2, "Do this week's exercise"]]),
      H('Doomscrolling', [[1, 'No doomscrolling']], true)
    ] },
    { id: 'spirit', label: 'Spiritual', habits: [
      H('Prayer', [[1, 'Pray 5 min'], [2, 'Pray 15 min'], [3, 'Pray 30 min'], [4, 'Set prayer times all day']]),
      H('Sacred reading', [[1, 'Read one verse or passage'], [2, 'Read one chapter'], [3, '30 min of study'], [4, 'Daily reading plan']]),
      H('Devotional', [[1, 'Daily devotional']]),
      H('Gathering', [[2, 'Attend a service or group'], [3, 'Attend and serve']]),
      H('Silence', [[1, '10 min of silence'], [2, '30 min alone'], [3, 'Phone-free morning']]),
      H('Rest day', [[2, 'Sabbath: no work today']]),
      H('Reflection', [[1, 'One line of reflection'], [2, 'Full evening review']]),
      H('Fasting', [[2, 'Skip one meal'], [3, 'Traditional fast day']], true)
    ] },
    { id: 'school', label: 'School', habits: [
      H('Study time', [[1, 'Study 30 min'], [2, 'Study 1 hour'], [3, 'Study 2 hours'], [4, 'Study 3+ hours']]),
      H('Focus blocks', [[1, '2 pomodoros'], [2, '4 pomodoros'], [3, '6 pomodoros'], [4, '8 pomodoros']]),
      H('Class attendance', [[2, 'Every class today'], [3, 'Every class, front row']]),
      H('Flashcards', [[1, '20 flashcards'], [2, '50 flashcards'], [3, '100 flashcards'], [4, '200 flashcards']]),
      H('Practice problems', [[1, '5 practice problems'], [2, '10 practice problems'], [3, '20 practice problems'], [4, '30 practice problems']]),
      H('Assigned reading', [[1, 'Skim the reading'], [2, 'Read the chapter'], [3, 'Read it with notes']]),
      H('Writing', [[1, 'Write 150 words'], [2, 'Write 300 words'], [3, 'Write 1,000 words'], [4, 'Write 2,000 words']]),
      H('Homework early', [[2, 'Homework done a day early'], [3, 'Homework done 2 days early']]),
      H('Office hours', [[2, 'Go to office hours']]),
      H('Language', [[1, 'One language lesson'], [2, 'Language 15 min'], [3, 'Language 30 min + speaking'], [4, 'Language 1 hour']]),
      H('Plan tomorrow', [[1, "Write tomorrow's top 3"]]),
      H('Phone-free study', [[2, '1 hour, phone in another room'], [3, '2 hours, phone in another room']])
    ] },
    { id: 'read', label: 'Reading', habits: [
      H('Pages', [[1, 'Read 10 pages'], [2, 'Read 20 pages'], [3, 'Read 40 pages'], [4, 'Read 75 pages']])
    ] },
    { id: 'home', label: 'Routine & home', habits: [
      H('Tidying', [[1, '10 min tidy'], [2, 'Clean my room'], [3, 'Deep clean one area']]),
      H('Dishes', [[1, 'Sink empty by bed']]),
      H('Laundry', [[2, 'Do laundry']]),
      H('Skincare', [[1, 'AM or PM skincare'], [2, 'AM and PM skincare']]),
      H('Flossing', [[1, 'Floss']]),
      H('Weekly planning', [[2, '20 min weekly review']]),
      H('Inbox', [[2, 'Inbox zero']])
    ] },
    { id: 'screen', label: 'Phone & screens', habits: [
      H('Screen time', [[1, 'Under 5h screen time'], [2, 'Under 3h screen time'], [3, 'Under 2h screen time'], [4, 'Under 1h screen time']]),
      H('Phone at night', [[1, 'No phone in bed'], [2, 'No phone after 11pm'], [3, 'Phone charges outside the bedroom']]),
      H('Social media', [[1, 'No social media before noon'], [2, 'Social media under 30 min'], [3, 'No social media today'], [4, 'Social apps deleted']]),
      H('Phone-free meals', [[1, 'One phone-free meal'], [2, 'Every meal phone-free']]),
      H('Grayscale', [[1, 'Grayscale phone all day']])
    ] },
    { id: 'money', label: 'Money', habits: [
      H('Tracking', [[1, 'Log every purchase'], [2, 'Weekly budget check']]),
      H('Takeout', [[1, 'No takeout today']], true),
      H('Spending', [[1, 'No-spend day']], true),
      H('Bring your own', [[1, 'Coffee from home'], [2, 'Pack lunch']]),
      H('Declutter', [[2, 'List one item for sale']])
    ] },
    { id: 'create', label: 'Creative & skills', habits: [
      H('Practice a skill', [[1, 'Practice 15 min'], [2, 'Practice 30 min'], [3, 'Practice 1 hour'], [4, 'Practice 2 hours']]),
      H('Instrument', [[1, 'Instrument 15 min'], [2, 'Instrument 30 min'], [3, 'Instrument 1 hour'], [4, 'Instrument 2 hours']]),
      H('Drawing', [[1, 'One sketch'], [2, 'Draw 30 min'], [3, 'Draw 1 hour'], [4, 'Finish a piece']]),
      H('Coding', [[1, 'One small coding exercise'], [2, 'Code 30 min'], [3, '1 hour on a project'], [4, '2+ hours on a project']]),
      H('Online course', [[1, 'One course lesson'], [2, 'Course 30 min'], [3, 'Course 1 hour']]),
      H('Creative writing', [[1, 'Write 100 words'], [2, 'Write 500 words'], [3, 'Write 1,000 words'], [4, 'Write 2,000 words']])
    ] },
    { id: 'career', label: 'Career', habits: [
      H('Applications', [[2, '1 application'], [3, '3 applications'], [4, '5 applications']]),
      H('Networking', [[2, 'Send one networking message'], [3, 'Have a coffee chat']]),
      H('Resume & portfolio', [[1, 'Resume work 15 min'], [2, 'Resume work 30 min'], [3, 'Portfolio work 1 hour']]),
      H('Interview prep', [[2, 'Interview prep 30 min'], [3, 'Interview prep 1 hour']])
    ] },
    { id: 'kind', label: 'Kindness & community', habits: [
      H('Kind acts', [[1, 'One kind act']], true),
      H('Thank-you', [[1, 'Send a thank-you note']]),
      H('Call home', [[2, 'Call family']]),
      H('Litter', [[1, 'Pick up 5 pieces of litter'], [2, 'Fill a bag of litter']]),
      H('Volunteering', [[2, 'Volunteer 1 hour'], [3, 'Volunteer 3 hours']])
    ] },
    { id: 'quit', label: 'Quitting something', habits: [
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
    return Math.max(1, Math.min(4, Math.round(score)));
  }

  global.Content = { gradeHabit, DESTINATIONS, PROMPTS, LEARN, TEMPLATES, CHALLENGE_CATEGORIES, challengeCategory, pickChallenge, GOALS, LEVELS, suggestionsFor, CATALOG, LEVEL_NAMES };
})(window);
