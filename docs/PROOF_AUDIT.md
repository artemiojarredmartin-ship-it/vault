# Proof and habit audit (v3.58)

Branch `proof-system-v2`, 28 December 2026. Nothing here is pushed, merged or live. The database was not touched.

## The short version

The camera part of proof was sound: live photo only, 2-minute challenge, code and time stamped on the picture. What was weak was everything around it.

| # | Problem found | Status |
|---|---|---|
| 1 | Nothing checked **when** a proof was taken. "Up by 6am" could be proved at 11 PM, "In bed by 11" at lunch, "No junk food today" at breakfast. | Fixed for new picks |
| 2 | 120 of 283 habit options drew a generic challenge ("point left while showing the result"). Others drew the wrong one: coding and therapy homework got gym challenges, swimming got running shoes, "Skip one meal" got a photo of the meal. | Fixed |
| 3 | A typed habit could be set to Elite whatever it said. "Blink" was worth 200 credits a day. | Fixed for new picks |
| 4 | Habits a photo can't prove paid as much as Hard ones, and one-time actions ("Social apps deleted") paid Elite every day. | Fixed for new picks |
| 5 | Some challenges were impossible with one phone ("your phone face-down across the room", taken with that phone). | Fixed |
| 6 | Some challenges were too revealing: your front door from outside, a selfie in bed, a readable journal page. | Fixed |
| 7 | Letting the 2 minutes run out gives a new challenge, with no trace, so you could wait for an easy one. | Now visible, still possible |
| 8 | The picker's "Done" and "Add habit" buttons were black on black (already live). | Fixed |
| 9 | "I'm ready, reveal it" did nothing if the page redrew during the camera check (already live). | Fixed |
| 10 | In a 2-player campaign a fake proof can never be voided. | Proposal |

## How proof is enforced

| Step | Where | What it does |
|---|---|---|
| Live photo only | `Camera.capture` in `js/camera.js` | Takes a frame from a live camera and burns in the challenge, campaign code and phone time. No gallery upload. |
| Challenge | `Content.pickChallenge` / `challengeCategory` in `js/content.js` | Picks from the habit's own set. |
| 2-minute limit | `cl-reveal`, `cl-capture` in `js/app.js` (campaigns); `checkChallenge` in `js/core.js` (solo) | In campaigns only the app checks this. The server doesn't. |
| Proof hours (new) | `proofWindow`, `proofState`, `offHours` in `js/league.js` | Too early or too late doesn't count. Uses the server's time, not the phone's. |
| Right day, right habit | `private.can_post_proof` in `supabase/leagues.sql` | Server check: today only, one of your habits, campaign running. |
| Rigged votes | `susVerdict` in `js/league.js` | Needs a majority of the other players and at least 2 votes. |
| Day complete | `tableFromCloud` in `js/league.js` | Every habit needs a proof that isn't rigged or off-hours. |
| Level minimum | `private.habits_meet_level` in `supabase/leagues.sql` | Checks the level a habit claims, not whether the claim is fair. |

Honor habits have no weaker flow in campaigns: they need a live photo too. The photo now shows a signed note, which is a promise, not evidence.

**What a determined cheat can still do:** use a modified copy of the app or a virtual camera, because the server stores whatever challenge text and photo it's sent. The time a proof arrived is the one thing they can't fake.

## Where docs/HABITS.md and the code disagree (code wins)

- HABITS.md describes daily targets of 4, 6 or 8 points and 10 chips split by level. The code uses fixed credits per level (50, 100, 150, 200) and a minimum level per campaign.
- HABITS.md says honor habits count one level lower. The code never applied that. It now stops them at Steady.
- HABITS.md lists weekly versions (dry week, weekly laundry, weekly volunteering). Every habit in the app is daily.
- "Posture / desk breaks", "Learn a coping skill", "Notifications off" and "Photography / video" are in HABITS.md but not in the app. Calisthenics is in the app but not in HABITS.md, apart from push-ups.

## Master habit table

Generated from the code. Scores are my judgement, 1 to 5, higher is better: **Cheat** = hard to fake, **Friction** = easy to do, **Evidence** = how much the photo shows. They describe the new challenge sets.

