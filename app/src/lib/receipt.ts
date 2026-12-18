export type ReceiptRow = { name: string; amount: number; txHash?: string };
export type ReceiptMask = { name: boolean; amount: boolean };
export type ReceiptData = { title: string; subtitle: string; status: string; demo: boolean; date?: string; rows: ReceiptRow[] };
export type SharedReceipt = Omit<ReceiptData, "rows"> & { rows: { name: string; amount: string }[]; total: string; transaction?: string; masked: boolean };
export const formatReceiptAmount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 7 });

// Exports consume ONLY this allowlisted projection, never the source data.
export function shareableReceipt(data: ReceiptData, masks: ReceiptMask[], names: string[] = []): SharedReceipt {
  const hiddenAmount=data.rows.some((_,i)=>masks[i]?.amount);
  const masked=data.rows.some((_,i)=>masks[i]?.name||masks[i]?.amount);
  return {
    title:data.title, subtitle:data.subtitle, status:data.status, demo:data.demo, date:data.date,
    rows:data.rows.map((row,i)=>({name:masks[i]?.name?"****":(names[i]?.trim()||row.name),amount:masks[i]?.amount?"****":formatReceiptAmount(row.amount)})),
    total:hiddenAmount?"****":formatReceiptAmount(data.rows.reduce((n,r)=>n+r.amount,0)),
    // Even an amount-only mask suppresses the transaction, which would reveal it.
    transaction:!masked&&data.rows.length===1?data.rows[0].txHash:undefined,
    masked,
  };
}
export function receiptText(r:SharedReceipt) {
  return ["CUOTA",r.demo?"SAMPLE · NOT A TRANSACTION":"STELLAR TESTNET · NO CASH VALUE",r.subtitle,r.title,r.status,...r.rows.map(x=>`${x.name}: ${x.amount} USDC`),`Total: ${r.total} USDC`,r.date||"",r.transaction?`Transaction: ${r.transaction}`:"",r.masked?"Selected details hidden in this shared copy. Blockchain records remain public.":"","Every share has a purpose."].filter(Boolean).join("\n");
}
const escapeXml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"").replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]!));
const wrap=(text:string,length:number)=>{
  const lines:string[]=[];let line="";
  for(const word of text.split(/\s+/)){if((line+" "+word).length>length&&line){lines.push(line);line="";} if(word.length>length){if(line){lines.push(line);line="";}for(let i=0;i<word.length;i+=length)lines.push(word.slice(i,i+length));}else line+=(line?" ":"")+word;}
  if(line)lines.push(line);return lines;
};
export function receiptSvg(r:SharedReceipt) {
  const title=wrap(r.title,30), prepared=r.rows.map(row=>({...row,lines:wrap(row.name,29)}));
  const top=345+title.length*43, body=prepared.reduce((n,row)=>n+Math.max(64,row.lines.length*25+24),0), height=top+body+240;
  const t=(x:number,y:number,s:string,size=20,fill="#283453",extra="")=>`<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="${size}" fill="${fill}" ${extra}>${escapeXml(s)}</text>`;
  let y=top;
  const rows=prepared.map(row=>{const h=Math.max(64,row.lines.length*25+24);const out=row.lines.map((line,i)=>t(90,y+30+i*25,line,20)).join("")+t(630,y+30,row.amount,22,"#172850",'text-anchor="end" font-weight="600"')+`<path d="M90 ${y+h-10}H630" stroke="#e5e7eb"/>`;y+=h;return out;}).join("");
  const teeth=Array.from({length:32},(_,i)=>`${670-i*20},${height-56} ${660-i*20},${height-68}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="${height}" viewBox="0 0 720 ${height}"><rect width="720" height="${height}" rx="24" fill="#162b68"/><path d="M40 32H680V${height-68}L${teeth} 40,${height-68}Z" fill="#fffdf7"/><g transform="translate(85 73) scale(.7)"><path d="M34.93 4.15 A28 28 0 0 1 59.85 29.07 L47.42 30.38 A15.5 15.5 0 0 0 33.62 16.58 Z" fill="#A9D966"/><path d="M59.17 38.77 A28 28 0 0 1 33.95 59.93 L33.08 47.46 A15.5 15.5 0 0 0 47.04 35.75 Z M30.05 59.93 A28 28 0 0 1 4.07 33.95 L16.54 33.08 A15.5 15.5 0 0 0 30.92 47.46 Z M4.07 30.05 A28 28 0 0 1 30.05 4.07 L30.92 16.54 A15.5 15.5 0 0 0 16.54 30.92 Z" fill="#294fdb"/></g>${t(140,109,"Cuota",36,"#294fdb",'font-weight="700"')}${t(630,102,r.demo?"SAMPLE RECEIPT":"TESTNET RECEIPT",13,"#5c6681",'text-anchor="end" letter-spacing="1"')}<path d="M90 143H630" stroke="#b7c1d7" stroke-dasharray="5 6"/>${t(90,185,r.subtitle.toUpperCase(),14,"#5c6681",'letter-spacing="1.6"')}${title.map((line,i)=>t(90,235+i*43,line,35,"#172850",'font-weight="700"')).join("")}${t(90,top-85,r.total,Math.min(64,540/Math.max(1,r.total.length)/.65),"#294fdb",'font-weight="700"')}${t(90,top-53,"TEST USDC · "+r.status.toUpperCase(),13,"#5c6681",'letter-spacing="1"')}<path d="M40 ${top-24}H680" stroke="#b7c1d7" stroke-dasharray="7 6"/><circle cx="40" cy="${top-24}" r="13" fill="#162b68"/><circle cx="680" cy="${top-24}" r="13" fill="#162b68"/>${t(90,top+2,"CONTRIBUTOR",12,"#5c6681",'letter-spacing="1"')}${t(630,top+2,"USDC",12,"#5c6681",'text-anchor="end"')}${rows}${t(90,y+25,r.demo?"Illustrative sample. No transaction occurred.":"Stellar testnet. Tokens have no cash value.",17)}${t(90,y+57,r.masked?"Selected details hidden. Blockchain records remain public.":"Every share has a purpose. Thank you for showing up.",16,"#5c6681")}${r.transaction?wrap(r.transaction,54).map((line,i)=>t(90,y+87+i*19,line,13,"#5c6681")).join(""):""}${t(90,y+145,r.date||"",14,"#5c6681")}${t(360,height-23,"TOGETHER, ACCOUNTED FOR.",12,"#ffffff",'text-anchor="middle" letter-spacing="2"')}</svg>`;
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
