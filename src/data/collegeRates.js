// ---------------------------------------------------------------------------
// Where a college's one published acceptance rate would mislead a student.
//
// colleges.js holds the overall rate from the US Department of Education. Two
// things change it a lot, and both are here only where a rate has actually been
// published:
//
//   1. Out of state. Every school in Clearpath is in Texas, so a public college
//      that takes 37% of its own residents and 10% of everyone else should say
//      10%, not the 17% in between.
//   2. The major. Some colleges admit straight into a major, and their computer
//      science door is far narrower than their front door.
//
// Keys are College Scorecard ids. Gathered December 2026; check them each fall.
// ---------------------------------------------------------------------------

/** First year admit rate for someone applying from Texas. */
export const RATE_FROM_TEXAS = {
  // Common Data Set 2025-26: 35.9% for Texas residents, about 7.5% for everyone else.
  228778: 0.359, // UT Austin
  // admission.gatech.edu, 2026 admitted profile: 9% outside Georgia, 28% inside.
  139755: 0.09, // Georgia Tech
  // Common Data Set, fall 2025: 9.6% out of state, 37% in state.
  199120: 0.096, // UNC Chapel Hill
  // Cavalier Daily, March 2026: 10% out of state, 22% in state.
  234076: 0.1, // Virginia
  // admit.washington.edu, three year average: 39% outside Washington, 47% inside.
  236948: 0.39, // Washington
  // Flamingo Magazine, May 2025, from Florida State: 19% out of state, 38% in state.
  134097: 0.19, // Florida State
}

/** Admit rate for one group of majors, by `track` in majors.js. */
export const RATE_BY_TRACK = {
  // admissions.illinois.edu/admit-rates, fall 2026; computer science is fall 2025.
  145637: { engineering: 0.233, cs: 0.074, business: 0.225 }, // Illinois
  // admit.washington.edu, three year average for students outside Washington.
  236948: { engineering: 0.37, cs: 0.02 }, // Washington
  // College Transitions, May 2026, from University of California data for fall 2025.
  110635: { engineering: 0.07, cs: 0.06, business: 0.05 }, // Berkeley
  110662: { engineering: 0.07, cs: 0.07, nursing: 0.01 }, // UCLA
  110680: { engineering: 0.19, cs: 0.2, business: 0.21 }, // San Diego
  110705: { engineering: 0.21 }, // Santa Barbara
  110644: { engineering: 0.39, cs: 0.19, business: 0.26 }, // Davis
  110653: { cs: 0.28, business: 0.16, nursing: 0.01 }, // Irvine
  // College Transitions, November 2026.
  243780: { engineering: 0.34 }, // Purdue
  211440: { cs: 0.07 }, // Carnegie Mellon
}

/**
 * Colleges that say a major is harder to get into than the college itself, but
 * publish no rate for it. The estimate drops, and the page says why.
 */
export const HARDER_TRACKS = {
  228778: ['engineering', 'cs', 'business'], // UT Austin
  228723: ['engineering', 'business'], // Texas A&M
  170976: ['business'], // Michigan (Ross)
  163286: ['cs'], // Maryland
  193900: ['business', 'film'], // NYU (Stern, Tisch)
  123961: ['film', 'business'], // USC
  190415: ['business'], // Cornell (Dyson)
  243780: ['cs'], // Purdue
}

/** Texas public colleges take the top 10% of every Texas class automatically, except UT Austin, which takes the top 5%. */
export const UT_AUSTIN = 228778

/**
 * The weighted average that put a student in Westlake's top 10%, out of 100 with
 * 10 points added for AP and 5 for honors. Class of 2026 was "approximately
 * 102.8" in the school's Post Secondary Pathways Report, October 2026.
 */
export const TOP_TEN_PERCENT = { westlake: 102.8 }
