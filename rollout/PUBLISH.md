# Publishing the review privacy fix

Until this goes out, every review on Clearpath can be read by anyone, signed in or
not, with the author's account id in it. One signed review is enough to put a name
on every anonymous review the same account wrote. The fix changes where reviews are
stored, so the rules and the site have to change together, in this order:

1. Publish `rollout/step1.rules`. It allows the new layout *and* keeps the old one
   working, so the site that is live today carries on as if nothing happened.
2. Build and push the new site.
3. Publish `firestore.rules`. It closes the old layout.

Do not skip step 1. Publishing `firestore.rules` while the old site is still live
would hide every review and refuse every post until the new site is up. Pushing the
new site before step 1 would do the same the other way round.

The whole thing takes about fifteen minutes, most of it waiting for GitHub Pages.

## Step 1: transition rules

1. In a terminal, copy the rules:

   ```bash
   pbcopy < ~/Downloads/clearpath/rollout/step1.rules
   ```

2. Open [console.firebase.google.com](https://console.firebase.google.com), project
   **clearpath-96f1c** → **Firestore Database** → **Rules**.
3. Select everything in the editor, delete it, paste, and click **Publish**.
   The first lines should read `// STEP 1 OF 2. TRANSITION RULES.`
4. Check: the live site still loads and shows reviews exactly as before.

## Step 2: the new site

```bash
cd ~/Downloads/clearpath && npm run build:share
```

Commit and push as usual. `docs/index.html` is what GitHub Pages serves.

Then:

1. Open [pingdevan-prog.github.io/clearpath](https://pingdevan-prog.github.io/clearpath/)
   and hard reload until the new build is there. Pages can take a few minutes, and
   browsers may hold the old copy for up to ten.
2. Sign in. If you wrote the review that exists today, it moves over by itself; the
   You tab should still show it.
3. Check from a terminal, signed out. The old collection should now be empty, and
   the new page should hold the review with no account id in it:

   ```bash
   curl -s "https://firestore.googleapis.com/v1/projects/clearpath-96f1c/databases/(default)/documents/reviews" | head -c 300
   ```

   ```bash
   curl -s "https://firestore.googleapis.com/v1/projects/clearpath-96f1c/databases/(default)/documents/reviewPages" | head -c 1500
   ```

   The first prints `{}` once the old review has moved. If the review was someone
   else's, it stays there until its author next signs in, and that is fine: go on to
   step 3, which keeps it stored but hidden until then.

## Step 3: final rules

```bash
pbcopy < ~/Downloads/clearpath/firestore.rules
```

Same place in the console. Replace everything, paste, **Publish**. The first lines
should read `rules_version = '2';` and there should be no `STEP 1` anywhere.

Check, signed out:

```bash
curl -s -o /dev/null -w "%{http_code}\n" "https://firestore.googleapis.com/v1/projects/clearpath-96f1c/databases/(default)/documents/reviews"
```

That should print `403`: nobody can list the old collection any more. The site
should still show reviews, and posting, editing and deleting should still work.

Any tab left open from before step 2 cannot post after this; reloading fixes it.

## If something goes wrong

- **The new site shows no reviews, and posts vanish.** The live rules do not know the
  new layout. Publish `rollout/step1.rules` (or `firestore.rules`, once the new site
  is live).
- **To back out entirely:** publish `rollout/step1.rules`, then revert the commit
  and push. Step 1 serves both versions of the site, so this is safe at any point.
  Reviews posted on the new site stay stored, but the old site cannot show them.

## What is still true after this

- Someone who is watching the site at the moment you post sees a new review appear,
  and Firestore lets anyone read a page as it was up to an hour earlier. So for about
  an hour, reviews posted in one sitting can be guessed at by someone looking for
  exactly that. After that nothing ties them together.
- The project owner can open every `myReviews/{uid}` list in the console, so the
  owner can always tell who wrote what. The You tab says so.
- The grade and school year a student adds to a review show on it, signed or not.

After step 3, `rollout/` can be deleted.
