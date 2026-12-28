import Link from "next/link";
import { HowFlow } from "@/components/HowFlow";
import { Reveal } from "@/components/Reveal";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPenToSquare,
  faUsers,
  faHandHoldingHeart,
  faKey,
  faRotateLeft,
  faLock,
  faDoorOpen,
  faHandHoldingHand,
  faBridgeCircleCheck,
  faReceipt,
} from "@fortawesome/free-solid-svg-icons";

const title = "How it works | Cuota";
const description =
  "Group collections for one named bill on Stellar. Immutable beneficiary, conditional matching, zero-XLM claim, refunds to original contributors if the target is missed.";
export const metadata = {
  title,
  description,
  openGraph: { type: "website", siteName: "Cuota", title, description, url: "/how-it-works", images: ["/opengraph-image"] },
  twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
};

const steps = [
  {
    icon: faPenToSquare,
    title: "Name the bill and who gets paid",
    body: "The organiser writes the bill: title, target in USDC, deadline, and the beneficiary's Stellar address. That address is written into the contract at creation and cannot be edited afterwards, not even by the organiser. There is no redirect button, for anyone.",
  },
  {
    icon: faUsers,
    title: "Everyone pays their line",
    body: "Anyone with the link can contribute, family, friends, classmates, teammates, or any group. Contributions land in the contract, never in a person's account, and every line appears on the bill straight from chain events.",
  },
  {
    icon: faHandHoldingHeart,
    title: "Matching, only if the group is serious",
    body: "A matcher can pledge an amount that unlocks only when everyone else reaches a threshold. Hit it and the match counts toward the target automatically. Miss the threshold and the match refunds to the matcher. If the match unlocks but the bill still misses its target, the organiser cancels to release the match refund. No promises, no chasing.",
  },
  {
    icon: faKey,
    title: "Beneficiary claims with a code, at zero XLM",
    body: "When the target is reached, only the named beneficiary can claim, using the claim code the organiser handed them. A leaked code alone cannot steal the money, because the claim also needs the beneficiary's own account signature. If they have no account or no USDC trustline yet, Cuota sponsors the setup and the fee, so claiming costs them zero XLM.",
  },
  {
    icon: faRotateLeft,
    title: "Missed target, money back",
    body: "If the deadline passes below target, the contract refuses the payout. Contributors refund automatically via the keeper, and anyone can also trigger refunds manually; they go back to the exact wallets that contributed. One edge case: an unlocked match on a missed bill needs the organiser to cancel to release the match refund. The organiser never holds the pot, so there is nobody to chase.",
  },
  {
    icon: faDoorOpen,
    title: "Contributors can exit, nobody is trapped",
    body: "A contributor can request to withdraw their exact share. It opens after 48 hours, or sooner if a majority of the other contributors vote to waive the delay. A hostile group cannot trap anyone past 48 hours. If the target is met first, exits void and the money belongs to the beneficiary. The organiser can also cancel a bill before the target is met, which refunds contributors and the matcher via the keeper and pays the organiser nothing.",
  },
  {
    icon: faHandHoldingHand,
    title: "Ask someone to cover your share",
    body: "Tap Ask someone to cover me on the bill and send the link. A friend can pay part or all of your share, and the bill credits your line: your share, covered by them. Plainly: refund and withdrawal rights follow the money, so they stay with the payer. If the target is missed or the bill is cancelled, the refund returns to the payer's wallet, never to the covered person. Covered money counts toward the target and any matching threshold like any contribution.",
  },
  {
    icon: faBridgeCircleCheck,
    title: "Pay from another chain (testnet beta)",
    body: "A bill created in Circle USDC can be paid from Base Sepolia or Solana devnet through Circle CCTP. You burn USDC there with hook data naming the bill, Circle attests, and Cuota's adapter mints and credits your line in one Stellar transaction. If the bill has closed by then, the money returns to your fallback address. No person or server holds it in between. Honest state: deployed and unit-proven, end-to-end testnet burn still pending, small test amounts only.",
  },
  {
    icon: faReceipt,
    title: "Every bill leaves a receipt",
    body: "Your bills are read straight from the contract in My bills, and every finished bill leaves a shareable receipt: who paid, who was covered, what the beneficiary claimed or what came back. Nothing to take on trust, anyone with the link can check the record on Stellar.",
  },
  {
    icon: faLock,
    title: "Honest limits",
    body: "Cuota runs on Stellar testnet today. Testnet USDC has no cash value. Bills settle in USDC on Stellar; turning that into bank money is a separate step the beneficiary handles with their own off-ramp. Cuota does not promise a naira payout.",
  },
];

