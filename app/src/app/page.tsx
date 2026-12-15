import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPenToSquare,
  faUsers,
  faLock,
  faRotateLeft,
  faKey,
} from "@fortawesome/free-solid-svg-icons";
import { Bill } from "@/components/Bill";
import { DEMO_POOL } from "@/lib/cuota";

export default function Landing() {
  return (
    <div className="wrap">
      <section className="hero">
        <div className="hero-grid">
          <div>
            <h1>
              Everyone pays their share.{" "}
              <span className="held">Nobody holds the money.</span>
            </h1>
            <p className="hero-lede">
              Rent is due, school fees are due, the hospital wants a deposit,
              the trip needs booking, the event levy is open. Cuota lets
              family, friends, classmates, teammates, or any group pool USDC
              toward one named bill, held by a contract on Stellar instead
              of by one person&apos;s account. Anyone with the link can pay
              their share. The money can only go to the beneficiary named
              on the bill, or back to the people who sent it.
            </p>
            <div className="hero-actions">
              <Link href="/create" className="btn btn-primary">
                <FontAwesomeIcon icon={faPenToSquare} aria-hidden="true" />
                Start a bill
              </Link>
              <Link href="/pool/demo" className="btn btn-quiet">
                See a bill up close
              </Link>
            </div>
            <p className="muted" style={{ marginTop: 18, maxWidth: "52ch" }}>
              The bill on this page is a demo with sample names and
              amounts, so you can judge the idea before touching a wallet.
            </p>
          </div>
          <Bill pool={DEMO_POOL} />
        </div>
      </section>

      <section className="section" aria-labelledby="how-heading">
        <h2 id="how-heading">How a Cuota bill works</h2>
        <p className="lede">
          One person writes the bill. Everyone else just pays their line.
        </p>
        <div className="steps">
          <div className="step">
            <FontAwesomeIcon icon={faPenToSquare} className="step-icon" aria-hidden="true" />
            <h3>Name the bill and who gets paid</h3>
            <p>
              The organiser sets the title, the target in USDC, the deadline,
              and the beneficiary&apos;s Stellar address. That address is
              written into the contract at creation and cannot be edited
              afterwards, not even by the organiser.
            </p>
          </div>
          <div className="step">
            <FontAwesomeIcon icon={faUsers} className="step-icon" aria-hidden="true" />
            <h3>Everyone pays their line</h3>
            <p>
              Anyone with the link sends USDC to the escrow and appears on the
              bill by amount, straight from chain events. A friend can also pledge a matching amount
              that unlocks only when the group reaches a threshold, so early
              money pulls more money in.
            </p>
          </div>
          <div className="step">
            <FontAwesomeIcon icon={faLock} className="step-icon" aria-hidden="true" />
            <h3>Target met, beneficiary claims</h3>
            <p>
              When the target is reached, the beneficiary claims with a code
              the organiser handed them. Claiming costs them zero XLM because
              the transaction fee is sponsored. They never need to buy crypto
              first to receive what the group raised.
            </p>
          </div>
        </div>
      </section>

      <section className="refusal" aria-labelledby="refusal-heading">
        <h2 id="refusal-heading">The refusal is the product</h2>
        <p className="refused-line">
          If the target is missed, the contract refuses the payout and{" "}
          <s>sends it to the organiser instead</s> refunds every contributor
          automatically.
        </p>
        <p>
          That one refusal removes the oldest fight in group money: who is
          holding the pot, and where did it go. There is no pot holder. The
          organiser cannot redirect the money, borrow from it, or sit on it.
          Either the named bill gets paid in full, or everyone gets their
          money back without asking.
        </p>
        <p>
          <FontAwesomeIcon icon={faRotateLeft} aria-hidden="true" /> Refunds
          need no claim form and no chase. They return to the exact wallets
          that contributed.
        </p>
      </section>

      <section className="section" aria-labelledby="claim-heading">
        <h2 id="claim-heading">Claiming should not need a crypto lesson</h2>
        <p className="lede">
          The beneficiary might be a landlord, a school bursar, a hospital
          desk, a wedding vendor, or the friend who booked the trip. They get a link and a claim code, type the code, and the USDC
          lands in their Stellar account. The fee is sponsored, so their
          balance can start at zero XLM and still receive.
        </p>
        <p style={{ marginTop: 20 }}>
          <Link href="/pool/demo/claim" className="btn btn-marigold">
            <FontAwesomeIcon icon={faKey} aria-hidden="true" />
            Try the claim page
          </Link>
        </p>
      </section>

      <section className="section" aria-labelledby="honest-heading">
        <h2 id="honest-heading">Where this stands today</h2>
        <div className="steps">
          <div className="note-card">
            <h3>Testnet, honestly</h3>
            <p>
              Cuota runs on Stellar testnet for the Stellar Hacks event.
              Testnet USDC has no cash value. Bills here prove the flow, they
              do not pay real rent yet.
            </p>
          </div>
          <div className="note-card">
            <h3>USDC in, USDC out</h3>
            <p>
              Cuota settles in USDC on Stellar. Turning that into bank money
              is a separate step the beneficiary handles with their own
              off-ramp. Cuota does not promise a naira payout.
            </p>
          </div>
          <div className="note-card">
            <h3>Proof on every line</h3>
            <p>
              Each contribution and settlement links to its transaction on
              Stellar Expert, so anyone in the group can check the bill
              against the chain instead of taking a screenshot on trust.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
