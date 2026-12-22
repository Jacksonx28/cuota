import type { Metadata } from "next";
import Link from "next/link";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlugCircleXmark,
  faMagnifyingGlass,
} from "@fortawesome/free-solid-svg-icons";
import { BillNavigation } from "@/components/BillNavigation";
import { Bill } from "@/components/Bill";
import { Countdown } from "@/components/Countdown";
import { ContributeForm } from "@/components/ContributeForm";
import { CctpPanel } from "@/components/CctpPanel";
import { PoolActions } from "@/components/PoolActions";
import { OrganizerPanel } from "@/components/OrganizerPanel";
import { WithdrawalPanel } from "@/components/WithdrawalPanel";
import { ShareBill } from "@/components/ShareBill";
import { SettlementPanel } from "@/components/SettlementPanel";
import { DEMO_POOL, contributionsOpen, fetchPool, fmtUsdc, poolPhase } from "@/lib/cuota";
import { MyReceipts } from "@/components/TxReceipts";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ c?: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { c } = await searchParams;
  if (id === "demo") {
    const title = "Demo bill: Mama's hospital bill, Ward 4 | Cuota";
    const description =
      "Sample Cuota bill. Anyone with the link can pay their share; the organiser cannot touch the money.";
    return {
      title,
      description,
      openGraph: { type: "website", siteName: "Cuota", title, description, url: "/pool/demo", images: ["/opengraph-image"] },
      twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
    };
  }
  const result = await fetchPool(id, c);
  if (!result.ok) return { title: "Cuota bill" };
  const pool = result.pool;
  const title = `${pool.title} | Cuota`;
  const phase = poolPhase(pool);
  const description =
    phase === "open" || phase === "funded-open"
      ? `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. Anyone with this link can pay their share. The organiser cannot touch the money, and if the target is missed contributors refund automatically via the keeper (an unlocked match on a missed bill needs the organiser to cancel to release the match refund).`
      : phase === "claimed"
        ? `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected and claimed by the beneficiary. Every share is on the receipt.`
        : phase === "claimable"
          ? `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. Deadline passed with the target reached; the beneficiary claim is open.`
          : `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. Contributions are closed and every share refunds to its sender.`;
  const url = `/pool/${id}${c ? `?c=${c}` : ""}`;
  return {
    title,
    description,
    openGraph: { type: "website", siteName: "Cuota", title, description, url, images: ["/opengraph-image"] },
    twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
  };
}

export default async function PoolPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ coverFor?: string; coverName?: string; coverAmount?: string; c?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const cover =
    sp.coverFor && /^G[A-Z2-7]{55}$/.test(sp.coverFor) && sp.coverName
      ? {
          forAddress: sp.coverFor,
          name: sp.coverName.slice(0, 40),
          amount: sp.coverAmount,
        }
      : undefined;

  if (id === "demo") {
    return (
      <div className="wrap">
        <BillNavigation id={id} />
        <div className="pool-layout">
          <div className="pool-col">
            <div className="pool-item-bill">
              <div className="bill-context">
                <span className="eyebrow">ONE BILL. EVERY SHARE COUNTS.</span>
                <Countdown deadline={DEMO_POOL.deadline} />
              </div>
              <Bill pool={DEMO_POOL} />
            </div>
            <div className="pool-item pool-item-share">
              <ShareBill pool={DEMO_POOL} />
            </div>
          </div>
          <div className="pool-col pool-side">
            <div className="pool-item pool-item-action">
              <ContributeForm pool={DEMO_POOL} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  const result = await fetchPool(id, sp.c);

  if (!result.ok) {
    const unreachable = result.reason === "chain-unreachable";
    return (
      <div className="narrow" style={{ paddingTop: 56 }}>
        <div className="state-card" role="status">
          <FontAwesomeIcon
            icon={unreachable ? faPlugCircleXmark : faMagnifyingGlass}
            className="state-icon"
            aria-hidden="true"
          />
          <h2>
            {unreachable
              ? "The chain is not answering"
              : result.reason === "not-configured"
                ? "No live bill to read yet"
                : "No bill with this id"}
          </h2>
          <p>{result.detail}</p>
          <p>
            We would rather show you this than invent numbers. While you wait,
            the demo bill shows exactly how a live bill will look.
          </p>
          <p
            style={{
              marginTop: 20,
              display: "flex",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <Link href="/pool/demo" className="btn btn-primary">
              See the demo bill
            </Link>
            <Link href={`/pool/${id}`} className="btn btn-quiet">
              Try this bill again
            </Link>
          </p>
        </div>
      </div>
    );
  }

  const pool = result.pool;
  return (
    <div className="wrap">
      <BillNavigation id={id} contractTag={pool.contractTag} />
      {pool.legacy && (
        <p className="state-card" role="note" style={{ marginBottom: 18 }}>
          This bill lives on the {pool.contractLabel.toLowerCase()}.
          It keeps its original terms:{" "}
          {pool.supportsExcessRefund
            ? "excess refunds apply."
            : "if the group overfunds, the beneficiary claims the full amount, excess included, and there is no pro-rata excess refund on this bill."}{" "}
          New bills get the current rules. Nothing about this bill was moved
          or changed by the redeploy.
        </p>
      )}
      <div className="pool-layout">
        <div className="pool-col">
          <div className="pool-item-bill">
            <div className="bill-context">
              <span className="eyebrow">BILL #{pool.id} / STELLAR TESTNET{pool.legacy ? " / EARLIER CONTRACT" : ""}</span>
              <Countdown deadline={pool.deadline} />
            </div>
            <Bill pool={pool} />
          </div>
          {contributionsOpen(pool) && (
            <div className="pool-item pool-item-share">
              <ShareBill pool={pool} />
            </div>
          )}
          <div className="pool-item pool-item-actions">
            <PoolActions pool={pool} />
          </div>
          <div className="pool-item pool-item-organiser">
            <OrganizerPanel pool={pool} />
          </div>
          <div className="pool-item pool-item-receipts">
            <MyReceipts pool={pool} />
          </div>
        </div>
        <div className="pool-col pool-side">
          <div className="pool-item pool-item-action">
            {contributionsOpen(pool) ? (
              <ContributeForm pool={pool} cover={pool.supportsCover ? cover : undefined} />
            ) : (
              <SettlementPanel pool={pool} />
            )}
          </div>
          {pool.supportsCctp && contributionsOpen(pool) && (
            <div className="pool-item pool-item-cctp">
              <CctpPanel pool={pool} />
            </div>
          )}
          <div className="pool-item pool-item-withdrawal">
            <WithdrawalPanel pool={pool} />
          </div>
        </div>
      </div>
    </div>
  );
}
