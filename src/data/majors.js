// ---------------------------------------------------------------------------
// The majors a student can aim for in the College section, and which classes
// in a four year plan point toward each one.
//
// `signals` are [pattern, weight] pairs tested against class names. Weights run
// from 1 (helps a little) to 4 (nobody takes this by accident). Classes everyone
// takes, like English I or Algebra I, are left out on purpose, so a plan of
// graduation requirements suggests nothing rather than something random.
//
// `track` groups majors that colleges admit together, for the colleges in
// collegeRates.js that take some majors at a very different rate.
//
// The ids here are the keys of TOP_COLLEGES in colleges.js. Adding a major means
// adding it in scripts/colleges/build.py too, then rebuilding that file.
// ---------------------------------------------------------------------------

const CALC = /\bcalculus\b/i
const AP_PHYSICS = /\bap physics\b/i
const AP_STATS = /\bap statistics\b|\bstats 2\b|onramps statistics/i

export const MAJORS = [
  // ------------------------- engineering and computing -------------------------
  {
    id: 'computer-science',
    label: 'Computer science',
    group: 'Engineering and computing',
    track: 'cs',
    signals: [[/computer science/i, 3], [/cybersecurity/i, 3], [/swift coding/i, 3], [/video game design/i, 2], [/linear algebra/i, 1], [/robotics/i, 1], [AP_STATS, 1], [CALC, 1]],
  },
  {
    id: 'data-science',
    label: 'Data science and statistics',
    group: 'Engineering and computing',
    signals: [[AP_STATS, 3], [/linear algebra/i, 2], [/computer science a\b/i, 2], [/computer science principles/i, 1], [CALC, 1]],
  },
  {
    id: 'mechanical-engineering',
    label: 'Mechanical engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/robotics/i, 3], [/3d cad/i, 3], [/applied engineering/i, 3], [/^engineering$/i, 3], [AP_PHYSICS, 2], [CALC, 1]],
  },
  {
    id: 'aerospace-engineering',
    label: 'Aerospace engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/astronomy/i, 3], [AP_PHYSICS, 2], [/3d cad/i, 2], [/^engineering$/i, 2], [/robotics/i, 1], [/modern physics/i, 1], [CALC, 1]],
  },
  {
    id: 'electrical-engineering',
    label: 'Electrical and computer engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/robotics/i, 2], [AP_PHYSICS, 2], [/computer science (a|ii|iii)\b/i, 2], [/^engineering$/i, 2], [/applied engineering/i, 1], [CALC, 1]],
  },
  {
    id: 'civil-engineering',
    label: 'Civil engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/architecture and interior/i, 2], [/3d cad/i, 2], [/^engineering$/i, 2], [/applied engineering/i, 2], [/environmental/i, 1], [AP_PHYSICS, 1], [CALC, 1]],
  },
  {
    id: 'chemical-engineering',
    label: 'Chemical engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/organic chemistry/i, 3], [/ap chemistry/i, 3], [/^engineering$/i, 2], [AP_PHYSICS, 1], [CALC, 1]],
  },
  {
    id: 'biomedical-engineering',
    label: 'Biomedical engineering',
    group: 'Engineering and computing',
    track: 'engineering',
    signals: [[/biotechnology/i, 3], [/ap biology/i, 2], [/anatomy/i, 2], [/^engineering$/i, 2], [/3d cad/i, 1], [AP_PHYSICS, 1], [CALC, 1]],
  },

  // ------------------------------ science and math ------------------------------
  {
    id: 'biology',
    label: 'Biology (pre-med)',
    group: 'Science and math',
    signals: [[/ap biology/i, 3], [/biotechnology/i, 3], [/anatomy/i, 2], [/ap chemistry/i, 2], [/organic chemistry/i, 2], [/medical terminology/i, 1]],
  },
  {
    id: 'neuroscience',
    label: 'Neuroscience',
    group: 'Science and math',
    signals: [[/ap psychology/i, 2], [/ap biology/i, 2], [/anatomy/i, 2], [/ap chemistry/i, 1]],
  },
  {
    id: 'chemistry',
    label: 'Chemistry',
    group: 'Science and math',
    signals: [[/organic chemistry/i, 4], [/ap chemistry/i, 3], [CALC, 1]],
  },
  {
    id: 'physics',
    label: 'Physics',
    group: 'Science and math',
    signals: [[/modern physics/i, 4], [/astronomy/i, 3], [AP_PHYSICS, 3], [/multivariable/i, 1], [CALC, 1]],
  },
  {
    id: 'mathematics',
    label: 'Mathematics',
    group: 'Science and math',
    signals: [[/linear algebra/i, 4], [/multivariable/i, 4], [/stats 2/i, 2], [CALC, 2], [/ap statistics/i, 1]],
  },
  {
    id: 'environmental-science',
    label: 'Environmental science',
    group: 'Science and math',
    signals: [[/environmental/i, 4], [/earth systems/i, 3], [/outdoor education/i, 2], [/ap biology/i, 1], [/human geography/i, 1]],
  },

  // ----------------------------------- health -----------------------------------
  {
    id: 'nursing',
    label: 'Nursing',
    group: 'Health',
    track: 'nursing',
    signals: [[/health science/i, 3], [/medical terminology/i, 3], [/anatomy/i, 2], [/\bcert\b/i, 2], [/ap biology/i, 1]],
  },
  {
    id: 'public-health',
    label: 'Public health',
    group: 'Health',
    signals: [[/health science/i, 2], [/\bcert\b/i, 2], [/sociology/i, 2], [/food preparation/i, 1], [AP_STATS, 1], [/ap biology/i, 1]],
  },
  {
    id: 'kinesiology',
    label: 'Kinesiology and sports science',
    group: 'Health',
    signals: [[/kinesiology/i, 4], [/athletic training/i, 4], [/anatomy/i, 2], [/personal fitness/i, 1]],
  },

  // ---------------------------------- business ----------------------------------
  {
    id: 'business',
    label: 'Business and management',
    group: 'Business',
    track: 'business',
    signals: [[/business (incubator|accel)/i, 4], [/principles of business/i, 3], [/virtual business/i, 2], [/business communication/i, 2], [/ap business/i, 2], [/business law/i, 1], [/economics/i, 1]],
  },
  {
    id: 'finance',
    label: 'Finance',
    group: 'Business',
    track: 'business',
    signals: [[/ap business with personal finance/i, 3], [/real estate/i, 3], [/accounting/i, 2], [/ap macroeconomics/i, 2], [/ap microeconomics/i, 2], [AP_STATS, 1], [CALC, 1]],
  },
  {
    id: 'accounting',
    label: 'Accounting',
    group: 'Business',
    track: 'business',
    signals: [[/accounting/i, 4], [/personal finance/i, 2], [/principles of business/i, 1]],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    group: 'Business',
    track: 'business',
    signals: [[/social media marketing/i, 4], [/advertising/i, 4], [/video production for social media/i, 2], [/principles of business/i, 1], [/ap psychology/i, 1]],
  },
  {
    id: 'economics',
    label: 'Economics',
    group: 'Business',
    signals: [[/ap macroeconomics/i, 3], [/ap microeconomics/i, 3], [AP_STATS, 1], [CALC, 1]],
  },

  // --------------------------- people, law and media ---------------------------
  {
    id: 'psychology',
    label: 'Psychology',
    group: 'People, law and media',
    signals: [[/psychology/i, 4], [/sociology/i, 2], [/child development/i, 2], [/peer partners/i, 1]],
  },
  {
    id: 'political-science',
    label: 'Political science (pre-law)',
    group: 'People, law and media',
    signals: [[/ap (united states|comparative) government/i, 3], [/business law/i, 3], [/debate/i, 3], [/model united nations/i, 2], [/student council/i, 1], [/ap united states history/i, 1]],
  },
  {
    id: 'international-relations',
    label: 'International relations',
    group: 'People, law and media',
    signals: [[/model united nations/i, 4], [/ap comparative government/i, 3], [/ap human geography/i, 2], [/ap world history/i, 1], [/^ap (spanish|french|chinese)/i, 1]],
  },
  {
    id: 'history',
    label: 'History',
    group: 'People, law and media',
    signals: [[/ap european history/i, 4], [/ap united states history/i, 2], [/ap world history/i, 2], [/ap art history|art historical/i, 1], [/latin/i, 1]],
  },
  {
    id: 'english',
    label: 'English and creative writing',
    group: 'People, law and media',
    signals: [[/creative writing/i, 4], [/fine arts magazine/i, 3], [/ap english literature/i, 3], [/ap language and composition/i, 1], [/journalism/i, 1]],
  },
  {
    id: 'communications',
    label: 'Communications and journalism',
    group: 'People, law and media',
    signals: [[/journalism/i, 3], [/news media/i, 3], [/yearbook/i, 3], [/editorial leadership/i, 3], [/public speaking|speech/i, 2], [/video production/i, 2], [/advertising/i, 1], [/debate/i, 1]],
  },
  {
    id: 'languages',
    label: 'Languages',
    group: 'People, law and media',
    signals: [[/^ap (spanish|french|chinese|latin)/i, 3], [/(spanish|french|chinese|latin).*advanced/i, 4], [/american sign language (iii|iv)/i, 3], [/(spanish|french|chinese|latin) (iii|iv|v)\b/i, 1]],
  },
  {
    id: 'education',
    label: 'Education and teaching',
    group: 'People, law and media',
    signals: [[/teen teaching/i, 4], [/child development/i, 3], [/peer partners/i, 2], [/psychology/i, 1]],
  },

  // ------------------------------- arts and design -------------------------------
  {
    id: 'architecture',
    label: 'Architecture',
    group: 'Arts and design',
    portfolio: true,
    signals: [[/architecture and interior/i, 4], [/3d cad/i, 2], [/ap (drawing|2-d art|3d art)/i, 1], [/dimensional design/i, 1], [AP_PHYSICS, 1], [CALC, 1]],
  },
  {
    id: 'art-design',
    label: 'Art and design',
    group: 'Arts and design',
    portfolio: true,
    signals: [[/ap (drawing|2-d art|3d art)/i, 4], [/^art (ii|iii|iv)\b/i, 3], [/digital graphics/i, 3], [/3d modeling/i, 2], [/fashion design/i, 3], [/^art i\b/i, 1], [/photojournalism/i, 1]],
  },
  {
    id: 'film',
    label: 'Film and TV',
    group: 'Arts and design',
    track: 'film',
    portfolio: true,
    signals: [[/^film \d/i, 4], [/video production/i, 3], [/3d modeling/i, 1], [/technical theatre/i, 1]],
  },
  {
    id: 'music',
    label: 'Music',
    group: 'Arts and design',
    audition: true,
    signals: [[/music theory/i, 4], [/applied music/i, 3], [/(wind|jazz|harp) ensemble/i, 3], [/chamber orchestra|symphony orchestra/i, 3], [/varsity .*chorale/i, 3], [/band|orchestra|treble|tenor\/bass|guitar/i, 2]],
  },
  {
    id: 'theatre',
    label: 'Theatre',
    group: 'Arts and design',
    audition: true,
    signals: [[/theatre arts (iii|iv)/i, 4], [/theatre/i, 3], [/oral interpretation/i, 2]],
  },
]

export const MAJOR_MAP = Object.fromEntries(MAJORS.map((m) => [m.id, m]))

export const MAJOR_GROUPS = [...new Set(MAJORS.map((m) => m.group))]
