"use client";
import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFileInvoice, faUsers, faLock, faHospital, faRotateLeft, faPlus } from "@fortawesome/free-solid-svg-icons";
const captions=[
  ["Give the money a purpose.","Set the target, deadline and beneficiary. The destination is fixed before anyone pays."],
  ["Every share takes the same route.","Contributions go straight into the contract. A prefunded match joins only when its threshold is reached."],
  ["The rules hold the collection.","The organiser never holds the money. Only the named beneficiary can claim after the target is met."],
  ["A clear ending, either way.","Reach the target and the beneficiary claims. Miss the deadline and anyone can trigger refunds to the original wallets."],
];
export function HowFlow(){
  const root=useRef<HTMLDivElement>(null),[step,setStep]=useState(0),[refund,setRefund]=useState(false);
  const [progress,setProgress]=useState(0);
  useEffect(()=>{
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");let raf=0;
    const update=()=>{raf=0;if(reduced.matches)return;const r=root.current!.getBoundingClientRect();const p=Math.min(1,Math.max(0,(innerHeight*.8-r.top)/(r.height*.8)));setProgress(p);setStep(Math.min(3,Math.floor(p*4)));};
    const scroll=()=>{if(!raf)raf=requestAnimationFrame(update);};
    window.addEventListener("scroll",scroll,{passive:true});window.addEventListener("resize",scroll);update();
    return()=>{window.removeEventListener("scroll",scroll);window.removeEventListener("resize",scroll);cancelAnimationFrame(raf);};
  },[]);
  return <div ref={root} className="flow-workshop">
    <div className="flow-workshop-head"><span className="eyebrow">FOLLOW THE MONEY</span><span>SCROLL OR PICK A STEP</span></div>
    <div className="flow-map" data-step={step}>
      <svg viewBox="0 0 600 600" preserveAspectRatio="none" aria-hidden="true" className="flow-routes"><defs><linearGradient id="flow-ink" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#294fdb"/><stop offset="1" stopColor="#94bb5b"/></linearGradient></defs>{["M300 85 C300 135 145 135 145 205","M300 85 C300 135 455 135 455 205","M145 250 C145 310 300 280 300 350","M455 250 C455 310 300 280 300 350","M300 410 C300 470 145 440 145 515","M300 410 C300 470 455 440 455 515"].map((d,i)=><g key={d}><path d={d} fill="none" stroke="#d3d8e2" strokeWidth="2" strokeDasharray="5 7"/><path d={d} fill="none" stroke={i===5&&refund?"#294fdb":"url(#flow-ink)"} strokeWidth="4" pathLength="1" strokeDasharray="1" strokeDashoffset={1-Math.min(1,Math.max(0,progress*3-Math.floor(i/2)))} opacity={i===4&&refund||i===5&&!refund?.24:1}/></g>)}</svg>
      <button className={`flow-node flow-bill ${step===0?"is-active":""}`} onClick={()=>{setStep(0);setProgress(.18);}}><span className="flow-node-icon"><FontAwesomeIcon icon={faFileInvoice}/></span><span><small>01 / THE PURPOSE</small><strong>One shared bill</strong></span><i>600 USDC</i></button>
      <button className={`flow-node flow-people ${step===1?"is-active":""}`} onClick={()=>{setStep(1);setProgress(.5);}}><span className="flow-node-icon"><FontAwesomeIcon icon={faUsers}/></span><strong>Your people</strong><small>450 USDC together</small><span className="flow-avatars" aria-hidden="true"><b>A</b><b>T</b><b>F</b></span></button>
      <button className={`flow-node flow-match ${step===1?"is-active":""}`} onClick={()=>{setStep(1);setProgress(.5);}}><span className="flow-node-icon"><FontAwesomeIcon icon={faPlus}/></span><strong>A little extra</strong><small>150 USDC match</small><span className="flow-match-tag">THRESHOLD MET</span></button>
      <button className={`flow-node flow-safe ${step===2?"is-active":""}`} onClick={()=>{setStep(2);setProgress(.73);}}><span className="flow-safe-dial"><FontAwesomeIcon icon={faLock}/></span><span><small>02 / HELD BY THE RULES</small><strong>The Cuota contract</strong><small>No organiser custody</small></span></button>
      <button className={`flow-node flow-paid ${step===3&&!refund?"is-active":""}`} onClick={()=>{setStep(3);setRefund(false);setProgress(1);}} aria-pressed={step===3&&!refund}><span className="flow-node-icon"><FontAwesomeIcon icon={faHospital}/></span><small>TARGET REACHED</small><strong>Beneficiary claims</strong></button>
      <button className={`flow-node flow-return ${step===3&&refund?"is-active":""}`} onClick={()=>{setStep(3);setRefund(true);setProgress(1);}} aria-pressed={step===3&&refund}><span className="flow-node-icon"><FontAwesomeIcon icon={faRotateLeft}/></span><small>TARGET MISSED</small><strong>Trigger refunds</strong></button>
    </div>
    <div className="flow-explanation"><span className="flow-step-badge">0{step+1}</span><div><h3>{captions[step][0]}</h3><p>{captions[step][1]}</p></div></div>
    <nav className="flow-step-buttons" aria-label="Flowchart steps">{["The bill","The people","The contract","The outcome"].map((name,i)=><button key={name} aria-current={step===i?"step":undefined} onClick={()=>{setStep(i);setProgress([.18,.5,.73,1][i]);}}><span>0{i+1}</span>{name}</button>)}</nav>
    <p className="flow-demo-note">An illustrative example. Testnet tokens have no cash value.</p>
  </div>;
}
