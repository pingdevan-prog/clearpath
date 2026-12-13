import { MIN_REVIEWS } from '../lib/metrics'
import { Icon, ScoreBar, TakeAgainDial } from './Bits'

const CAN_DO = [
  ['Look up any class', 'See how hard it is, how much homework it gives, how fun it is and whether it was worth it. Each one is a score out of 10.', 'search', '#2F7BEA'],
  ['Compare two classes', 'When you only have room for one, put them next to each other.', 'compare', '#E08A1E'],
  ['Plan all four years', 'Drop classes into each grade and watch your credits add up toward graduation.', 'map', '#12A37F'],
  ['Review what you took', 'It takes about a minute: one yes or no question, four sliders, your weekly homework hours and a note if you want to leave one.', 'pen', '#E0457B'],
  ['Ask the advisor', 'An AI that looks through the catalog, the reviews and your plan. Tell it your major or how much homework you can handle. It can get things wrong, so check big decisions with your counselor.', 'sparkle', '#B44FD6'],
]

const RULES = [
  ['Teachers are never rated.', 'You score the class. There is no field for the person teaching it.'],
  ['Your name is your choice.', 'Reviews post without your name unless you choose to sign one.'],
  ['One opinion is not an average.', `Scores stay hidden until a class has ${MIN_REVIEWS} reviews. Until then you see what the school says about it.`],
  ['Review one to read the rest.', 'If you are in high school now, reviews and scores open up once you have reviewed at least one class yourself.'],
]

const CHECKED = [
  { note: 'Start the lab reports early. The tests are fair if you do the practice problems.', ok: true, result: 'Posted' },
  { note: 'lol free gift cards at my site, click here!!', ok: false, result: 'Stopped as spam' },
]

/** What Clearpath is, for someone who has not signed up yet. `children` is the sign-up button. */
export function About({ children }) {
  return (
    <section id="about" aria-labelledby="about-title" className="scroll-mt-4 border-t border-line bg-surface/70">
      <div className="wrap py-14 sm:py-20">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-16">
          <div>
            <h2 id="about-title" className="text-[30px] font-bold leading-tight text-ink sm:text-[36px]">
              About Clearpath
            </h2>
            <div className="mt-4 max-w-[60ch] space-y-4 text-[16px] leading-relaxed text-ink-2">
              <p>
                Picking classes usually means a paragraph in the catalog and whatever a friend
                remembers.
              </p>
              <p>
                Clearpath uses testimonies from current students to show you how each class actually
                is, versus what it says in the course description. That way you can make an educated
                decision about the classes you want to take each year, with no regrets.
              </p>
            </div>
          </div>

          <figure className="card dept-glow p-5 sm:p-6" style={{ '--dept': '#12A37F' }}>
            <figcaption className="mb-5">
              <h3 className="text-[17px] font-bold text-ink">What a reviewed class looks like</h3>
              <p className="mt-0.5 text-[13px] text-muted">Example numbers, not a real class</p>
            </figcaption>
            <TakeAgainDial share={0.88} count={25} size={112} />
            <div className="mt-6 space-y-4">
              <ScoreBar factorKey="difficulty" value={6.8} delay={150} />
              <ScoreBar factorKey="workload" value={4.1} delay={220} />
              <ScoreBar factorKey="fun" value={7.9} delay={290} />
              <ScoreBar factorKey="value" value={8.6} delay={360} />
            </div>
          </figure>
        </div>

        <div className="mt-16 grid gap-8 sm:mt-20 lg:grid-cols-2 lg:items-center lg:gap-16">
          <div>
            <h2 className="text-[24px] font-bold text-ink">AI moderation on every review</h2>
            <p className="mt-3 max-w-[56ch] text-[16px] leading-relaxed text-ink-2">
              Before a review posts, AI reads what was written and looks for spam, jokes, insults
              and teachers' names. Anything suspicious waits for a person to check it. If something
              still slips through, any student can report it.
            </p>
          </div>
          <figure>
            <ul className="space-y-3">
              {CHECKED.map(({ note, ok, result }) => (
                <li key={result} className="card flex items-center gap-4 p-4">
                  <p className={`min-w-0 flex-1 text-[14.5px] leading-relaxed ${ok ? 'text-ink-2' : 'text-muted line-through'}`}>{note}</p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-bold ${
                      ok ? 'bg-good-soft text-good-ink' : 'bg-warn-soft text-warn-ink'
                    }`}
                  >
                    <Icon name={ok ? 'check' : 'x'} size={13} stroke={2.6} />
                    {result}
                  </span>
                </li>
              ))}
            </ul>
            <figcaption className="mt-2.5 text-[13px] text-muted">Examples, not real reviews</figcaption>
          </figure>
        </div>

        <h2 className="mt-16 text-[24px] font-bold text-ink sm:mt-20">What you can do here</h2>
        <ul className="mt-6 grid gap-x-12 gap-y-7 sm:grid-cols-2">
          {CAN_DO.map(([title, body, icon, hue]) => (
            <li key={title} className="flex gap-3.5 sm:last:col-span-2">
              <span
                className="dept-soft dept-ink grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                style={{ '--dept': hue }}
                aria-hidden
              >
                <Icon name={icon} size={20} />
              </span>
              <div className="min-w-0">
                <h3 className="text-[15.5px] font-bold text-ink">{title}</h3>
                <p className="mt-0.5 max-w-[62ch] text-[14.5px] leading-relaxed text-ink-2">{body}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-16 rounded-4xl bg-brand-wash px-5 py-7 sm:mt-20 sm:px-9 sm:py-9">
          <h2 className="text-[24px] font-bold text-ink">The rules it sticks to</h2>
          <dl className="mt-5 grid gap-6 sm:grid-cols-2 sm:gap-x-12 sm:gap-y-7">
            {RULES.map(([title, body]) => (
              <div key={title}>
                <dt className="text-[15.5px] font-bold text-brand-deep">{title}</dt>
                <dd className="mt-1 max-w-[52ch] text-[14.5px] leading-relaxed text-ink-2">{body}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="mx-auto mt-14 w-full max-w-md text-center">
          <h2 className="text-[24px] font-bold text-ink">Ready to pick your classes?</h2>
          <div className="mt-5">{children}</div>
          <p className="mt-8 text-[12.5px] leading-relaxed text-muted">
            Clearpath is not an official site of any high school. School names and logos belong to
            their schools.
          </p>
        </div>
      </div>
    </section>
  )
}
