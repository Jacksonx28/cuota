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
import { DEMO_POOL, fetchPool, fmtUsdc } from "@/lib/cuota";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  if (id === "demo") {
    return {
      title: "Demo bill: Mama's hospital bill, Ward 4 | Cuota",
      description:
        "Sample Cuota bill. Anyone with the link can pay their share; the organiser cannot touch the money.",
    };
  }
  const result = await fetchPool(id);
  if (!result.ok) return { title: "Cuota bill" };
  const pool = result.pool;
  const title = `${pool.title} | Cuota`;
  const description = `${fmtUsdc(pool.raisedUsdc)} of ${fmtUsdc(pool.targetUsdc)} USDC collected. Anyone with this link can pay their share. The organiser cannot touch the money, and if the target is missed everyone is refunded.`;
  return {
    title,
    description,
    openGraph: { type: "website", siteName: "Cuota", title, description },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function PoolPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ coverFor?: string; coverName?: string; coverAmount?: string }>;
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
          <div>
            <div className="bill-context">
              <span className="eyebrow">ONE BILL. EVERY SHARE COUNTS.</span>
              <Countdown deadline={DEMO_POOL.deadline} />
            </div>
            <Bill pool={DEMO_POOL} />
          </div>
          <div className="pool-side">
            <ContributeForm pool={DEMO_POOL} />
            <ShareBill pool={DEMO_POOL} />
          </div>
        </div>
      </div>
    );
  }

  const result = await fetchPool(id);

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
      <BillNavigation id={id} />
      <div className="pool-layout">
        <div>
          <div className="bill-context">
            <span className="eyebrow">BILL #{pool.id} / STELLAR TESTNET</span>
            <Countdown deadline={pool.deadline} />
          </div>
          <Bill pool={pool} />
        </div>
        <div className="pool-side">
          <ContributeForm pool={pool} cover={cover} />
          <PoolActions pool={pool} />
          <OrganizerPanel pool={pool} />
          <WithdrawalPanel pool={pool} />
          <CctpPanel pool={pool} />
          <ShareBill pool={pool} />
        </div>
      </div>
    </div>
  );
}