### Fitness & movement

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Steps | 5k steps (50); 8k steps (100); 12k steps (150); 15k+ steps (200) |  | run → steps | any time | 2 | 4 | 3 |
| Walking | 15 min walk (50); 30 min walk (100); 60 min walk (150); 90 min walk or hike (200) |  | run → walk | any time | 4 | 5 | 4 |
| Running | Run 1 mile (50); Run 3 km (100); Run 5 km (150); Run 10 km (200) |  | run → cardio | any time | 3 | 4 | 3 |
| Strength | 10 min bodyweight (50); Gym 45 min (100); Gym 60 min on a plan (150); Two sessions a day (200) |  | general/gym → gym | any time | 4 | 4 | 3 |
| Yoga & stretching | 5 min stretch (50); 15 min yoga (100); 30 min yoga (150); 60 min class (200) |  | general/gym/study → stretch | any time | 2 | 5 | 2 |
| Sport practice | Sport practice 30 min (100, new); Sport practice 60 min (150, new); Sport practice 90+ min (200, new) |  | music → sport | any time | 4 | 4 | 3 |
| Cycling | 15 min ride (50); Ride 10 km (100); Ride 25 km (150); Ride 50 km (200) |  | run → cardio | any time | 3 | 4 | 3 |
| Swimming | Swim 15 min (100); Swim 1 km (150); Swim 2 km (200) |  | general/run → swim | any time | 3 | 3 | 3 |
| Time outside | 10 min outside (50); 30 min of sunlight (100); 1 hour outside (150); Half-day hike (200) |  | general/run → walk | any time | 4 | 5 | 4 |
| Cold showers | 30 sec cold shower (50); 2 min cold shower (100); 5 min cold shower (150) |  | general → shower | any time | 2 | 3 | 2 |

### Calisthenics

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Push-ups | 20 push-ups (50); 50 push-ups (100); 100 push-ups (150); 200 push-ups (200) |  | gym → reps | any time | 2 | 4 | 2 |
| Pull-ups | 5 pull-ups (50); 15 pull-ups (100); 30 pull-ups (150); 60 pull-ups (200) |  | general → reps | any time | 2 | 4 | 2 |
| Squats | 30 squats (50); 75 squats (100); 150 squats (150); 300 squats (200) |  | gym → reps | any time | 2 | 4 | 2 |
| Dips | 10 dips (50); 25 dips (100); 50 dips (150); 100 dips (200) |  | general → reps | any time | 2 | 4 | 2 |
| Plank | 1 min plank (50); 3 min plank (100); 5 min plank (150); 10 min plank (200) |  | gym → reps | any time | 2 | 4 | 2 |
| Burpees | 15 burpees (50); 40 burpees (100); 75 burpees (150); 150 burpees (200) |  | general → reps | any time | 2 | 4 | 2 |
| Lunges | 20 lunges (50); 50 lunges (100); 100 lunges (150); 200 lunges (200) |  | general → reps | any time | 2 | 4 | 2 |
| Sit-ups | 25 sit-ups (50); 50 sit-ups (100); 100 sit-ups (150); 200 sit-ups (200) |  | gym → reps | any time | 2 | 4 | 2 |
| Jumping jacks | 50 jumping jacks (50); 150 jumping jacks (100); 300 jumping jacks (150) |  | general → reps | any time | 2 | 4 | 2 |
| Mountain climbers | 40 mountain climbers (50); 100 mountain climbers (100); 200 mountain climbers (150) |  | general → reps | any time | 2 | 4 | 2 |
| Wall sit | 1 min wall sit (50); 3 min wall sit (100); 5 min wall sit (150) |  | general → reps | any time | 2 | 4 | 2 |
| Hollow hold | 30 sec hollow hold (50); 1 min hollow hold (100); 3 min hollow hold (150) |  | general → reps | any time | 2 | 4 | 2 |
| Pistol squats | 10 pistol squats (100); 25 pistol squats (150); 50 pistol squats (200) |  | gym → reps | any time | 2 | 4 | 2 |
| Handstand | 1 min handstand practice (100); 10 min handstand practice (150); 20 handstand push-ups (200) |  | music/gym → reps | any time | 2 | 4 | 2 |
| Muscle-ups | 5 muscle-ups (150); 20 muscle-ups (200) |  | general → reps | any time | 2 | 4 | 2 |
| L-sit | 30 sec L-sit (100); 1 min L-sit (150); 3 min L-sit (200) |  | general → reps | any time | 2 | 4 | 2 |

