// Prints coast radius + candidate positions for repositioning coastal props
// after the island enlargement (overhang 2.1). Run: node .claude/coast-dump.mjs
const overhang = 2.1;
const PLATFORM_W = 40, PLATFORM_D = 30;
const halfW = (PLATFORM_W * overhang) / 2, halfH = (PLATFORM_D * overhang) / 2;

const C = { detail: 0.09, asym: 0.10, peninsula: 0.16, cove: 0.20, promontory: 0.18, beachLobe: 0.06,
  shoal: 0.10, inlet: 0.12, shelf: 0.07,
  aPeninsula: 0.0, aCove: -Math.PI/2, aPromontory: 2.4, aBeach: Math.PI/2, aShoal: 0.85, aInlet: -2.35, aShelf: Math.PI,
  wPeninsula: 0.55, wCove: 0.5, wPromontory: 0.42, wBeach: 0.75, wShoal: 0.5, wInlet: 0.45, wShelf: 0.6 };
const coastWobble = 0.22;
function coastBump(a, center, width){ let d=a-center; d=Math.atan2(Math.sin(d),Math.cos(d)); const ad=Math.abs(d); if(ad>=width) return 0; return Math.cos((ad/width)*(Math.PI/2)); }
function coastRadiusAt(a){ let n=1; n+=coastWobble*(Math.sin(a*3+0.6)*0.5+Math.sin(a*5+2.1)*0.3+Math.sin(a*2+4.2)*0.2+Math.sin(a*7+0.8)*0.12); n+=coastWobble*C.detail*(Math.sin(a*11+1.3)*0.7+Math.sin(a*17+4.0)*0.3); n+=C.asym*Math.sin(a+0.3); n+=C.peninsula*coastBump(a,C.aPeninsula,C.wPeninsula); n-=C.cove*coastBump(a,C.aCove,C.wCove); n+=C.promontory*coastBump(a,C.aPromontory,C.wPromontory); n+=C.beachLobe*coastBump(a,C.aBeach,C.wBeach); n+=C.shoal*coastBump(a,C.aShoal,C.wShoal); n-=C.inlet*coastBump(a,C.aInlet,C.wInlet); n+=C.shelf*coastBump(a,C.aShelf,C.wShelf); return n; }
const pt = (a, margin) => {
  const cr = coastRadiusAt(a);
  const r = cr + margin;
  return { x: +(Math.cos(a) * halfW * r).toFixed(2), z: +(Math.sin(a) * halfH * r).toFixed(2), cr: +cr.toFixed(3) };
};
const isWater = (x, z) => {
  const a = Math.atan2(z / halfH, x / halfW);
  return Math.hypot(x / halfW, z / halfH) > coastRadiusAt(a);
};

console.log('=== Coast radius table (deg → cr) ===');
for (let d = 0; d < 360; d += 15) {
  const a = d * Math.PI / 180;
  const p = pt(a, 0);
  console.log(`${d}°: cr=${coastRadiusAt(a).toFixed(3)} coast=(${p.x},${p.z})`);
}

console.log('\n=== Dock candidates (start must be LAND near beach lobe +z) ===');
for (const deg of [78, 82, 86, 90, 94]) {
  const a = deg * Math.PI / 180;
  const cr = coastRadiusAt(a);
  const start = pt(a, -0.04), mid = pt(a, 0.015), end = pt(a, 0.07);
  console.log(`${deg}°: start(${start.x},${start.z}) land=${!isWater(start.x,start.z)} | end(${end.x},${end.z}) water=${isWater(end.x,end.z)}`);
}

console.log('\n=== Buoy candidates (margin +0.14..0.22) ===');
const buoyAngs = [0.85, 2.62, -0.72, -2.62];
buoyAngs.forEach((a,i) => { const p = pt(a, 0.18); console.log(`buoy#${i} a=${a.toFixed(2)}: (${p.x},${p.z}) water=${isWater(p.x,p.z)}`); });

console.log('\n=== Boat candidates (centre margin must clear orbit radius) ===');
const boats = [
  { a: -2.15, orbit: 2.5 }, { a: 1.05, orbit: 3.0 }, { a: 2.55, orbit: 2.0 },
];
boats.forEach((b,i) => {
  const margin = b.orbit / Math.min(halfW, halfH) + 0.10;
  const p = pt(b.a, margin);
  // verify orbit extremes
  let allWater = true;
  for (let k = 0; k < 8; k++) {
    const oa = (k / 8) * Math.PI * 2;
    const ox = p.x + Math.cos(oa) * b.orbit, oz = p.z + Math.sin(oa) * b.orbit;
    if (!isWater(ox, oz)) allWater = false;
  }
  console.log(`boat#${i} a=${b.a} orbit=${b.orbit}: (${p.x},${p.z}) orbitAllWater=${allWater}`);
});

console.log('\n=== Rowboat candidates (small margin, beached-in-cove feel) ===');
const rowAngs = [1.30, -2.35];
rowAngs.forEach((a,i) => { const p = pt(a, 0.10); console.log(`rowboat#${i} a=${a.toFixed(2)}: (${p.x},${p.z}) water=${isWater(p.x,p.z)}`); });

console.log('\n=== Islet candidates (margin +0.10..0.30, spread angles) ===');
const isletAngs = [0.25, 2.72, 1.15, -1.95, 0.52, 1.85, 0.98, -1.35, -2.95, -0.35];
isletAngs.forEach((a,i) => { const p = pt(a, 0.16 + (i % 3) * 0.07); console.log(`islet#${i} a=${a.toFixed(2)}: (${p.x},${p.z}) water=${isWater(p.x,p.z)}`); });

console.log('\n=== Gull centre candidates (margin +0.12..0.25) ===');
const gullAngs = [0.35, -2.85, 1.30, 1.95, -0.60];
gullAngs.forEach((a,i) => { const p = pt(a, 0.20); console.log(`gull#${i} a=${a.toFixed(2)}: (${p.x},${p.z}) water=${isWater(p.x,p.z)}`); });
