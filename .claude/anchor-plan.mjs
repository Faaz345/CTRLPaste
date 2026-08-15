// Plan + verify coast-anchored placements ({a, f} resolved via coastPointAt).
const PLATFORM_W = 40, PLATFORM_D = 30;
const overhang = 2.65, w = 0.24;
const C = {
  detail: 0.11, asym: 0.10, peninsula: 0.16, cove: 0.20, promontory: 0.18,
  beachLobe: 0.06, shoal: 0.10, inlet: 0.12, shelf: 0.07, bluff: 0.14,
  sandspit: 0.08, tidalBay: 0.13,
  aPeninsula: 0.0, aCove: -Math.PI / 2, aPromontory: 2.4, aBeach: Math.PI / 2,
  aShoal: 0.85, aInlet: -2.35, aShelf: Math.PI, aBluff: -2.85, aSandspit: -1.1, aTidalBay: 1.9,
  wPeninsula: 0.55, wCove: 0.5, wPromontory: 0.42, wBeach: 0.75,
  wShoal: 0.5, wInlet: 0.45, wShelf: 0.6, wBluff: 0.38, wSandspit: 0.3, wTidalBay: 0.4,
};
const halfW = (PLATFORM_W * overhang) / 2;
const halfH = (PLATFORM_D * overhang) / 2;
function coastBump(a, center, width) {
  let d = a - center;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  const ad = Math.abs(d);
  if (ad >= width) return 0;
  return Math.cos((ad / width) * (Math.PI / 2));
}
function coastRadiusAt(a) {
  let n = 1;
  n += w * (Math.sin(a * 3 + 0.6) * 0.5 + Math.sin(a * 5 + 2.1) * 0.3 + Math.sin(a * 2 + 4.2) * 0.2 + Math.sin(a * 7 + 0.8) * 0.12);
  n += w * C.detail * (Math.sin(a * 11 + 1.3) * 0.7 + Math.sin(a * 17 + 4.0) * 0.3);
  n += C.asym * Math.sin(a + 0.3);
  n += C.peninsula * coastBump(a, C.aPeninsula, C.wPeninsula);
  n -= C.cove * coastBump(a, C.aCove, C.wCove);
  n += C.promontory * coastBump(a, C.aPromontory, C.wPromontory);
  n += C.beachLobe * coastBump(a, C.aBeach, C.wBeach);
  n += C.shoal * coastBump(a, C.aShoal, C.wShoal);
  n -= C.inlet * coastBump(a, C.aInlet, C.wInlet);
  n += C.shelf * coastBump(a, C.aShelf, C.wShelf);
  n += C.bluff * coastBump(a, C.aBluff, C.wBluff);
  n += C.sandspit * coastBump(a, C.aSandspit, C.wSandspit);
  n -= C.tidalBay * coastBump(a, C.aTidalBay, C.wTidalBay);
  return n;
}
function pt(a, f) {
  const r = coastRadiusAt(a) * f;
  return [Math.cos(a) * halfW * r, Math.sin(a) * halfH * r];
}
// angle of an old absolute position (preserves its direction)
function angOf(x, z) { return Math.atan2(z / halfH, x / halfW); }
function status(x, z) {
  const a = Math.atan2(z / halfH, x / halfW);
  const rho = Math.hypot(x / halfW, z / halfH);
  const cn = coastRadiusAt(a);
  return rho > cn * 1.05 ? "OFFSHORE" : rho > cn * 0.9 ? "SHORE/INLAND" : "INLAND";
}
const old = {
  islets: [[27,-18],[-54.3,18.3],[25.9,43.3],[-24,-22],[48.9,21],[-16.5,43.2],[32.5,36.3],[10.1,-33.9],[-47,-6.8],[45.8,-12.5]],
  boats: [[-22.1,-25.3],[29.8,39],[-51.8,26.1]],
  rowboat2: [[-25.9,-19.7]],
  buoys: [[37.7,32.2],[-52.8,22.7],[31.4,-20.6],[-36.5,-15.7]],
  birdc: [[53.4,14.6],[-43.1,-9.7],[14.9,40.2],[-21,39.5],[33,-20]],
};
console.log("== angles of old positions ==");
for (const [k, pts] of Object.entries(old)) {
  console.log(k, pts.map(([x, z]) => angOf(x, z).toFixed(4)).join(", "));
}
// --- chosen anchors ---
const islets = [
  { a: -0.7266, f: 1.16 }, { a: 2.7180, f: 1.14 }, { a: 1.5000, f: 1.13 },
  { a: -2.2478, f: 1.14 }, { a: 0.5195, f: 1.13 }, { a: 1.8473, f: 1.13 },
  { a: 0.7200, f: 1.18 }, { a: -1.3511, f: 1.13 }, { a: -2.9504, f: 1.12 },
  { a: -0.3493, f: 1.15 },
];
const boats = [{ a: -2.1574, f: 1.20 }, { a: 1.3000, f: 1.22 }, { a: 2.5483, f: 1.18 }];
const rowboats = [{ a: 1.1200, f: 1.06 }, { a: -2.3512, f: 1.10 }];
const buoys = [
  { a: 0.6200, f: 1.18 }, { a: 2.6201, f: 1.16 }, { a: -0.7197, f: 1.16 }, { a: -2.6205, f: 1.14 },
];
const birdc = [
  { a: 0.3494, f: 1.22 }, { a: -2.8500, f: 1.20 }, { a: 1.3006, f: 1.18 },
  { a: 1.9498, f: 1.14 }, { a: -0.6799, f: 1.18 },
];
function report(name, list, expect) {
  console.log(`== ${name} (expect ${expect}) ==`);
  for (const { a, f } of list) {
    const [x, z] = pt(a, f);
    console.log(`a=${a.toFixed(4)} f=${f} -> [${x.toFixed(2)}, ${z.toFixed(2)}] ${status(x, z)}`);
  }
}
report("islets", islets, "OFFSHORE");
report("boats", boats, "OFFSHORE");
report("rowboats", rowboats, "OFFSHORE");
report("buoys", buoys, "OFFSHORE");
report("birdc", birdc, "OFFSHORE");
// --- dock ---
const DA = 0.99;
const [dlx, dlz] = pt(DA, 0.98);
const [dsx, dsz] = pt(DA, 1.10);
console.log("== dock ==");
console.log(`land end f=0.98: [${dlx.toFixed(2)}, ${dlz.toFixed(2)}] ${status(dlx, dlz)}`);
console.log(`sea end  f=1.10: [${dsx.toFixed(2)}, ${dsz.toFixed(2)}] ${status(dsx, dsz)}`);
console.log(`dock len: ${Math.hypot(dsx - dlx, dsz - dlz).toFixed(2)}`);
console.log(`outward face: ${Math.atan2(dsx - dlx, dsz - dlz).toFixed(3)}`);
// fisher just inside the dock head; shore villager beside the dock; crates landward.
for (const [lbl, a, f] of [["fisher", DA, 1.07], ["shore", 1.15, 0.975], ["crates", 0.90, 0.95], ["shorefish", -Math.PI / 2, 0.99]]) {
  const [x, z] = pt(a, f);
  console.log(`${lbl} a=${a.toFixed(3)} f=${f} -> [${x.toFixed(2)}, ${z.toFixed(2)}] ${status(x, z)}`);
}
// --- path end candidates along radial a=0.99 ---
console.log("== lighthouse->dock path ==");
for (const f of [0.7, 0.8, 0.9, 0.95]) {
  const [x, z] = pt(DA, f);
  console.log(`f=${f}: [${x.toFixed(2)}, ${z.toFixed(2)}] ${status(x, z)}`);
}
