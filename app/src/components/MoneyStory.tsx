"use client";
import { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowDown, faArrowRight, faLock, faRotateLeft } from "@fortawesome/free-solid-svg-icons";

const chapters = [
  { title: "Start with a purpose.", label: "Name the bill", body: "Mama’s hospital bill. A 600 USDC target. One hospital named as beneficiary, fixed from the start.", amount: "600", detail: "USDC · the shared goal" },
  { title: "Small shares. Real progress.", label: "Bring your people", body: "Every contribution goes into the Cuota contract. Your organiser can bring people together, but never holds their money.", amount: "450", detail: "USDC · contributed together" },
  { title: "A promise becomes a push.", label: "Unlock the match", body: "The group reaches 450 USDC. A prefunded 150 USDC matching pledge unlocks and takes the bill over the line.", amount: "+150", detail: "USDC · matching pledge unlocked" },
  { title: "The right destination. Always.", label: "Close the loop", body: "The named hospital claims with its wallet and code. If the target is missed instead, refunds return shares to their original wallets when triggered.", amount: "600", detail: "USDC · ready for the beneficiary" },
];
export function MoneyStory() {
  const root=useRef<HTMLElement>(null), stage=useRef<HTMLDivElement>(null), canvas=useRef<HTMLCanvasElement>(null);
  const draw=useRef<((p:number)=>void)|null>(null), progress=useRef(0), refundRef=useRef(false);
  const [step,setStep]=useState(0), [ready,setReady]=useState(false), [staticView,setStaticView]=useState(false), [refund,setRefund]=useState(false);
  useEffect(()=>{
    const el=root.current!, frame=stage.current!, c=canvas.current!;
    let disposed=false, raf=0, scene:Awaited<ReturnType<typeof import("@/lib/scene/collection")["createCollection"]>>|undefined;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const shortScreen=window.matchMedia("(max-height: 650px) and (max-width: 768px)");
    let manual=reduced.matches||shortScreen.matches;
    let pointerX=0,pointerY=0;
    const render=()=>{raf=0; scene?.render(progress.current,pointerX,pointerY,refundRef.current);};
    const schedule=()=>{if(!raf) raf=requestAnimationFrame(render);};
    const scroll=()=>{
      if(manual)return;
      const distance=el.offsetHeight-frame.offsetHeight;
      const p=Math.min(1,Math.max(0,(82-el.getBoundingClientRect().top)/Math.max(1,distance)));
      progress.current=p;setStep(Math.min(3,Math.floor(p*4)));schedule();
    };
    const resize=()=>{scene?.resize(c.clientWidth,c.clientHeight);scroll();schedule();};
    const move=(e:PointerEvent)=>{if(reduced.matches||e.pointerType!=="mouse")return;const r=c.getBoundingClientRect();pointerX=(e.clientX-r.left)/r.width-.5;pointerY=(e.clientY-r.top)/r.height-.5;schedule();};
    const leave=()=>{pointerX=pointerY=0;schedule();};
    draw.current=(p)=>{progress.current=p;setStep(Math.min(3,Math.floor(p*4)));schedule();};
    const media=()=>{manual=reduced.matches||shortScreen.matches;setStaticView(manual);if(manual){progress.current=.92;setStep(3);}resize();};
    media();
    const near=new IntersectionObserver(entries=>{if(!entries[0].isIntersecting)return;near.disconnect();
      import("@/lib/scene/collection").then(m=>{
        if(disposed)return;
        scene=m.createCollection(c);setReady(true);resize();
      }).catch(()=>{if(!disposed){manual=true;setStaticView(true);}});
    },{rootMargin:"500px"});near.observe(el);
    const ro=new ResizeObserver(resize);ro.observe(c);
    window.addEventListener("scroll",scroll,{passive:true});reduced.addEventListener("change",media);shortScreen.addEventListener("change",media);
    c.addEventListener("pointermove",move);c.addEventListener("pointerleave",leave);
    const lost=(e:Event)=>{e.preventDefault();manual=true;setReady(false);setStaticView(true);};c.addEventListener("webglcontextlost",lost);
    return()=>{disposed=true;cancelAnimationFrame(raf);near.disconnect();ro.disconnect();window.removeEventListener("scroll",scroll);reduced.removeEventListener("change",media);shortScreen.removeEventListener("change",media);c.removeEventListener("pointermove",move);c.removeEventListener("pointerleave",leave);c.removeEventListener("webglcontextlost",lost);scene?.dispose();draw.current=null;};
  },[]);
  function jump(i:number){
    const p=[.08,.44,.69,.98][i];
    if(staticView){draw.current?.(p);setStep(i);return;}
    const el=root.current!,frame=stage.current!;
    window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-82+p*(el.offsetHeight-frame.offsetHeight),behavior:"smooth"});
  }
  const current=chapters[step];
  return <section ref={root} className={`cuota-film ${staticView?"film-static":""}`} aria-label="Follow a shared bill from first contribution to final payment">
    <div ref={stage} className="film-stage">
      <div className="film-topline"><span><span className="status-dot"/> THE ANATOMY OF TOGETHER</span><span>AN INTERACTIVE TESTNET STORY</span></div>
      <div className="film-composition">
        <div className="film-caption"><span className="eyebrow">0{step+1} / 04</span><h2 key={step}>{current.title}</h2><p>{current.body}</p><div className="film-amount"><strong>{step===3&&refund?"450":current.amount}</strong><span>{step===3&&refund?"USDC · returned when refunds are triggered":current.detail}</span></div></div>
        <div className="film-scene">
          <canvas ref={canvas} aria-hidden="true" className={ready?"is-ready":""}/>
          {!ready&&<div className="film-fallback"><span>THE BILL</span><strong>Mama’s care</strong><b>600 USDC</b><div><FontAwesomeIcon icon={faLock}/> Locked collection <FontAwesomeIcon icon={faArrowRight}/> Named hospital</div></div>}
          <span className="film-scene-note"><FontAwesomeIcon icon={faLock}/> A fixed destination. No pot holder.</span>
          {step===3&&<div className="film-endings" role="group" aria-label="Explore possible outcomes"><button aria-pressed={!refund} onClick={()=>{setRefund(false);refundRef.current=false;draw.current?.(progress.current);}}>Target reached <FontAwesomeIcon icon={faArrowRight}/></button><button aria-pressed={refund} onClick={()=>{setRefund(true);refundRef.current=true;draw.current?.(progress.current);}}>Target missed <FontAwesomeIcon icon={faRotateLeft}/></button></div>}
        </div>
      </div>
      <nav className="film-chapters" aria-label="Story chapters">{chapters.map((c,i)=><button key={c.label} onClick={()=>jump(i)} aria-current={step===i?"step":undefined}><span>0{i+1}</span>{c.label}</button>)}</nav>
      <div className="film-scroll-note"><FontAwesomeIcon icon={faArrowDown}/> {staticView?"Choose a chapter to explore":"Scroll to move the story. You set the pace."}<span>Illustration only. No money moves.</span></div>
    </div>
  </section>;
}
