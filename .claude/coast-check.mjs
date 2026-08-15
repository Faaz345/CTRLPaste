// Check which absolute water positions ended up inland after the island grew.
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
const halfW = (PLATFORM_W * overhang) / 2; // 53
const halfH = (PLATFORM_D * overhang) / 2; // 39.75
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
// coast point + outward unit direction at angle a (for repositioning suggestions)
function coastPoint(a, f) {
  const r = coastRadiusAt(a) * f;
  return [Math.cos(a) * halfW * r, Math.sin(a) * halfH * r];
}
function check(name, pts) {
  for (const [x, z] of pts) {
    const a = Math.atan2(z / halfH, x / halfW);
    const rho = Math.hypot(x / halfW, z / halfH);
    const cn = coastRadiusAt(a);
    const status = rho < cn * 1.02 ? "INLAND " : rho < cn * 1.1 ? "MARGINAL" : "offshore";
    const [sx, sz] = coastPoint(a, 1.15);
    console.log(`${status} ${name} [${x}, ${z}] rho=${rho.toFixed(3)} coast=${cn.toFixed(3)} -> suggest(1.15)=[${sx.toFixed(1)}, ${sz.toFixed(1)}]`);
  }
}
check("islet", [[27,-18],[-54.3,18.3],[25.9,43.3],[-24,-22],[48.9,21],[-16.5,43.2],[32.5,36.3],[10.1,-33.9],[-47,-6.8],[45.8,-12.5]]);
check("boat", [[-22.1,-25.3],[29.8,39],[-51.8,26.1]]);
check("rowboat", [[30.6,35.4],[-25.9,-19.7]]);
check("buoy", [[37.7,32.2],[-52.8,22.7],[31.4,-20.6],[-36.5,-15.7]]);
check("birdc", [[53.4,14.6],[-43.1,-9.7],[14.9,40.2],[-21,39.5],[33,-20]]);
check("dockend", [[29.8,34.5],[27.1,31.3]]);
check("villager", [[28.6,33.1],[27.4,31.7],[0,-19.5]]);
check("pathend", [[27,31.3]]);
