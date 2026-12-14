# Clearpath

Course reviews for high school, written by the students who already took the class.

Most people pick next year's schedule off hallway rumors and a one-paragraph catalog
blurb, and find out in October that the class was nothing like what they were told.
Clearpath replaces the rumor with structured reviews: four scores out of 10 and one
honest yes or no, from people who finished the course.

Frontend only: React + Vite + Tailwind, no backend, no server. Everything a student
enters lives in their own browser.

## Live site

**https://clearpathclasses.com**

Served by GitHub Pages out of `docs/index.html`, which is the whole app inlined into
one file. The domain is registered at Porkbun, verified in GitHub's account settings,
and set in the repo's Pages settings (`docs/CNAME`); the old
`pingdevan-prog.github.io/clearpath` address forwards to it.

On clearpathclasses.com, Google sign-in runs through the site's own domain, using
Firebase's helper pages copied into `docs/__/auth` (`npm run auth-helper` refreshes
them if sign-in ever breaks). That needs `https://clearpathclasses.com/__/auth/handler`
listed as a redirect URI on the project's OAuth client in Google Cloud. To update the live site:

```bash
npm run build:share
git add docs && git commit -m "rebuild site" && git push
```

`build:share` writes `share/clearpath.html` (the file to email or AirDrop) and copies the
same build into `docs/`, so the deployed site never drifts from the code.

## Run it

```bash
npm install
npm run dev
```

Opens on http://localhost:5190. `npm run build` produces a static `dist/` you can put
on any host.

## Hand it to someone

```bash
npm run build:share
```

Produces **`share/clearpath.html`** — one self-contained file, about 565 kB, with all
the JS and CSS inlined. No server, no build step, no `node_modules`. Email it, AirDrop
it, put it in Google Drive, or open it by double-clicking. `share/index.html` is the
same file under the name a static host serves by default, so you can drag the whole
`share/` folder onto Netlify Drop or into a GitHub Pages repo.

Most of that 565 kB is the 306-course catalog text. That is the trade for a file that
needs nothing: a judge opens it and every class is already there.

The only thing it loads from the network is the Google Fonts stylesheet. Offline it
falls back to a system sans and everything still works, including localStorage — the
file works opened straight off the disk, not just over http.

## How the app goes

1. **Make a profile** — name, username, grade, color. Thirty seconds, like signing up
   for anything else.
2. **Add your school** — Clearpath is one app per school, because a class only means
   something next to the other classes at the same school. Westlake is the school with
   a catalog loaded; the others are listed so students there can ask for theirs.
3. **Open the school** — all 306 Westlake courses, searchable, filterable by
   department, level and grade, sortable by most reviewed, most recommended, lightest
   load or hardest.
4. **Open a class** — the share of students who would take it again, the four scores,
   what students tag it, the prerequisites, and the school's own course description.
5. **Review a class** — one yes or no, four sliders and the weekly homework hours, all
   required. The grade, the tags and the note are optional.
6. **Compare two classes** — side by side on the things that actually decide it, with
   one plain sentence summing up the trade.

## What a review measures

Four scores out of 10 and one yes/no, defined in `src/lib/metrics.js`:

| Score | The question |
| --- | --- |
| Difficulty | How hard was it to earn an A? |
| Homework load | How much work outside of class? |
| Fun | Did you enjoy being in this class? |
| Worth it | How much did you get out of it? |
| Would you take it again? | Yes / No — the headline number on every class |

Optional: hours a week, grade you were in, year you took it, what the class was like
(fast pace, test heavy, lots of projects…), and a note.

## Accounts (Google sign-in)

Clearpath can run two ways, and the switch is one file.

**Without Firebase configured** (how it ships): no sign-in, everything lives in that
browser's localStorage. Good for a demo, lost if you clear your browser.

**With Firebase configured**: sign in with Google, and your profile, reviews and four
year plan are saved to your account and follow you to any device.

### Turning accounts on

