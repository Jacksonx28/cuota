import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowRight,
  faArrowUpRightFromSquare,
  faLock,
  faShieldHalved,
  faCoins,
  faHouse,
  faGraduationCap,
  faHeartPulse,
  faPlane,
  faChampagneGlasses,
  faPeopleGroup,
  faCheck,
  faRotateLeft,
  faKey,
} from "@fortawesome/free-solid-svg-icons";
import { MoneyStory } from "@/components/MoneyStory";
import { Reveal } from "@/components/Reveal";

export default function Landing() {
  return (
    <>
      <section className="landing-hero wrap">
        <div className="hero-copy">
          <h1>
            All together.
            <br />
            All accounted <span className="serif-italic">for.</span>
          </h1>
          <p>
            Everyone pays their share.
            <br />
            <strong>Nobody holds the money.</strong>
          </p>
          <p className="hero-description">
            Bring your people together for one bill. Cuota keeps every
            contribution safe in a contract until the right person can claim it.
          </p>
          <div className="hero-actions">
            <Link href="/create" className="btn btn-primary">
              Start a bill <FontAwesomeIcon icon={faArrowRight} />
            </Link>
            <Link href="/pool/demo" className="text-link">
              Explore a demo <FontAwesomeIcon icon={faArrowUpRightFromSquare} />
            </Link>
          </div>
          <div className="hero-fineprint">
            <FontAwesomeIcon icon={faShieldHalved} />
            <span>
              Built on Stellar. Made for people.
              <br />
              <small>Testnet today. No real money.</small>
            </span>
          </div>
        </div>
      </section>
      <MoneyStory />
      <div className="principle-strip">
        <div className="wrap">
          <span>
            <FontAwesomeIcon icon={faLock} /> One fixed beneficiary
          </span>
          <span>
            <FontAwesomeIcon icon={faShieldHalved} /> No organiser custody
          </span>
          <span>
            <FontAwesomeIcon icon={faRotateLeft} /> Missed target? Money back.
          </span>
          <span>
            <FontAwesomeIcon icon={faCoins} /> Zero-XLM claiming
          </span>
        </div>
      </div>
      <div className="wrap">
        <Reveal className="section usecases">
          <div className="section-heading">
            <div>
              <span className="eyebrow">LIFE HAPPENS TOGETHER</span>
              <h2>
                One bill.
                <br />
                Your kind of <em>together.</em>
              </h2>
            </div>
            <p>
              The flatmates. The family chat. The whole team.
              <br />
              Anyone with your link can chip in.
            </p>
          </div>
          <div className="usecase-list">
            {[
              {
                icon: faHouse,
                name: "A place to call home",
                tag: "Shared rent",
              },
              {
                icon: faGraduationCap,
                name: "Their next chapter",
                tag: "School fees",
              },
              {
                icon: faHeartPulse,
                name: "Showing up for someone",
                tag: "Hospital bills",
              },
              {
                icon: faPlane,
                name: "The trip that leaves the chat",
                tag: "Group travel",
              },
              {
                icon: faChampagneGlasses,
                name: "A reason to celebrate",
                tag: "Events & weddings",
              },
              {
                icon: faPeopleGroup,
                name: "Everyone carries a little",
                tag: "Community levies",
              },
            ].map((c, i) => (
              <Link href="/create" key={c.tag} className="usecase-card">
                <span className="usecase-number">0{i + 1}</span>
                <FontAwesomeIcon icon={c.icon} className="usecase-icon" />
                <span>
                  <small>{c.tag}</small>
                  <h3>{c.name}</h3>
                </span>
                <FontAwesomeIcon
                  icon={faArrowRight}
                  className="usecase-arrow"
                />
              </Link>
            ))}
          </div>
        </Reveal>
        <Reveal className="section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">LESS CHASING. MORE CERTAINTY.</span>
              <h2>
                A group effort.
                <br />
                Without the guesswork.
              </h2>
            </div>
            <Link className="text-link" href="/how-it-works">
              Get the full picture <FontAwesomeIcon icon={faArrowRight} />
            </Link>
          </div>
          <div className="feature-grid">
            <article className="feature-card feature-blue">
              <span className="eyebrow">01 / SET IT IN STONE</span>
              <div className="lock-visual" aria-hidden="true">
                <div className="lock-ring" />
                <FontAwesomeIcon icon={faLock} />
                <span>BENEFICIARY LOCKED</span>
              </div>
              <h3>
                The destination
                <br />
                is never up for debate.
              </h3>
              <p>
                The beneficiary is fixed when you create the bill. No edits. No
                redirection. Not even by the organiser.
              </p>
            </article>
            <article className="feature-card">
              <span className="eyebrow">02 / SEE EVERY SHARE</span>
              <div className="mini-ledger" aria-hidden="true">
                <div>
                  <span className="mini-avatar">A</span>
                  <span>Ada chipped in</span>
                  <b>+80</b>
                </div>
                <div>
                  <span className="mini-avatar">T</span>
                  <span>Tunde chipped in</span>
                  <b>+60</b>
                </div>
                <div>
                  <span className="mini-avatar">F</span>
                  <span>Funmi chipped in</span>
                  <b>+45</b>
                </div>
                <span className="ledger-verified">
                  <FontAwesomeIcon icon={faCheck} /> Recorded on Stellar
                </span>
              </div>
              <h3>
                Every contribution.
                <br />
                Out in the open.
              </h3>
              <p>
                Watch the bill fill up, share one link, and check each real
                transaction on Stellar Expert.
              </p>
            </article>
            <article className="feature-card feature-lime">
              <span className="eyebrow">03 / MAKE GENEROSITY GO FURTHER</span>
              <div className="match-visual" aria-hidden="true">
                <span>450</span>
                <b>+150</b>
                <small>GROUP + MATCH = TARGET REACHED</small>
              </div>
              <h3>
                A little momentum.
                <br />A bigger impact.
              </h3>
              <p>
                Add a matching pledge that unlocks when the group reaches a
                threshold. The promise is prefunded.
              </p>
            </article>
          </div>
        </Reveal>
        <Reveal className="outcomes-section">
          <div>
            <span className="eyebrow">THE PROMISE IS IN THE CONTRACT</span>
            <h2>
              One of two endings.
              <br />
              <em>Both accountable.</em>
            </h2>
            <p>
              No pot holder. No awkward follow-ups.
              <br />
              The rules are there before the first contribution.
            </p>
          </div>
          <div className="outcome-options">
            <article>
              <span className="outcome-icon">
                <FontAwesomeIcon icon={faCheck} />
              </span>
              <div>
                <h3>You reach the target.</h3>
                <p>
                  The named beneficiary claims with their wallet and claim code.
                  Cuota sponsors the fee.
                </p>
                <Link href="/pool/demo/claim">
                  See how claiming works <FontAwesomeIcon icon={faArrowRight} />
                </Link>
              </div>
            </article>
            <article>
              <span className="outcome-icon">
                <FontAwesomeIcon icon={faRotateLeft} />
              </span>
              <div>
                <h3>You fall short.</h3>
                <p>
                  After the deadline, anyone can trigger refunds. Each share
                  goes back to the wallet it came from.
                </p>
                <Link href="/how-it-works#faq-title">
                  Understand the safeguards{" "}
                  <FontAwesomeIcon icon={faArrowRight} />
                </Link>
              </div>
            </article>
          </div>
        </Reveal>
        <Reveal className="claim-banner">
          <div className="claim-key" aria-hidden="true">
            <FontAwesomeIcon icon={faKey} />
          </div>
          <div>
            <span className="eyebrow">MADE FOR THE PERSON GETTING PAID</span>
            <h2>
              Receiving shouldn’t
              <br />
              come with homework.
            </h2>
            <p>
              A claim link, a code, and their Stellar wallet. We sponsor account
              setup and the claim fee, so they don’t need to buy XLM first.
            </p>
            <Link href="/pool/demo/claim" className="btn btn-primary">
              Try the claim page <FontAwesomeIcon icon={faArrowRight} />
            </Link>
          </div>
          <div className="zero-fee">
            <strong>0</strong>
            <span>XLM needed to claim</span>
          </div>
        </Reveal>
        <Reveal className="section honest-section">
          <span className="eyebrow">A CLEAR PICTURE, FROM DAY ONE</span>
          <div className="honest-grid">
            <h2>
              Built on trust.
              <br />
              Including the fine print.
            </h2>
            <div>
              <h3>Testnet, for now.</h3>
              <p>
                These are working flows on Stellar testnet. The test USDC-like
                tokens have no cash value and are not Circle USDC.
              </p>
            </div>
            <div>
              <h3>USDC in. USDC out.</h3>
              <p>
                Cuota settles on Stellar. Turning funds into bank money is a
                separate step for the beneficiary. No naira payout is promised.
              </p>
            </div>
          </div>
        </Reveal>
        <Reveal className="closing-cta">
          <span className="eyebrow">YOUR PEOPLE. ONE PURPOSE.</span>
          <h2>
            Let’s put it
            <br />
            <em>together.</em>
          </h2>
          <Link href="/create" className="btn btn-lime">
            Start your first bill <FontAwesomeIcon icon={faArrowRight} />
          </Link>
          <p>No account to create. Just a wallet and a shared goal.</p>
        </Reveal>
      </div>
    </>
  );
}
