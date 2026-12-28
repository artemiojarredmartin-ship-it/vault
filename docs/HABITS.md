# Vault habit list and difficulty levels

An early draft, kept for its ideas. The app has moved on: for the real levels, credits and proof rules see [PROOF_AUDIT.md](PROOF_AUDIT.md).

---

## Part 1: Habits already in the app

**Setup questions** (`js/content.js`, 10 goals × 3 levels: Easy start / Steady / All in)

| Goal | Easy start | Steady | All in |
|---|---|---|---|
| Fitness | 20 min walk | Gym 45 min | Train 60 min |
| Sleep | In bed by 12 | In bed by 11 | In bed by 10:30 |
| Mornings | Up by 8am | Up by 7am | Up by 6am |
| Focus & study | Study 30 min | Study 1 hour | Study 2 hours |
| Reading | Read 10 pages | Read 20 pages | Read 40 pages |
| Eating & health | Drink 2L water | No junk food | Cook every meal |
| Less phone | No phone in bed | No phone after 11pm | Under 2h screen time |
| Practice a skill | Practice 15 min | Practice 30 min | Practice 1 hour |
| Mindfulness | Meditate 5 min | Journal one page | Meditate 20 min |
| Money | Log every purchase | No takeout | No-spend day |

**Quick-pick tags on the league form** (`GOAL_IDEAS` in `js/app.js`): Up by 7am, Gym 45 min, 8k steps, Read 20 pages, Study 1 hour, No phone after 11pm, Drink 2L water, In bed by 11, Practice 30 min.

**Solo bet templates** (`TEMPLATES` in `js/content.js`): Up and outside by 7am, Study 30 minutes, Run 3 km, Go to the gym, Read 20 pages, Write 300 words, In bed by 11pm, No phone after 10pm, Clean my room.

That's about 40 different habits. Anyone can also type their own.

**What's wrong today:** every player splits 10 chips across their habits, and proving any habit keeps its chips safe. So "Drink 2L water" protects your chips exactly as well as "Train 60 min". Someone can pick three easy habits and match a friend who does three hard ones.

---

## Part 2: The baseline (how betting becomes fair)

### Four levels, one point each step

| Level | Points | Rule of thumb |
|---|---|---|
| **1 · Light** | 1 | Under 15 min, or little willpower. You could do it on a bad day. |
| **2 · Steady** | 2 | 15–45 min, or real willpower. Takes a decision every day. |
| **3 · Hard** | 3 | 45–90 min, or genuinely uncomfortable. Most people skip it often. |
| **4 · Elite** | 4 | 90+ min, or very demanding. Few people keep it up daily. |