1. Make a free project at [console.firebase.google.com](https://console.firebase.google.com).
   Google Analytics is not needed.
2. **Authentication** → Get started → **Google** → enable → save.
3. **Firestore Database** → Create database → start in **production mode** (the rules below
   replace the defaults) → pick a location near you.
4. **Project settings** → Your apps → **Web** (`</>`) → register the app. Copy the
   `firebaseConfig` object it shows you.
5. Paste those values into `src/lib/firebaseConfig.js`.
6. **Firestore Database → Rules** → paste the whole of `firestore.rules` from this repo →
   Publish. This step is not optional: it is the only thing standing between your database
   and the open internet.
7. **Authentication → Settings → Authorized domains** → add `clearpathclasses.com`,
   `www.clearpathclasses.com` and `pingdevan-prog.github.io`, so sign-in works on the
   live site and not just on localhost.
8. `npm run build:share`, commit, push.

The config values in step 5 are **not secrets**. Every Firebase web app ships them in its
JavaScript; they identify the project rather than granting access to it. The security
rules are what protect the data.

### What an account stores

```
users/{uid}                  your profile and your schools        only you can read it
reviewPages/{schoolId}__{n}  every review at a school, 500 a page  anyone can read
myReviews/{uid}              which of those reviews are yours      only you can read it
heldReviews/{id}             a review waiting for a check         its author and moderators
reports/{id}                 what readers flagged, and why        moderators
plans/{uid}__{schoolId}      your four year plan                  only you can read it
admins/{uid}                 exists for each moderator            only that person
pageFill, limits             bookkeeping for the worker           nobody
```

Browsers cannot write a review. They send it to the worker, which checks it and saves
it (see Moderation). All a browser can do in the database is delete your own.

A public review has a random id and carries no account id, no timestamp and no
profile. A signed one adds a name and an avatar colour, nothing else. Reviews share
pages instead of having a document each, because Firestore shows anyone who can read
a document when it was created and last changed. One document per review would let
someone line up the reviews a student posted in one sitting and tie an anonymous one
to a signed one. `myReviews/{uid}` is what lets you delete your own reviews and nobody
else's, and what limits everyone to one review per class. `firestore.rules` and
`worker/src/reviews.ts` enforce all of it and explain how.

What is left: someone watching the site at the moment you post sees a review appear,
and Firestore lets anyone read a page as it was up to an hour earlier. So reviews
posted in one sitting can still be guessed at for about an hour, by someone looking
for it. After that, nothing ties them together. And the project owner can see every
`myReviews` list in the Firebase console.

Signing in for the first time on a browser that already had reviews in it offers to move
them into the account.

## Moderation

Every review goes through `worker/src/reviews.ts` before anyone can read it.

1. **Plain checks.** Every answer is there, and the answers do not contradict each
   other (an easy homework score with 5+ hours a week, for example). A signed review's
   name has to look like the Google account's.
2. **An AI reads the note.** It looks for teachers' names, insults, jokes, spam, and a
   note that says the opposite of the scores. It is sent the review and nothing about
   who wrote it. Harsh but honest opinions are meant to pass. When every score is at the
   extreme (all for the class, or all against it), the note also has to say why: "worst
   class ever" is not enough, "three hours of homework a night" is.
3. **What happens next.** Fine: it posts. Something the author can fix (a teacher's
   name, a slip in the scores, extreme scores with no reason): they are told, and can
   fix it or send it to a person. Anything else: it waits for a moderator, and the author
   sees it as waiting.
4. **Reports.** Any signed-in reader can report a review once. Three reports hide it
   until a moderator decides. A review a moderator kept cannot be hidden by reports again.

If the AI does not answer, the review waits and the worker tries again every hour.

Class scores are **medians**, so one 1 or one 10 cannot drag a score around. Nothing is
ever removed for being far from the others: an honest unusual opinion looks the same.

Moderators get **Reviews to check** on the You tab, with a count.

### Turning it on

Until this is done, nobody can post. Do it in this order.

1. **A key for the worker.** Google Cloud → IAM & Admin → Service accounts → Create.
   Give it one role, **Cloud Datastore User**. Open it → Keys → Add key → JSON.
2. **Give it to the worker**, then delete the file. It can read and change the whole
   database, so it never goes in this repo.
   ```bash
   cd worker && npx wrangler secret put FIREBASE_SERVICE_ACCOUNT < path/to/key.json
   ```
3. **Make yourself a moderator.** Firebase → Authentication → copy your User UID. Then
   Firestore → collection `admins` → a document whose id is that UID. Any field will do.
4. `npx wrangler deploy` in `worker/`, then publish the app.
5. Publish `firestore.rules` **last**. They stop browsers writing reviews directly, so
   publishing them before the new app is live would break posting on the old one.

### Testing

`tests/` runs the security rules, the worker's review code and the app's own `store.js`
and `cloud.js` against the Firestore emulator, including the attempts that must be
refused. Nothing in it calls the real AI. It needs Java 21 or newer. This starts the emulator, runs the tests and stops it again:

```bash
npx firebase-tools emulators:exec --only firestore --project demo-clearpath "npm test"
```

With an emulator already running, `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm test` is enough.
`tests/college.test.mjs` covers the College section and needs no emulator.

## The Plan tab

Two dropdowns, one open at a time: the **4 year planner** and, under it, **College**.

College reads the classes in the plan and suggests up to three majors they point toward.
A student picks a target major (a suggestion or any of 35), types their GPA and test
scores, and gets the top 30 colleges for that major with a rough chance at each one and a
Learn more link to the college's page on the government's College Scorecard.

- `src/data/majors.js`: the majors, and the classes that point to each one.
- `src/data/colleges.js`: the colleges and the 35 lists. Generated, do not edit by hand.
- `src/data/collegeRates.js`: acceptance rates that colleges publish for a major or for
  students from out of state, which matter more than the overall number.
- `src/lib/college.js`: the major suggestions and the chance.

**The ranking is Clearpath's own**, from public data: College Scorecard (US Department of
Education) and OpenAlex (top-cited research by field). It is not copied from US News,
whose rankings are theirs. `scripts/colleges/build.py` explains the weights.