const faqs = [
  {
    q: "What if the organiser loses the claim code?",
    a: "The code is saved in the organiser's browser and shown again on the bill page when the organiser wallet is connected. If it is truly lost, the organiser can rotate it: issue a fresh code from the bill page. Rotation cannot move money or change the beneficiary, it only replaces the code, and the old code dies immediately.",
  },
  {
    q: "Can the organiser take the money?",
    a: "No. The contract has no admin, redirect, or payee-change function. Money can only go to the named beneficiary on a successful claim, or back to contributors and the matcher on refunds.",
  },
  {
    q: "What happens if the group overfunds?",
    a: "The beneficiary claims exactly the target, never more. Anything above it returns to contributors pro-rata: everyone who funded the bill, including an unlocked matcher and anyone who covered a share, gets back their proportional slice of the excess. Excess refunds open once the beneficiary has claimed or the deadline has passed with the target met, so the final total is known, and anyone can trigger them. Bills created before this rule existed keep their original terms; it protects every new bill.",
  },
  {
    q: "Does the beneficiary need crypto first?",
    a: "No. If they have no Stellar account, Cuota sponsors one at zero XLM with a sponsored USDC trustline. If they have an account without a trustline, the claim page offers a sponsored setup. Either way the fee is sponsored and their XLM balance does not move.",
  },
  {
    q: "If a friend covers my share and the bill refunds, who gets the money?",
    a: "Your friend, the payer. Refunds always return to the exact wallet that sent the money. Your line shows the cover, but you hold no claim on it and cannot pocket the refund. The same rule covers withdrawal exits: only the payer can exit money they paid.",
  },
  {
    q: "Is this real money?",
    a: "Not yet. This is Stellar testnet for the Stellar Hacks event. The flows are real, the tokens have no cash value, and the site says so wherever it matters.",
  },
];

export default function HowItWorks() {
  return (
    <div className="wrap">
      <section className="how-intro">
        <div>
          <span className="eyebrow">THE MONEY FOLLOWS THE RULES</span>
          <h1>
            One shared goal.
            <br />
            <em>Nothing left to trust.</em>
          </h1>
          <p>
            One named bill, one contract, two possible endings. Here’s what
            happens to every share, from the first contribution to the final
            receipt.
          </p>
          <Link href="/create" className="btn btn-primary">
            Start a bill
          </Link>
        </div>

      </section>
      <HowFlow />
      <Reveal className="section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">FROM FIRST SHARE TO FINAL RECEIPT</span>
            <h2>Every step, accounted for.</h2>
          </div>
        </div>
        <div className="steps how-chapters">
          {steps.map((s, i) => (
            <article className="step" key={s.title}>
              <span className="chapter-number">0{i + 1}</span>
              <FontAwesomeIcon
                icon={s.icon}
                className="step-icon"
                aria-hidden="true"
              />
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      </Reveal>
      <Reveal className="section faq-layout">
        <div>
          <span className="eyebrow">GOOD QUESTIONS. STRAIGHT ANSWERS.</span>
          <h2 id="faq-title">
            A little more
            <br />
            peace of mind.
          </h2>
          <p className="lede">The details matter when it’s everyone’s money.</p>
        </div>
        <div className="faq-list">
          {faqs.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </Reveal>
      <Reveal className="closing-cta">
        <span className="eyebrow">YOUR PEOPLE. YOUR PURPOSE.</span>
        <h2>
          Ready when
          <br />
          <em>you are.</em>
        </h2>
        <Link href="/create" className="btn btn-lime">
          Start a bill
        </Link>
        <p>
          Or{" "}
          <Link href="/pool/demo" style={{ color: "inherit" }}>
            explore the demo bill
          </Link>{" "}
          first.
        </p>
      </Reveal>
    </div>
  );
}
