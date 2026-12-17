import { Pool } from "@/lib/cuota";
import { ReceiptStudio } from "./ReceiptStudio";
export function ContributionStatement({pool}:{pool:Pool}) {
  const rows=pool.contributions.map(c=>({name:c.label,amount:c.amount,txHash:c.txHash}));
  if(pool.matching?.unlocked) rows.push({name:`${pool.matching.matcherLabel||"Matching pledge"} · match`,amount:pool.matching.amountUsdc,txHash:undefined});
  return <><p className="statement-note">This statement lists recorded contributions and unlocked matching funds. It is not the current escrow balance. Check bill details and the on-chain record for withdrawals, refunds and settlement.</p><ReceiptStudio data={{title:pool.title,subtitle:"Contribution statement",status:pool.status,demo:!!pool.isDemo,rows}}/></>;
}