(The app's current Easy start / Steady / All in roughly match levels 1 / 2 / 3. Level 4 is new.)

### Everyone carries the same daily load

1. **The league sets a daily target** when it's created:
   - **Chill:** 4 points a day.
   - **Standard:** 6 points a day.
   - **Grind:** 8 points a day.
2. **Your habits (1–3) must add up to the target.** For a Standard league (6 points):
   - one Elite plus one Steady (4 + 2);
   - two Hard (3 + 3);
   - three Steady (2 + 2 + 2).

   Picking easy habits isn't a shortcut: you just need more of them.
3. **Chips follow difficulty.** Your 10 daily chips split automatically by points. Hard + Light (3 + 1) puts 7.5 chips on the hard one and 2.5 on the light one. Missing your hardest habit costs the most, and a hard habit is worth more to protect.
4. **Points are fixed for the season.** Levels are locked once the lobby closes, so nobody downgrades mid-season.

### Who decides a habit's level

- **Habits from the list** come with their level built in.
- **Custom habits** (typed in):
  - the creator suggests a level, and the lobby can vote it up or down, the same way the consequence vote already works;
  - the host breaks ties.

### Two adjusters

- **Hard-to-prove habits count one level lower.** Example: "No junk food". A photo can't show you *didn't* do something, so friends can't fairly call it sus. These are marked ⚑ below and listed at their adjusted level.
- **"I already do this":**
  - A habit you've done most days for months is easier for you. The lobby can lower its level by one.
  - It's optional and social, not enforced by the app.

---

## Part 3: The full list

Each row gives the habit at all four levels, plus a photo proof idea that works with the live challenge.

### Physical: movement and fitness

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Steps | 5k steps | 8k steps | 12k steps | 15k+ steps | Step count screen |
| Walk | 15 min walk | 30 min walk | 60 min walk | 90 min walk / hike | Outside shot + timer |
| Run | 1 mile | 3 km | 5 km | 10 km | Run app summary |
| Strength | 10 min bodyweight | Gym 45 min | Gym 60 min, on a plan | Two sessions a day | Gym / weights in shot |
| Push-ups | 20 | 50 | 100 | 200 | Mid-rep photo |
| Mobility / yoga | 5 min stretch | 15 min yoga | 30 min yoga | 60 min class | Mat in shot |
| Cardio class / sport | — | 30 min practice | 60 min practice | 90+ min / two-a-day | Court, field, pool |
| Cycling | 15 min ride | 10 km | 25 km | 50 km | Bike + ride summary |
| Swimming | — | 15 min swim | 30 min / 1 km | 2 km+ | Pool deck |
| Outdoors | 10 min outside | 30 min sunlight | 1 hour outside | Half-day hike | Sky in the shot |
| Cold finish | 30 s cold shower | 2 min cold shower | 5 min cold shower | — | Shower dial (keep it safe) |
| Posture / desk breaks | Stand up hourly ⚑ | — | — | — | Honour check-in |

### Physical: eating and drinking

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Water | 2 L | 3 L | 3 L + no sugary drinks | — | Bottle with marks |
| Fruit & veg | 1 serving | 3 servings | 5 servings | Veg at every meal | Plate photo |
| Cook at home | Cook 1 meal | Cook 2 meals | Cook every meal | Meal-prep the week | Pan on the stove |
| Breakfast | Eat breakfast | Protein breakfast | — | — | Plate photo |
| Protein goal | — | Hit protein goal | — | — | Tracker screen |
| Packed lunch | — | Pack lunch | — | — | Lunch box |
| No sugary drinks | ⚑ 1 | — | — | — | Honour |
| No junk / fast food | ⚑ 1 | ⚑ 2 (all week) | — | — | Honour + meal photos |
| Caffeine cutoff | None after 4pm ⚑ | None after 2pm ⚑ | Caffeine-free day ⚑ | — | Honour |
| No late snacking | Kitchen closed after 9pm ⚑ | — | — | — | Honour |
| Alcohol-free | ⚑ (counts as 1) | ⚑ dry week (counts as 2) | — | — | Honour |

### Sleep and mornings

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Bedtime | In bed by 12 | In bed by 11 | In bed by 10:30 | In bed by 10, every night | Bed + clock in shot |
| Wake time | Up by 8am | Up by 7am | Up by 6am | Up by 5am | Outside / sky shot |
| No snooze | — | Up on first alarm ⚑ | — | — | Alarm screen at wake time |
| Wind-down | Screens off 15 min before bed | 30 min | 60 min | — | Phone charging away from bed |
| Consistent sleep | — | Same wake time ±30 min, 7 days | — | — | Daily wake photo |
| Make the bed | Make bed | — | — | — | Bed photo |

### Mental health

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Meditate | 5 min | 10 min | 20 min | 40 min | App timer / quiet spot |
| Journal | 3 lines | One page | Three pages (morning pages) | — | Page in the shot |
| Gratitude | Write 3 things | — | — | — | Note in the shot |
| Breathing | 5 min breathing exercise | — | — | — | Timer |
| Mood check-in | Log your mood | — | — | — | App screen |
| Phone-free walk | 15 min | 30 min | 60 min | — | Phone left at home, sky shot |
| Reach out | Text a friend | Call a friend or family member | Plan a hangout | — | Call log / message |
| Therapy homework | — | Do this week's exercise | — | — | Worksheet (cover private info) |
| No doomscrolling | ⚑ 1 | — | — | — | Screen time screen |
| Learn a coping skill | — | 20 min course / workbook | — | — | Page in shot |

### Spiritual

Written so they work for any faith or none.

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Prayer | 5 min | 15 min | 30 min | Set prayer times all day | Quiet spot / prayer mat |
| Sacred reading | One verse / passage | One chapter | 30 min study | Read-through plan, daily | Open page in shot |
| Devotional | Daily devotional | — | — | — | Page / app |
| Gathering | — | Attend a service or group (weekly) | Attend + serve | — | Outside the building |
| Silence | 10 min silence | 30 min solitude | Phone-free morning | — | Timer / sky |
| Rest day | — | Sabbath: one day with no work (weekly) | — | — | Honour check-in |
| Reflection | Write one line of reflection | Evening review (examen) | — | — | Page in shot |
| Service | One kind act ⚑ | Volunteer 1 hour | Volunteer 3 hours | — | At the place |
| Fasting | — | Skip one meal ⚑ | Traditional fast day ⚑ | — | Honour, only if healthy and safe |

### Academics

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Study | 30 min | 1 hour | 2 hours | 3+ hours | Notes / screen in shot |
| Focus blocks | 2 pomodoros | 4 pomodoros | 6 pomodoros | 8 pomodoros | Timer screen |
| Go to class | — | Every class today | Every class + sit front row | — | Classroom shot |
| Flashcards | 20 cards | 50 cards | 100 cards | 200 cards | Anki / Quizlet screen |
| Practice problems | 5 problems | 10 | 20 | 30 | Worked page |
| Assigned reading | Skim it | Read the chapter | Read + notes | — | Book + notes |
| Writing | 150 words | 300 words | 1,000 words | 2,000 words | Word count |
| Homework early | — | Done the day before it's due | Done 2 days early | — | Submission screen |
| Office hours | — | Go once a week | — | — | Outside the office |
| Language | One lesson | 15 min | 30 min + speaking | 1 hour, immersion | App streak / notes |
| Plan tomorrow | Write tomorrow's top 3 | — | — | — | Note in shot |
| Phone-free study | — | 1 hour, phone in another room | 2 hours | — | Phone away + desk |

### Routine and home

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Tidy up | 10 min tidy | Clean my room | Deep clean one area | — | Room photo |
| Dishes | Sink empty by bed | — | — | — | Sink photo |
| Laundry | — | Do laundry (weekly) | — | — | Folded pile |
| Skincare | AM or PM routine | AM and PM | — | — | Products in shot |
| Floss | Floss | — | — | — | Floss in shot |
| Morning routine | 3-step routine | Full routine, no phone first 30 min | No phone first hour | — | Routine checklist |
| Weekly review | — | 20 min weekly plan | — | — | Planner page |
| Inbox | — | Inbox zero | — | — | Inbox screen |

### Digital habits

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Screen time | Under 5h | Under 3h | Under 2h | Under 1h | Screen Time summary |
| No phone in bed | Phone charges outside the bed | Outside the bedroom | — | — | Phone on charger |
| Social media | None before noon | Under 30 min | None all day | Deleted for the season | Screen Time summary |
| Phone-free meals | One meal | Every meal | — | — | Plate + no phone |
| Notifications off | — | Focus mode during study | — | — | Settings screen |
| Grayscale | Grayscale phone all day | — | — | — | Settings screen |

### Money

Never photograph account numbers.

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Track spending | Log every purchase | Weekly budget check | — | — | App screen (cropped) |
| No takeout | ⚑ (counts as 1) | ⚑ all week (counts as 2) | — | — | Home-cooked meal |
| No-spend day | ⚑ (counts as 1) | ⚑ 3 no-spend days a week (counts as 2) | — | — | Honour + log |
| Pack it | Bring coffee from home | Pack lunch | — | — | Mug / lunch box |
| Sell / declutter | — | List one item for sale | — | — | Listing screen |

### Creative and skills

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Instrument | 15 min | 30 min | 1 hour | 2 hours | Instrument in shot |
| Draw / paint | One sketch | 30 min | 1 hour | Finish a piece a day | The page |
| Code | One small exercise | One LeetCode / 30 min | 1 hour project | 2+ hours project | Screen in shot |
| Photography / video | Post one photo | Edit 30 min | — | — | The work |
| Online course | One lesson | 30 min | 1 hour | — | Course screen |
| Creative writing | 100 words | 500 words | 1,000 words | 2,000 words | Word count |

### Career

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Applications | — | 1 application a day | 3 a day | 5 a day | Confirmation screen |
| Networking | — | Send one message | One coffee chat a week | — | Message sent |
| Resume / portfolio | 15 min | 30 min | 1 hour | — | Screen in shot |
| Interview prep | — | 30 min | 1 hour | — | Notes |

### Kindness and community

| Habit | 1 · Light | 2 · Steady | 3 · Hard | 4 · Elite | Photo proof |
|---|---|---|---|---|---|
| Kind act | One kind act ⚑ | — | — | — | Honour |
| Thank-you | Send a thank-you note | — | — | — | Note in shot |
| Pick up litter | 5 pieces | Fill a bag | — | — | Bag in shot |
| Call home | — | Call family | — | — | Call log |
| Volunteer | — | 1 hour | 3 hours | — | At the place |

### Quitting something

All of these are ⚑: a photo can't prove you didn't do something, so they count lower.

| Habit | Counts as | Notes |
|---|---|---|
| No vaping / nicotine | 2 | Pair with a daily check-in photo; consider a "relapse is honest, not a loss" rule |
| No alcohol | 1 (day) / 2 (week) | |
| No energy drinks | 1 | |
| No nail-biting / small vice | 1 | |
| No gambling / betting apps | 2 | Fits Vault's no-real-money spirit |
| Custom quit | lobby votes, max 2 | |

---

## Part 4: Open questions

1. Keep three levels (simpler) or add Elite (level 4)?
2. Daily targets: Chill 4 / Standard 6 / Grind 8 points, or different numbers?
3. Should chips split automatically by points, or should players still split them by hand (with the target only checking the total)?
4. Should honour habits (⚑) be allowed at all in leagues, or only in Solo?
5. Weekly habits (laundry, volunteering, gatherings): count them on one chosen day, or add proper weekly habits?