### Eating & drinking

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Water | Drink 2L water (50); Drink 3L water (100); 3L water, no sugary drinks (150) |  | food → water | any time | 2 | 5 | 2 |
| Fruit & veg | 1 serving of fruit or veg (50); 3 servings (100); 5 servings (150); Veg with every meal (200) |  | food/general → food | any time | 3 | 5 | 4 |
| Cook at home | Cook 1 meal (50); Cook 2 meals (100); Cook every meal (150) |  | food → food | any time | 3 | 5 | 4 |
| Meal prep | Prep tomorrow's meals (100, new) |  | general → food | any time | 3 | 5 | 4 |
| Breakfast | Eat breakfast (50); High-protein breakfast (100) |  | food → food | any time | 3 | 5 | 4 |
| Protein | Hit my protein goal (100) |  | food → food | any time | 3 | 5 | 4 |
| Packed lunch | Pack lunch (100) |  | food → food | any time | 3 | 5 | 4 |
| Junk food | No junk food today (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Sugary drinks | No sugary drinks (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Late snacking | Kitchen closed after 9pm (50) | yes | general → honor | 9 PM to midnight | 1 | 5 | 1 |
| Caffeine | No caffeine after 2pm (50, was 100); Caffeine-free day (100, was 150) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Alcohol | Alcohol-free day (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |

### Sleep

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Bedtime | In bed by 12 (50); In bed by 11 (100); In bed by 10:30 (150); In bed by 10 (200) |  | sleep → bed | 10 PM to midnight; 9 PM to 11:30 PM; 8:30 PM to 11 PM; 8 PM to 10:30 PM | 3 | 4 | 3 |
| Wind-down | Screens off 15 min before bed (50); Screens off 30 min before bed (100); Screens off 60 min before bed (150) |  | sleep → dock | any time | 2 | 4 | 2 |
| Consistent wake | Same wake time, ±30 min (100) |  | wake → wake | any time | 4 | 4 | 4 |

### Mornings

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Wake-up time | Up by 8am (50); Up by 7am (100); Up by 6am (150); Up by 5am (200) |  | wake → wake | 5 AM to 8:30 AM; 4 AM to 7:30 AM; 3 AM to 6:30 AM; 2 AM to 5:30 AM | 4 | 4 | 4 |
| No snooze | Up on the first alarm (100) | yes | wake → honor | any time | 1 | 5 | 1 |
| Make the bed | Make my bed (50) |  | sleep → makebed | any time | 4 | 5 | 5 |
| Morning routine | 3-step morning routine (50); No phone for the first 30 min (100); No phone for the first hour (150) |  | wake/phone → wake | any time | 4 | 4 | 4 |

### Mental health

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Meditation | Meditate 5 min (50); Meditate 10 min (100); Meditate 20 min (150); Meditate 40 min (200) |  | mind → quiet | any time | 1 | 5 | 1 |
| Journaling | Journal 3 lines (50); Journal one page (100); Three morning pages (150) |  | mind/study/wake → journal | any time | 3 | 5 | 3 |
| Gratitude | Write down 3 good things (50) |  | study → journal | any time | 3 | 5 | 3 |
| Breathing | 5 min breathing exercise (50) |  | gym → quiet | any time | 1 | 5 | 1 |
| Mood check-in | Log my mood (50) |  | general → journal | any time | 3 | 5 | 3 |
| Phone-free walk | 15 min, no phone (50); 30 min, no phone (100); 60 min, no phone (150) |  | phone → walk | any time | 4 | 5 | 4 |
| Connection | Text a friend (50); Call a friend or family (100); Plan a hangout (150) |  | general → people | any time | 1 | 4 | 2 |
| Therapy homework | Do this week's exercise (100) |  | gym → journal | any time | 3 | 5 | 3 |
| Doomscrolling | No doomscrolling (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |

### Spiritual

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Prayer | Pray 5 min (50); Pray 15 min (100); Pray 30 min (150); Set prayer times all day (200) |  | mind → quiet | any time | 1 | 5 | 1 |
| Sacred reading | Read one verse or passage (50); Read one chapter (100); 30 min of study (150) |  | study → read | any time | 2 | 5 | 3 |
| Reading plan | Daily reading plan (100, was 200) |  | study → read | any time | 2 | 5 | 3 |
| Devotional | Daily devotional (50) |  | general → quiet | any time | 1 | 5 | 1 |
| Gathering | Attend a service or group (100); Attend and serve (150) |  | general → place | any time | 4 | 4 | 4 |
| Silence | 10 min of silence (50); 30 min alone (100); Phone-free morning (150) |  | general/wake → quiet | any time | 1 | 5 | 1 |
| Rest day | Sabbath: no work today (100) |  | general → quiet | 6 PM to midnight | 1 | 5 | 1 |
| Reflection | One line of reflection (50); Full evening review (100) |  | general/study → journal | any time | 3 | 5 | 3 |
| Fasting | Skip one meal (50, was 100); Traditional fast day (100, was 150) | yes | food/general → honor | any time; 6 PM to midnight | 1 | 5 | 1 |

### School

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Study time | Study 30 min (50); Study 1 hour (100); Study 2 hours (150); Study 3+ hours (200) |  | study → study | any time | 3 | 5 | 3 |
| Focus blocks | 2 pomodoros (50); 4 pomodoros (100); 6 pomodoros (150); 8 pomodoros (200) |  | general → study | any time | 3 | 5 | 3 |
| Class attendance | Every class today (100); Every class, front row (150) |  | study → place | any time | 4 | 4 | 4 |
| Flashcards | 20 flashcards (50); 50 flashcards (100); 100 flashcards (150); 200 flashcards (200) |  | general → study | any time | 3 | 5 | 3 |
| Practice problems | 5 practice problems (50); 10 practice problems (100); 20 practice problems (150); 30 practice problems (200) |  | study → study | any time | 3 | 5 | 3 |
| Assigned reading | Skim the reading (50); Read the chapter (100); Read it with notes (150) |  | study → study | any time | 3 | 5 | 3 |
| Writing | Write 150 words (50); Write 300 words (100); Write 1,000 words (150); Write 2,000 words (200) |  | study → write | any time | 3 | 4 | 4 |
| Homework early | Homework done a day early (100); Homework done 2 days early (150) |  | wake → study | any time | 3 | 5 | 3 |
| Office hours | Go to office hours (100) |  | general → place | any time | 4 | 4 | 4 |
| Language | One language lesson (50); Language 15 min (100); Language 30 min + speaking (150); Language 1 hour (200) |  | general → screenwork | any time | 3 | 4 | 3 |
| Plan tomorrow | Write tomorrow's top 3 (50) |  | study → plan | any time | 4 | 5 | 4 |
| Phone-free study | 1 hour, phone in another room (100); 2 hours, phone in another room (150) |  | phone → study | any time | 3 | 5 | 3 |

### Reading

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Pages | Read 10 pages (50); Read 20 pages (100); Read 40 pages (150); Read 75 pages (200) |  | study → read | any time | 2 | 5 | 3 |

### Routine & home

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Tidying | 10 min tidy (50); Clean my room (100); Deep clean one area (150) |  | clean → clean | any time | 3 | 5 | 4 |
| Dishes | Sink empty by bed (50) |  | sleep → clean | any time | 3 | 5 | 4 |
| Laundry | Do laundry (100) |  | clean → clean | any time | 3 | 5 | 4 |
| Skincare | AM or PM skincare (50); AM and PM skincare (100) |  | general → care | any time | 2 | 5 | 3 |
| Flossing | Floss (50) |  | general → care | any time | 2 | 5 | 3 |
| Weekly planning | 20 min weekly review (100) |  | study → plan | any time | 4 | 5 | 4 |
| Inbox | Inbox zero (100) |  | general → screenwork | any time | 3 | 4 | 3 |

### Phone & screens

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Screen time | Under 5h screen time (50); Under 3h screen time (100); Under 2h screen time (150); Under 1h screen time (200) |  | phone → screentime | 6 PM to midnight | 2 | 4 | 3 |
| Phone at night | No phone in bed (50); No phone after 11pm (100) |  | phone → dock | 6 PM to midnight; 10 PM to 11:30 PM | 2 | 4 | 2 |
| Phone dock | Phone charges outside the bedroom (100, was 150) |  | phone → dock | any time | 2 | 4 | 2 |
| Social media | No social media before noon (50); No social media today (100, was 150) | yes | phone → honor | noon to midnight; 6 PM to midnight | 1 | 5 | 1 |
| Social media limit | Social media under 30 min (100) |  | phone → screentime | 6 PM to midnight | 2 | 4 | 3 |
| Apps deleted | Social apps deleted (50, was 200) |  | phone → screentime | any time | 2 | 4 | 3 |
| Phone-free meals | One phone-free meal (50); Every meal phone-free (100) |  | phone → food | any time | 3 | 5 | 4 |
| Grayscale | Grayscale phone all day (50) |  | phone → screentime | 6 PM to midnight | 2 | 4 | 3 |

### Money

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Tracking | Log every purchase (50); Weekly budget check (100) |  | general → money | any time | 2 | 4 | 2 |
| Takeout | No takeout today (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Spending | No-spend day (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Bring your own | Coffee from home (50); Pack lunch (100) |  | general/food → food | any time | 3 | 5 | 4 |
| Declutter | List one item for sale (100) |  | general → money | any time | 2 | 4 | 2 |

### Creative & skills

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Practice a skill | Practice 15 min (50); Practice 30 min (100); Practice 1 hour (150); Practice 2 hours (200) |  | music → practice | any time | 2 | 5 | 2 |
| Instrument | Instrument 15 min (50); Instrument 30 min (100); Instrument 1 hour (150); Instrument 2 hours (200) |  | music → music | any time | 2 | 5 | 2 |
| Drawing | One sketch (50); Draw 30 min (100); Draw 1 hour (150); Finish a piece (200) |  | general → art | any time | 4 | 5 | 4 |
| Coding | One small coding exercise (50); Code 30 min (100); 1 hour on a project (150); 2+ hours on a project (200) |  | gym/general → screenwork | any time | 3 | 4 | 3 |
| Online course | One course lesson (50); Course 30 min (100); Course 1 hour (150) |  | general → screenwork | any time | 3 | 4 | 3 |
| Creative writing | Write 100 words (50); Write 500 words (100); Write 1,000 words (150); Write 2,000 words (200) |  | study → write | any time | 3 | 4 | 4 |

### Career

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Applications | 1 application (100); 3 applications (150); 5 applications (200) |  | general → screenwork | any time | 3 | 4 | 3 |
| Networking | Send one networking message (100); Have a coffee chat (150) |  | general → people | any time | 1 | 4 | 2 |
| Resume & portfolio | Resume work 15 min (50); Resume work 30 min (100); Portfolio work 1 hour (150) |  | general → screenwork | any time | 3 | 4 | 3 |
| Interview prep | Interview prep 30 min (100); Interview prep 1 hour (150) |  | general → screenwork | any time | 3 | 4 | 3 |

### Kindness & community

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Kind acts | One kind act (50) | yes | general → honor | any time | 1 | 5 | 1 |
| Thank-you | Send a thank-you note (50) |  | general → people | any time | 1 | 4 | 2 |
| Call home | Call family (100) |  | general → people | any time | 1 | 4 | 2 |
| Litter | Pick up 5 pieces of litter (50); Fill a bag of litter (100) |  | general → litter | any time | 4 | 5 | 4 |
| Volunteering | Volunteer 1 hour (100); Volunteer 3 hours (150) |  | general → place | any time | 4 | 4 | 4 |

### Quitting something

| Habit | Levels (credits a day) | Honor | Challenge set: before → now | Proof hours | Cheat | Friction | Evidence |
|---|---|---|---|---|---|---|---|
| Nicotine | No nicotine or vaping (100) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Alcohol | No alcohol today (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Energy drinks | No energy drinks (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Gambling | No betting apps (100) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |
| Small vice | No nail-biting (or your vice) (50) | yes | general → honor | 6 PM to midnight | 1 | 5 | 1 |

### Titles that exist outside the catalog

Setup goals (`GOALS`), quick picks (`GOAL_IDEAS`) and solo templates (`TEMPLATES`) mostly reuse catalog titles. These are the ones that don't. Solo goals have their own deadline, so proof hours apply to campaigns only.

| Title | Challenge set | Hours it would get in a campaign | Cheat | Friction | Evidence |
|---|---|---|---|---|---|
| 20 min walk | walk | any time | 4 | 5 | 4 |
| Train 60 min | gym | any time | 4 | 4 | 3 |
| No takeout | honor | 6 PM to midnight | 1 | 5 | 1 |
| No junk food | honor | 6 PM to midnight | 1 | 5 | 1 |
| Up and outside by 7am | wake | 4 AM to 7:30 AM | 4 | 4 | 4 |
| Study 30 minutes | study | any time | 3 | 5 | 3 |
| Go to the gym | gym | any time | 4 | 4 | 3 |
| In bed by 11pm | bed | 9 PM to 11:30 PM | 3 | 4 | 3 |
| No phone after 10pm | dock | 9 PM to 10:30 PM | 2 | 4 | 2 |

**Typed habits** use the same rules: matched on their words for a challenge and hours, graded by `Content.gradeHabit`, and capped by `League.customMaxLevel`.

## What changed

| Commit | Change | Serious? | Why |
|---|---|---|---|
| `598b6af` | 33 challenge sets, with one assigned to every catalog habit | No | Problems 2, 5, 6 |
| `5dc54b0` | Honor habits stop at Steady; one-time habits repriced | **Yes: credit values** | Problem 4 |
| `41e467d` | Typed habits: at most one level above what they read as | **Yes: limits choices** | Problem 3 |
| `ecc6f2f` | Proof hours | **Yes: decides who gets credits** | Problem 1 |
| `85858b2` | A redraw shows "Draw 2:" on the photo and in the feed | No | Problem 7 |
| `1419af1` | Version 3.58 | No | |
| `ddb442e` | Shorter hours text | No | |
| `94ce35f` | Picker buttons visible | No | Problem 8 |
| `d5438bd` | "I'm ready" always works | No | Problem 9 |

**Existing campaigns:** habits already saved keep their level and have no proof hours. A test checks that they score as before. New picks carry `p: 2` and the player's time zone inside the habit data that's already stored, so no database change was needed.

**To undo a serious change:** plain `git revert` conflicts, because the changes sit next to each other. Each one has a tested undo branch instead. On `proof-system-v2`, run one of these:

| Turn off | Command |
|---|---|
| Proof hours | `git merge undo/hours` |
| Typed-habit limit | `git merge undo/typed` |
| New credit values | `git merge undo/pricing` |

### Proof hours

| Habit says | Can be proved |
|---|---|
| Up by a time | 3 hours before to 30 minutes after |
| In bed by a time | 2 hours before to 30 minutes after, midnight at the latest |
| No phone or screens after a time | 1 hour before to 30 minutes after |
| No (something) after a time | From that time or 6 PM, whichever is later, to midnight |
| No (something) before a time | From that time to midnight |
| All-day promises ("No junk food today", "Under 2h screen time") | 6 PM to midnight |
| Anything else | Any time |

## Fairness

- **Different time zones:** hours follow the player's own zone from when they picked. The day still ends at the campaign's midnight.
- **Night shifts:** all-day promises open at 6 PM, which can be bad for someone asleep then. They can still type times that suit them.
- **Travel:** hours stay in the zone where you picked the habit.
- **Homes, weather, bodies:** wake-up no longer requires going outside, and exercise challenges can be done by pointing at the spot.
- **Watches:** anyone without a tracker can write the number on paper. That's weaker evidence, but it's a specific claim friends can check later.
- **Already easy for you:** "Caffeine-free day" is free credits if you don't drink coffee. The cap limits this but doesn't solve it.

## Proposals (not built)

1. **Server-issued challenges.** The server picks the challenge, starts the 2 minutes and limits redraws. This closes the biggest hole left. Needs a new table and function.
2. **Two-player disputes.** One flag can't void a proof, on purpose. Option: a flagged proof must be retaken the same day. Needs a database change, because a habit allows one proof per day.
3. **One retake after a rigged vote.** Same limit, same change.
4. **Last-call alerts should skip closed habits.** The 9 PM alert can still nag about a wake-up habit whose hours are over. Needs the live alert function updated.
5. **Server-side level check.** The typed-habit limit is in the app only, so a modified app could still claim Elite.
6. **Weekly habits.** Laundry, volunteering, services and office hours don't fit a daily campaign.
7. **Fasting.** "Skip one meal" for credits every day could push someone toward unhealthy eating. I lowered it to Light. I'd remove it.
8. **Second photo for screen numbers.** Allow a Screen Time or steps screenshot next to the live photo. Better evidence, but it reopens gallery uploads.

## Assumptions

- "Backward compatible" means running campaigns must not change score or lose options partway through, so the new rules apply to new picks only.
- 30 minutes of grace is enough for wake-up and bedtime.
- Missing the hours should count as a miss, not as a warning.
- Phone habits stay off the honor list, because where the phone sleeps can be shown.
- "Set prayer times all day" stays Elite. I didn't want to judge a religious practice by how well it photographs.
- I read "GOALS" and quick picks as suggestions, so I left their wording alone.
- Two fixes (8 and 9) weren't in the brief, but they were in the flow it asked me to check.

## Checks

- `npm test`: 71 pass, 0 fail (54 before this branch, 17 new).
- Click-through with a fake camera, no database access, 3D backgrounds off: 48 checks at 390 px and 1440 px, covering the picker, typed habits, early, open and late hours, redraw and photo. No sideways scrolling, no page errors.
- Not tested: a real phone, real posting to the database, and the other browsers.
