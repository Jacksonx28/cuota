import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// Original Cuota miniature. Rendering is requested by scroll/pointer events only.
export function createCollection(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.6));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  const world = new THREE.Group(); scene.add(world);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7e8799, 3));
  const key = new THREE.DirectionalLight(0xfff3df, 5);
  key.position.set(-4, 10, 6); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.025; scene.add(key);
  const rim = new THREE.DirectionalLight(0xcbd6ff, 3); rim.position.set(5, 4, -3); scene.add(rim);
  const materials: THREE.Material[] = [];
  const mat = (color: number, metalness = 0, roughness = 0.45) => {
    const m = new THREE.MeshStandardMaterial({ color, metalness, roughness }); materials.push(m); return m;
  };
  const chalk = mat(0xf4f0e6), blue = mat(0x244bcd, 0.28, 0.28), dark = mat(0x132345, 0.2), brass = mat(0xddb66a, 0.75, 0.25), lime = mat(0xc7e697, 0.15), silver = mat(0xb4c0d4, 0.8, 0.2);
  const textures: THREE.Texture[] = [];
  function box(parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material, radius = 0.07) {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w,h,d,3,radius), material);
    m.position.set(x,y,z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  function label(parent: THREE.Object3D, text: string, x: number, y: number, z: number, width: number, color = "#0d1d42", bg = "#ffffff", tilt = 0) {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 320;
    const ctx = c.getContext("2d")!;
    // High-contrast plate so the words read at phone size, not just desktop.
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.roundRect(6,6,1012,308,44); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 10; ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    let size = 168;
    ctx.font = `800 ${size}px Arial`;
    while (ctx.measureText(text).width > 930 && size > 60) { size -= 8; ctx.font = `800 ${size}px Arial`; }
    ctx.fillText(text,512,166);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t);
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true }); materials.push(m);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width,width*320/1024),m);
    plane.position.set(x,y,z); plane.rotation.x = tilt; parent.add(plane); return plane;
  }
  // An architectural tabletop with engraved routes and raised destinations.
  box(world,0,-0.25,0,10,0.4,6.3,chalk,0.18);
  box(world,0,-0.48,0,9.6,0.12,5.9,silver);
  for (const x of [-3.15, 0, 3.15]) box(world,x,0,0,2.65,0.12,4.8,chalk,0.13);
  const vault = new THREE.Group(); world.add(vault);
  box(vault,0,1,0,2.3,1.9,1.7,blue,0.15);
  box(vault,0,1,0.89,1.99,1.58,0.12,dark,0.08);
  const door = new THREE.Group(); door.position.set(-0.94,1,0.98); vault.add(door);
  box(door,0.94,0,0,1.82,1.46,0.15,blue,0.08);
  const dial = new THREE.Mesh(new THREE.TorusGeometry(.3,.055,12,48),silver); dial.position.set(.95,0,.12); door.add(dial);
  for (let i=0;i<3;i++) { const spoke = box(door,.95,0,.15,.06,.55,.06,silver,.02); spoke.rotation.z=i*Math.PI/3; }
  box(vault,0,2.01,0,1.15,.035,.16,dark,.01);
  label(vault,"cuota",0,1.63,1.08,1.35,"#ffffff","#244bcd");
  label(world,"LOCKED COLLECTION",0,.3,1.72,2.7,"#0d1d42","#ffffff",-.38);
  const paper = new THREE.Group(); paper.position.set(-3.15,.15,0); paper.rotation.x=-.17; paper.rotation.z=.07; world.add(paper);
  box(paper,0,1,0,2.04,2.65,.09,chalk,.03);
  label(paper,"THE BILL",0,2.02,.06,1.85);
  label(paper,"Mama’s care",0,1.52,.06,1.92);
  label(paper,"600 USDC",0,.98,.06,1.75,"#1d3fae");
  for(let i=0;i<3;i++) box(paper,-.1,.58-i*.2,.06,1.35,.025,.02,silver,.006);
  box(paper,0,2.38,.065,.65,.18,.07,brass,.03);
  label(world,"ONE SHARED PURPOSE",-3.15,.3,1.72,2.7,"#0d1d42","#ffffff",-.38);
  const hospital = new THREE.Group(); hospital.position.set(3.15,0,-.2); world.add(hospital);
  box(hospital,0,.88,0,1.9,1.65,1.7,chalk,.08);
  box(hospital,0,1.78,0,2.12,.17,1.92,blue);
  box(hospital,0,.4,.87,.46,.7,.06,dark,.02);
  box(hospital,0,1.37,.9,.13,.43,.06,blue,.01);
  box(hospital,0,1.37,.91,.43,.13,.06,blue,.01);
  for (const x of [-.62,.62]) for(const y of [.47,1.13]) box(hospital,x,y,.87,.32,.4,.055,silver,.015);
  label(world,"NAMED BENEFICIARY",3.15,.3,1.72,2.7,"#0d1d42","#ffffff",-.38);
  // Route studs make motion readable without floating interface cards.
  for (let x=-2.1;x<=2.2;x+=.22) box(world,x,.04,2.15,.09,.035,.09,silver,.015);
  const coins: THREE.Group[] = [];
  for(let i=0;i<12;i++) {
    const coin = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.24,.24,.085,40),i>8?lime:brass);
    disc.castShadow=true; coin.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.19,.012,6,40),i>8?blue:brass); rim.rotation.x=-Math.PI/2; rim.position.y=.049; coin.add(rim);
    world.add(coin); coins.push(coin);
  }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.ShadowMaterial({opacity:.13}));
  shadow.rotation.x=-Math.PI/2; shadow.position.y=-.56; shadow.receiveShadow=true; scene.add(shadow); materials.push(shadow.material);
  let width=1,height=1;
  const clamp=(n:number)=>Math.min(1,Math.max(0,n));
  const ease=(n:number)=>{const t=clamp(n);return t*t*(3-2*t);};
  function render(progress:number, pointerX=0, pointerY=0, refund=false) {
    const p=clamp(progress);
    const collect=ease((p-.12)/.4), release=ease((p-.73)/.24);
    paper.position.y=.15 + (1-ease(p/.15))*.6;
    door.rotation.y=-release*1.35;
    hospital.scale.setScalar(.94+release*.06);
    coins.forEach((coin,i)=>{
      const incoming=ease((p-(i>8?.53:.17+i*.018))/(i>8?.15:.27));
      const outgoing=ease((p-.75-i*.006)/.17);
      const fromX=i>8?-.4:-3.15+(i%3-.9)*.39;
      const fromZ=i>8?-2.1:1+(Math.floor(i/3)%3)*.28;
      const destX=refund?fromX:3.15+(i%3-1)*.34;
      const destZ=refund?fromZ:1.25+Math.floor(i/3)*.12;
      coin.position.set(THREE.MathUtils.lerp(THREE.MathUtils.lerp(fromX,(i%3-1)*.3,incoming),destX,outgoing), .2+Math.floor(i/3)*.095+Math.sin(incoming*Math.PI)*2.2+Math.sin(outgoing*Math.PI)*1.7,THREE.MathUtils.lerp(THREE.MathUtils.lerp(fromZ,.1,incoming),destZ,outgoing));
      coin.rotation.z=Math.sin(incoming*Math.PI)*1.8-Math.sin(outgoing*Math.PI)*1.8;
      coin.visible=i<9||p>.47;
    });
    world.rotation.y=-.15+collect*.12+pointerX*.07;
    world.rotation.x=pointerY*.025;
    const narrow=width/height<1.2;
    camera.position.set(4.4-p*2.5,8-p*.7,narrow?16.5:15.4);
    camera.fov=narrow?39:32;
    camera.aspect=width/height;
    // Closer on small portrait canvases so the labels stay readable;
    // the tabletop edges may crop slightly, the words may not.
    if(width/height<.8) camera.position.z=20;
    camera.lookAt(0,.3,0); camera.updateProjectionMatrix(); renderer.render(scene,camera);
  }
  function resize(w:number,h:number) {width=w;height=h;renderer.setSize(w,h,false);}
  function dispose() {scene.traverse(o=>{if(o instanceof THREE.Mesh)o.geometry.dispose();}); materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());renderer.dispose();}
  return {render,resize,dispose};
}