**The chance is a rough estimate.** It starts from the acceptance rate and moves with how
a student's numbers compare to the people who go there. It is checked against what
happened to 870 real applications from Westlake's classes of 2025 and 2026 to thirteen
very selective colleges. It never says 0 or 100, and it knows nothing about
essays, activities, portfolios or auditions.

**GPA, scores and target major never leave the device**, even signed in, and signing out
clears them. Whoever runs a school's Clearpath can read its database, and may be a
classmate.

To refresh the colleges once a year (the Scorecard updates each fall), which downloads
about 60 MB from collegescorecard.ed.gov:

```bash
rm -r scripts/colleges/raw
python3 scripts/colleges/fetch.py && python3 scripts/colleges/build.py
node --test tests/college.test.mjs
```

## The schedule advisor

The 4 year planner opens with an advisor that reads the catalog, every prerequisite, and every
review, then builds a four year schedule and answers questions about it.

It is **not** a language model, and that is the point. It cannot invent a course that
does not exist, cannot put AP Calculus before Algebra II, and cannot forget the half
credit of Health. Every course it suggests carries the reason it was chosen.

- `src/data/pathways.js` — what a student might be aiming at (engineering, pre-med,
  arts…), which departments serve it, and what a stated college ambition implies for
  course load. Deliberately no admissions predictions.
- `src/data/sequences.js` — the required spine: English every year, the maths ladder,
  two credits of one language, PE, Health, Fine Arts.
- `src/lib/advisor.js` — scores every course against what the student asked for and lays
  the plan out year by year. Fills graduation requirements first, then preferences.
- `src/lib/answers.js` — turns a typed question into an answer built from real data.

What it handles: build a schedule for a major or a college, make it harder or lighter,
cut the homework, lean into STEM or the arts, what the prerequisites for a class are,
what a class unlocks, which class is easiest or most fun, and whether you are on track to
graduate.

### Talking to it like a person

With a language model wired in, the advisor stops pattern matching and starts reasoning:
it holds a back-and-forth, asks what it needs to know, and handles questions nobody
anticipated. The engine above does not go away — it becomes the model's **tools**, which
is what stops it inventing a course that does not exist.

