// Converte GPS (lat/lon) em posicao no desenho do parque, e vice-versa.
// Plano intermediario: x = norte, y = leste, em 2,6 px por metro.
const PX_M = 2.6, LAT0 = -20.7219, LON0 = -48.9118, M_LAT = 110700, M_LON = 104130;
const toPlane = (lat, lon) => [(lat - LAT0) * M_LAT * PX_M, (lon - LON0) * M_LON * PX_M];
const toLatLon = (x, y) => [x / PX_M / M_LAT + LAT0, y / PX_M / M_LON + LON0];
// [plano x, plano y, desenho x, desenho y]: o mesmo lugar no satelite e no desenho.
const CONTROL = [
 [140,1105,125,612],[330,1108,335,640],[155,1445,35,815],[400,1435,175,850],[250,1290,130,745],
 [562,1228,400,650],[535,1315,338,735],[555,1375,320,790],[645,1255,475,725],[655,1315,450,820],
 [665,1200,570,680],[843,1255,630,790],[895,1165,745,720],[975,1160,865,625],[950,1135,815,555],
 [900,1063,775,535],[960,1010,864,528],[1000,920,900,470],[1055,1080,945,620],[1125,1023,1055,540],
 [1112,880,1040,450],[1355,755,1285,375],[1385,740,1330,350],[1150,935,1105,520],[1262,935,1190,520],
 [1160,825,1090,385],[1195,905,1135,430],[1235,720,1185,285],[1295,680,1270,275],[1345,685,1290,290],
 [1430,560,1370,235],[1420,700,1365,380],[1460,700,1402,365],[1550,640,1495,330],[1565,690,1500,400],
 [1600,695,1560,415],[1715,605,1680,360],[1650,650,1625,385],[1735,750,1745,420],[1700,530,1650,245],
 [1835,550,1730,280],[1915,415,1725,205],[1567,853,1525,570],[1650,860,1675,650],[1615,930,1630,735],
 [1470,860,1400,590],[1480,920,1437,630],[1495,950,1475,690],[1585,1010,1580,835],[1710,960,1775,810],
 [1195,1055,1150,695],[1200,1105,1120,770],[1285,1085,1250,765],[1225,1165,1185,850],[1330,1000,1310,690],
 [1395,1050,1365,770],[1395,455,1345,110],[1490,440,1455,120],[1870,200,1660,110]
];
function spline(src, dst, smooth) {
  const n = src.length, N = n + 3, S = 1000;
  const U = r2 => r2 ? r2 * Math.log(r2) : 0;
  const A = Array.from({ length: N }, () => new Float64Array(N + 2));
  for (let i = 0; i < n; i++) {
    const [xi, yi] = src[i];
    for (let j = 0; j < n; j++) A[i][j] = U(((xi - src[j][0]) / S) ** 2 + ((yi - src[j][1]) / S) ** 2);
    A[i][i] += smooth;
    A[i][n] = A[n][i] = 1; A[i][n + 1] = A[n + 1][i] = xi / S; A[i][n + 2] = A[n + 2][i] = yi / S;
    A[i][N] = dst[i][0]; A[i][N + 1] = dst[i][1];
  }
  for (let c = 0; c < N; c++) {
    let p = c;
    for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < N; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      if (f) for (let k = c; k < N + 2; k++) A[r][k] -= f * A[c][k];
    }
  }
  const w = A.map((row, i) => [row[N] / row[i], row[N + 1] / row[i]]);
  return (x, y) => {
    const o = [0, 1].map(d => w[n][d] + w[n + 1][d] * x / S + w[n + 2][d] * y / S);
    for (let i = 0; i < n; i++) {
      const u = U(((x - src[i][0]) / S) ** 2 + ((y - src[i][1]) / S) ** 2);
      o[0] += w[i][0] * u; o[1] += w[i][1] * u;
    }
    return o;
  };
}
const planeToDraw = spline(CONTROL.map(c => [c[0], c[1]]), CONTROL.map(c => [c[2], c[3]]), 0.004);
// Inversa: melhor ponto de uma grade, refinado por Newton.
const GRID = [];
for (let x = 100; x <= 1960; x += 20) for (let y = 100; y <= 1460; y += 20) GRID.push([x, y, ...planeToDraw(x, y)]);
function drawToPlane(ix, iy) {
  let b = GRID[0], bd = Infinity;
  for (const g of GRID) { const d = (g[2] - ix) ** 2 + (g[3] - iy) ** 2; if (d < bd) { bd = d; b = g; } }
  let [x, y] = b;
  for (let k = 0; k < 12; k++) {
    const p = planeToDraw(x, y), px = planeToDraw(x + 1, y), py = planeToDraw(x, y + 1);
    const a = px[0] - p[0], c = px[1] - p[1], e = py[0] - p[0], f = py[1] - p[1], D = a * f - e * c;
    if (Math.abs(D) < 0.02) break;
    const ex = ix - p[0], ey = iy - p[1], lim = v => Math.max(-15, Math.min(15, v));
    x += lim((ex * f - e * ey) / D); y += lim((a * ey - ex * c) / D);
  }
  return [x, y];
}
// [numero, nome, categoria, x e y do centro do pino no desenho]
const PLACES = [
 [1,'Estacionamento','serv',130,725],[2,'Recepção','serv',375,623],[3,'Central de Informações','serv',601,770],[4,'Vestiários','wc',662,776],
 [5,'Arena Hot Beach','atr',747,675],[6,'Ambulatório','serv',772,506],[7,'Hot Pipe','atr',816,506],[8,'Banheiros','wc',864,488],
 [9,'Tirô do Parafuso','atr',852,306],[10,'Irado','atr',971,416],[11,'Estação Residence Club','serv',1143,500],[12,'Tupi Niki','com',1141,405],
 [13,'Cabanas Chandon','bang',1205,367],[14,'Cais do Porto','com',1198,242],[15,'Rio Eba','agua',1331,338],[16,'Piscina Bar Molhado','agua',1314,232],
 [17,'Banheiros','wc',1057,784],[18,'Bangalôs Oásis','bang',1188,802],[19,'Oásis','agua',1179,719],[20,'Sala Residence Club','serv',1330,656],
 [21,'Praia Ibiza','agua',1470,656],[22,'Bangalôs Ibiza','bang',1578,789],[23,'Praia','agua',1504,518],[24,'Cai Cai Baldão','kids',1554,358],
 [25,'Jardim da Turma','kids',1667,346],[26,'Bangalô Onda','bang',1619,415],[27,'Bangalô Esquina da Turma','bang',1691,455],[28,'Acesso hóspedes Hot Beach Suites','hotel',1747,350],
 [29,'Tindolelê','kids',1512,318],[30,'Esquindô Lêlê','kids',1470,254],[31,'Banheiros','wc',1403,245],[32,'Acesso hóspedes Hot Beach Resort','hotel',1369,197],
 [33,'Pula Pula Pipoquinha','kids',1548,255],[34,'Entra na Roda','kids',1608,215],[35,'Vila Guarani','kids',1662,207],[36,'Viiixi','atr',1747,225],
 [37,'Roda Pião','kids',1724,145],[38,'Hot Beach Suites','hotel',1676,25],[39,'Hot Beach Resort','hotel',1453,25]
].map(([n, name, cat, x, y]) => ({ n, name, cat, x, y: y + 40 }));
// Torres e predios sao desenhados em perspectiva: usa a posicao vista no satelite.
const REAL = { 5: [895,1165], 7: [950,1135], 9: [1000,920], 10: [1000,925], 17: [1178,1172], 28: [1765,605], 36: [1835,550], 37: [1915,415], 38: toPlane(-20.71546,-48.91103), 39: toPlane(-20.71678,-48.91015) };
for (const p of PLACES) { p.p = REAL[p.n] ? REAL[p.n] : drawToPlane(p.x, p.y); p.ll = toLatLon(...p.p); }
if (typeof module !== 'undefined') module.exports = { CONTROL, PLACES, planeToDraw, drawToPlane, toPlane, toLatLon, PX_M };
