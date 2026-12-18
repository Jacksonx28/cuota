export type ReceiptRow = { name: string; amount: number; txHash?: string; at?: string };
export type ReceiptMask = { name: boolean; amount: boolean };
export type ReceiptDate = { label: string; value: string };
export type ReceiptData = {
  title: string;
  subtitle: string;
  status: string;
  demo: boolean;
  /** Pool timeline, preformatted with formatReceiptDateTime (WAT). */
  dates?: ReceiptDate[];
  /** When this receipt copy was generated, preformatted (WAT). */
  generatedAt?: string;
  rows: ReceiptRow[];
};
export type SharedReceipt = Omit<ReceiptData, "rows" | "dates" | "generatedAt"> & {
  rows: { name: string; amount: string; at?: string }[];
  dates: ReceiptDate[];
  total: string;
  transaction?: string;
  masked: boolean;
};
export const formatReceiptAmount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 7 });

/**
 * Every receipt date is shown in Africa/Lagos time and labelled WAT, so a
 * shared screenshot reads the same wherever it lands:
 * "Fri 18 Dec 2026, 17:00 WAT". Numbers are unix seconds (chain values);
 * strings are ISO timestamps (event ledgerClosedAt).
 */
export function formatReceiptDateTime(input: Date | string | number): string {
  const d =
    input instanceof Date ? input : new Date(typeof input === "number" ? input * 1000 : input);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} WAT`;
}

// Exports consume ONLY this allowlisted projection, never the source data.
export function shareableReceipt(data: ReceiptData, masks: ReceiptMask[], names: string[] = []): SharedReceipt {
  const hiddenAmount=data.rows.some((_,i)=>masks[i]?.amount);
  const masked=data.rows.some((_,i)=>masks[i]?.name||masks[i]?.amount);
  return {
    title:data.title, subtitle:data.subtitle, status:data.status, demo:data.demo,
    dates:[
      ...(data.dates??[]).filter(d=>d.value),
      ...(data.generatedAt?[{label:"Receipt generated",value:data.generatedAt}]:[]),
    ],
    rows:data.rows.map((row,i)=>{
      const rowMasked=!!(masks[i]?.name||masks[i]?.amount);
      return {
        name:masks[i]?.name?"****":(names[i]?.trim()||row.name),
        amount:masks[i]?.amount?"****":formatReceiptAmount(row.amount),
        // A masked row drops its time too: time plus the public chain
        // record would point straight back at the hidden detail.
        at:rowMasked?undefined:row.at,
      };
    }),
    total:hiddenAmount?"****":formatReceiptAmount(data.rows.reduce((n,r)=>n+r.amount,0)),
    // Even an amount-only mask suppresses the transaction, which would reveal it.
    transaction:!masked&&data.rows.length===1?data.rows[0].txHash:undefined,
    masked,
  };
}
export function receiptText(r:SharedReceipt) {
  return ["CUOTA",r.demo?"SAMPLE · NOT A TRANSACTION":"STELLAR TESTNET · NO CASH VALUE",r.subtitle,r.title,r.status,...r.dates.map(d=>`${d.label}: ${d.value}`),...r.rows.map(x=>`${x.name}${x.at?` (${x.at})`:""}: ${x.amount} USDC`),`Total: ${r.total} USDC`,r.transaction?`Transaction: ${r.transaction}`:"",r.masked?"Selected details hidden in this shared copy. Blockchain records remain public.":"","Every share has a purpose."].filter(Boolean).join("\n");
}
const escapeXml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]!));
const wrap=(text:string,length:number)=>{
  const lines:string[]=[];let line="";
  for(const word of text.split(/\s+/)){if((line+" "+word).length>length&&line){lines.push(line);line="";} if(word.length>length){if(line){lines.push(line);line="";}for(let i=0;i<word.length;i+=length)lines.push(word.slice(i,i+length));}else line+=(line?" ":"")+word;}
  if(line)lines.push(line);return lines;
};
export function receiptSvg(r:SharedReceipt) {
  const title=wrap(r.title,30), prepared=r.rows.map(row=>({...row,lines:wrap(row.name,29)}));
  // Timeline block sits between the title and the big total, so the dates
  // are part of the ticket face, not a footer afterthought.
  const datesTop=232+title.length*43;
  const totalY=r.dates.length?datesTop+(r.dates.length-1)*27+66:260+title.length*43;
  const statusY=totalY+32, perfY=statusY+29, headY=perfY+26;
  const body=prepared.reduce((n,row)=>n+Math.max(64,row.lines.length*25+24+(row.at?26:0)),0);
  const txLines=r.transaction?wrap(r.transaction,54):[];
  const height=headY+body+185+txLines.length*19;
  const t=(x:number,y:number,s:string,size=20,fill="#283453",extra="")=>`<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(s)}</text>`;
  const dates=r.dates.map((d,i)=>t(90,datesTop+i*27,d.label.toUpperCase(),12,"#5c6681",'letter-spacing="1"')+t(630,datesTop+i*27,d.value,16,"#283453",'text-anchor="end"')).join("");
  let y=headY;
  const rows=prepared.map(row=>{const h=Math.max(64,row.lines.length*25+24+(row.at?26:0));const out=row.lines.map((line,i)=>t(90,y+30+i*25,line,20)).join("")+(row.at?t(90,y+32+row.lines.length*25,row.at,14,"#5c6681"):"")+t(630,y+30,row.amount,22,"#172850",'text-anchor="end" font-weight="600"')+`<path d="M90 ${y+h-10}H630" stroke="#e5e7eb"/>`;y+=h;return out;}).join("");
  const teeth=Array.from({length:32},(_,i)=>`${670-i*20},${height-56} ${660-i*20},${height-68}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="${height}" viewBox="0 0 720 ${height}"><rect width="720" height="${height}" rx="24" fill="#162b68"/><path d="M40 32H680V${height-68}L${teeth} 40,${height-68}Z" fill="#fffdf7"/><g transform="translate(85 73) scale(.7)"><path d="M34.93 4.15 A28 28 0 0 1 59.85 29.07 L47.42 30.38 A15.5 15.5 0 0 0 33.62 16.58 Z" fill="#A9D966"/><path d="M59.17 38.77 A28 28 0 0 1 33.95 59.93 L33.08 47.46 A15.5 15.5 0 0 0 47.04 35.75 Z M30.05 59.93 A28 28 0 0 1 4.07 33.95 L16.54 33.08 A15.5 15.5 0 0 0 30.92 47.46 Z M4.07 30.05 A28 28 0 0 1 30.05 4.07 L30.92 16.54 A15.5 15.5 0 0 0 16.54 30.92 Z" fill="#294fdb"/></g>${t(140,109,"Cuota",36,"#294fdb",'font-weight="700"')}${t(630,102,r.demo?"SAMPLE RECEIPT":"TESTNET RECEIPT",13,"#5c6681",'text-anchor="end" letter-spacing="1"')}<path d="M90 143H630" stroke="#b7c1d7" stroke-dasharray="5 6"/>${t(90,185,r.subtitle.toUpperCase(),14,"#5c6681",'letter-spacing="1.6"')}${title.map((line,i)=>t(90,235+i*43,line,35,"#172850",'font-weight="700"')).join("")}${dates}${t(90,totalY,r.total,Math.min(64,540/Math.max(1,r.total.length)/.65),"#294fdb",'font-weight="700"')}${t(90,statusY,"TEST USDC · "+r.status.toUpperCase(),13,"#5c6681",'letter-spacing="1"')}<path d="M40 ${perfY}H680" stroke="#b7c1d7" stroke-dasharray="7 6"/><circle cx="40" cy="${perfY}" r="13" fill="#162b68"/><circle cx="680" cy="${perfY}" r="13" fill="#162b68"/>${t(90,headY+2,"CONTRIBUTOR",12,"#5c6681",'letter-spacing="1"')}${t(630,headY+2,"USDC",12,"#5c6681",'text-anchor="end"')}${rows}${t(90,y+25,r.demo?"Illustrative sample. No transaction occurred.":"Stellar testnet. Tokens have no cash value.",17)}${t(90,y+57,r.masked?"Selected details hidden. Blockchain records remain public.":"Every share has a purpose. Thank you for showing up.",16,"#5c6681")}${txLines.map((line,i)=>t(90,y+87+i*19,line,13,"#5c6681")).join("")}${t(360,height-23,"TOGETHER, ACCOUNTED FOR.",12,"#ffffff",'text-anchor="middle" letter-spacing="2"')}</svg>`;
}
export async function receiptPng(r:SharedReceipt):Promise<Blob> {
  if(r.rows.length>80)throw new Error("This statement is long. Use Download SVG for all rows.");
  const blob=new Blob([receiptSvg(r)],{type:"image/svg+xml;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement("canvas");canvas.width=image.naturalWidth*2;canvas.height=image.naturalHeight*2;
    const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Image export is unavailable in this browser. Use Download SVG.");ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Could not create the image. Use Download SVG.")),"image/png"));
  }finally{URL.revokeObjectURL(url);}
}