The model runs on Claude (`claude-opus-5-5`). The tools run in the browser, so the
catalog, the reviews and the student's plan never leave the device; the worker only ever
sees the conversation.

What the model can call: `search_courses`, `get_course`, `get_my_plan`, `build_schedule`,
`rank_courses`, `check_prerequisites`. Its system prompt says it knows nothing about this
school except what those return — no course named from memory, no prerequisite or score
stated without a lookup.

#### Turning it on

```bash
cd worker
npm install
npx wrangler login                         # free Cloudflare account, no card
npx wrangler secret put ANTHROPIC_API_KEY   # from console.anthropic.com
npx wrangler deploy
```

Put the URL it prints into `src/lib/advisorConfig.js`, rebuild, push. Left blank, the
advisor falls back to the offline engine and everything still works.

Cloudflare Workers are free (100k requests/day). The Anthropic API is not: Opus 5.5 is
$4 per million input tokens and $20 per million output, so a student asking a dozen
questions costs well under a cent. Set a spend limit in the Anthropic console for a hard
ceiling, or switch `MODEL` in `worker/src/index.ts` to `claude-haiku-5-5` for roughly
forty times cheaper input.

## Product rules baked into the code

These are deliberate, not oversights:

- **No teacher ratings, no teacher names.** Clearpath rates the course and the shape of
  the work, never the person teaching it. There is no field for it anywhere, and the
  review form says so out loud.
- **Anonymous by default.** A review posts as Anonymous unless the student turns on
  "post with my name" for that review.
- **No thin scores.** `MIN_REVIEWS` in `src/lib/metrics.js` is 3. Under that, a class
  shows its catalog description and review text instead of numbers — in the grid, on the
  class page and in Compare. Two opinions is not a pattern.
- **One color language.** Cool means light or good, warm means heavy or watch out.
  `toneFor()` flips the input for the two "benefit" scores, so a high Fun reads cool and
  a low Fun reads hot. Learn it once, read it everywhere.
- **Nothing invented.** The nine courses the catalog lists without publishing a
  description say exactly that on the page.

## What's in here

```
src/
  data/courses.js        <- the Westlake catalog: 306 courses, generated, do not hand-edit
  data/schools.js        <- schools you can add
  data/sampleReviews.js  <- the labelled example reviews behind the demo switch
  lib/metrics.js         <- the four scores, their bands, the color ramp, the tags
  lib/stats.js           <- medians, take-again share, tag counts, how split a class is
  lib/moderation.js      <- why a review can be stopped, shared with the worker
  lib/store.js           <- every read and write goes through here
  components/            <- one file per screen, shared pieces in Bits.jsx
scripts/catalog/         <- how src/data/courses.js gets rebuilt from the school's site
```

### The catalog

`src/data/courses.js` comes from the published
[WHS course catalog](https://whs.eanesisd.net/coursecatalog/courses), pulled October
2026. Every course the school lists is in it with its real prerequisites, credit, grade
range and description. See `scripts/catalog/README.md` to regenerate it.

### Sample reviews

The app ships with **zero** reviews, because a review site that writes its own reviews
is worthless. That also makes it impossible to show anyone, so Profile → **Show sample
reviews** fills 31 classes with clearly labelled examples. Every one carries a Sample
chip, and a banner stays up the whole time it is on. Turn it off before collecting real
reviews.

### Swapping in a real backend

Components never touch data directly. They call `src/lib/store.js`:

```js
getProfile()      saveProfile(p)
getMySchools()    addSchool(id)       setActiveSchool(id)
getCourses()      getCourse(id)
getReviews(id)    getStats(id)        getStatsByCourse()
addReview(input)  deleteReview(id)    subscribe(fn)
```

Replace those function bodies with `fetch()` calls and nothing in `components/` changes.

## Before a demo

Reviews you write while testing stay in localStorage. To clear everything, use
Profile → "Start over on this device", or run in the console:

```js
Object.keys(localStorage).filter(k => k.startsWith('clearpath.')).forEach(k => localStorage.removeItem(k)); location.reload()
```

Clearpath is a student project. It is not affiliated with Eanes ISD or Westlake High
School; the catalog text is the school's, quoted with a link to the source.
