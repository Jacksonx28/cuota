"use client";
import { useMemo, useState } from "react";
import { CuotaMark } from "./Logo";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faCopy, faDownload, faSliders } from "@fortawesome/free-solid-svg-icons";
import { ReceiptData, ReceiptMask, formatReceiptDateTime, receiptPng, receiptSvg, receiptText, shareableReceipt } from "@/lib/receipt";

export function ReceiptStudio({data,compact=false}:{data:ReceiptData;compact?:boolean}) {
  const [masks,setMasks]=useState<ReceiptMask[]>(()=>data.rows.map(()=>({name:false,amount:false})));
  const [names,setNames]=useState<string[]>(()=>data.rows.map(row=>row.name));
  const [note,setNote]=useState(""),[busy,setBusy]=useState(false);
  const [generatedAt,setGeneratedAt]=useState(data.generatedAt);
  const shared=useMemo(()=>shareableReceipt({...data,generatedAt},masks,names),[data,generatedAt,masks,names]);
  const all=(key:"name"|"amount",value:boolean)=>setMasks(data.rows.map((_,i)=>({...masks[i],name:masks[i]?.name||false,amount:masks[i]?.amount||false,[key]:value})));
  const one=(i:number,key:"name"|"amount",value:boolean)=>setMasks(data.rows.map((_,j)=>({name:masks[j]?.name||false,amount:masks[j]?.amount||false,...(i===j?{[key]:value}:{})})));
  async function action(kind:"copy"|"image"|"png"|"svg") {
    setBusy(true);setNote("");
    const fresh=formatReceiptDateTime(new Date());setGeneratedAt(fresh);
    const shared=shareableReceipt({...data,generatedAt:fresh},masks,names);
    try {
      if(kind==="copy"){await navigator.clipboard.writeText(receiptText(shared));setNote("Receipt text copied with your visibility choices.");}
      else if(kind==="image"){
        if(!window.ClipboardItem||!navigator.clipboard?.write)throw new Error("Copy image is unavailable here. Download PNG or copy the text instead.");
        // Start clipboard write during the user gesture, including on Safari.
        await navigator.clipboard.write([new ClipboardItem({"image/png":receiptPng(shared)})]);setNote("Receipt image copied. Paste it into a chat.");
      }else{
        const blob=kind==="svg"?new Blob([receiptSvg(shared)],{type:"image/svg+xml;charset=utf-8"}):await receiptPng(shared);
        const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=`cuota-${data.demo?"sample-":""}receipt.${kind}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);setNote("Receipt downloaded with your visibility choices.");
      }
    }catch(e){setNote(e instanceof Error?e.message:"Could not export. Try downloading the receipt instead.");}finally{setBusy(false);}
  }
  return <section className={`receipt-studio ${compact?"receipt-compact":""}`} aria-label="Shareable Cuota receipt">
    <div className="receipt-artboard"><article className="share-receipt">
      <header><span className="receipt-wordmark"><CuotaMark size={34}/>Cuota</span><span>{data.demo?"SAMPLE":"TESTNET"}<br/>RECEIPT</span></header>
      <div className="receipt-purpose"><span className="eyebrow">{shared.subtitle}</span><h2>{shared.title}</h2><div className="receipt-big-amount">{shared.total}<small>TEST USDC</small></div><span className="receipt-status"><FontAwesomeIcon icon={faCheck}/>{shared.status}</span>{shared.dates.length>0&&<dl className="receipt-dates">{shared.dates.map(d=><div key={d.label}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}</dl>}</div>
      <div className="receipt-perforation"/>
      <div className="receipt-table"><div className="receipt-table-head"><span>CONTRIBUTOR</span><span>USDC</span></div>{shared.rows.length?shared.rows.map((row,i)=><div className="receipt-line" key={i}><span>{row.name}{row.at&&<small className="receipt-row-time">{row.at}</small>}</span><strong>{row.amount}</strong></div>):<p>No contributions recorded yet.</p>}</div>
      <footer><strong>Every share has a purpose.</strong><p>{data.demo?"Illustrative sample. No transaction occurred.":"Stellar testnet. Tokens have no cash value."}</p>{shared.transaction&&<p className="receipt-hash">TX {shared.transaction}</p>}{shared.masked&&<p>Selected details hidden in this copy.</p>}</footer>
    </article><span className="receipt-artboard-caption">TOGETHER, ACCOUNTED FOR.</span></div>
    <div className="receipt-tools">
      <span className="eyebrow"><FontAwesomeIcon icon={faSliders}/> MAKE IT YOURS</span><h3>A receipt worth keeping.</h3><p>Share the moment. Choose which details come along.</p>
      <fieldset className="receipt-global-masks"><legend>Hide in the shared receipt</legend><label><input type="checkbox" checked={data.rows.length>0&&data.rows.every((_,i)=>masks[i]?.name)} onChange={e=>all("name",e.target.checked)}/>All names</label><label><input type="checkbox" checked={data.rows.length>0&&data.rows.every((_,i)=>masks[i]?.amount)} onChange={e=>all("amount",e.target.checked)}/>All amounts</label></fieldset>
      <details className="receipt-row-settings" open={compact||undefined}><summary>Choose details for each contributor <span>{data.rows.length}</span></summary><p className="hint">Names are labels for this copy, not verified identities. Wallet labels come from the bill. Edits stay in this view.</p>{data.rows.map((row,i)=><fieldset key={i}><legend>Contributor {i+1}</legend><label className="receipt-name-label">Display name<input type="text" aria-label={`Display name for contributor ${i+1}`} maxLength={70} value={names[i]??row.name} onChange={e=>setNames(data.rows.map((r,j)=>j===i?e.target.value:names[j]??r.name))}/></label><div><label><input type="checkbox" checked={masks[i]?.name||false} onChange={e=>one(i,"name",e.target.checked)}/>Hide name</label><label><input type="checkbox" checked={masks[i]?.amount||false} onChange={e=>one(i,"amount",e.target.checked)}/>Hide amount</label></div></fieldset>)}</details>
      <p className="receipt-privacy-note">Hidden details become <strong>****</strong> and that row's time is dropped. Hiding any amount also hides the total. These choices apply to the shared copy; public blockchain records remain visible.</p>
      <div className="receipt-export-buttons"><button className="btn btn-primary" disabled={busy} onClick={()=>action("png")}><FontAwesomeIcon icon={faDownload}/>Download PNG</button><button className="btn btn-quiet" disabled={busy} onClick={()=>action("image")}><FontAwesomeIcon icon={faCopy}/>Copy image</button><button className="btn btn-quiet" disabled={busy} onClick={()=>action("copy")}>Copy text</button><button className="btn btn-quiet" disabled={busy} onClick={()=>action("svg")}>Download SVG</button></div><p role="status" className="receipt-export-status">{busy?"Preparing your receipt…":note}</p>
    </div>
  </section>;
}
