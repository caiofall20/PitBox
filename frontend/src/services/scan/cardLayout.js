// Leitura da cartela guiada pelo layout. O verso das cartelas tem posições fixas entre si:
// código da cartela no topo (ex.: JBB36-N7C5), nome do modelo logo acima da faixa da série,
// e o número da série (ex.: 9/10) na mesma linha da série. Em vez de ler a cartela inteira,
// o motor detecta as caixas de texto (rápido), descarta as letras miúdas e lê só as linhas grandes,
// de cima para baixo, até achar esses campos.

const P = p => (Array.isArray(p) ? p : [p.x, p.y]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

export const TOY_RX = /\b([A-Z0-9]{3}[0-9OILSBZ]{2})\s*[-–—~_.]\s*([A-Z0-9]{4})\b/;
const SNUM_RX = /^\W*(\d{1,2})\s*\/\s*(\d{1,2})\W*$/;

// Geometria de uma caixa do detector (polígono de 4 pontos, sentido horário a partir do canto superior esquerdo)
export function geo(poly) {
  const q = poly.map(P);
  const w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
  return { q, w, h, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cy: ys.reduce((a, b) => a + b) / 4 };
}

// Foto de lado? Linhas de texto são largas; girada 90°, a maior parte das caixas fica alta
export function sideways(boxes) {
  let tall = 0, wide = 0;
  for (const b of boxes) { const a = b.w * b.h; if (b.h > b.w * 1.6) tall += a; else if (b.w > b.h * 1.6) wide += a; }
  return tall > wide * 1.5;
}

// Linhas impressas em letra grande, em ordem de leitura. O texto legal (letra miúda) fica de fora.
export function candidates(boxes) {
  const lines = boxes.filter(b => b.w > b.h * 1.1);
  const mh = median(lines.map(b => b.h));
  return lines.filter(b => b.h >= mh * 0.85 || (b.w > mh * 6 && b.h >= mh * 0.75)).sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

// Quantas linhas saíram legíveis (de cabeça para baixo o leitor devolve lixo com nota baixa)
export const legible = read => read.filter(b => b.score >= 0.8 && /[A-Z0-9]{2,}/i.test(b.text)).length;

const fixDigits = s => s.replace(/(?<=\d)[OQD](?=\d|$)/g, '0').replace(/(?<=\d)[IL](?=\d|$)/g, '1');
export function cleanName(t) {
  let s = t.toUpperCase().replace(/[‘’´`]/g, "'").replace(/[™®©|_~=*"]+/g, ' ');
  s = s.replace(/^(\d{4})(?=[A-Z])/, '$1 ').replace(/^'?\s?(\d{2})(?=[A-Z])/, "'$1 ");
  // Nome bilíngue da Mattel ("CUSTOM/PERSONNALISÉ"): fica só a parte em inglês
  s = s.replace(/([A-Z]{3,})\/[A-ZÀ-Ü]{3,}/g, '$1');
  s = s.split(/\s+/).map(w => (/\d/.test(w) && /[A-Z]/.test(w) ? fixDigits(w) : w)).join(' ');
  return s.replace(/\s{2,}/g, ' ').trim();
}

// Monta os campos pelas posições relativas na cartela
export function layout(read) {
  const out = {};
  let toyBox = null;
  for (const b of read) { const m = b.text.toUpperCase().replace(/\s/g, '').match(TOY_RX); if (m) { out.toy = m[1] + '-' + m[2]; toyBox = b; break; } }
  const num = read.find(b => { const m = b.text.match(SNUM_RX); return m && +m[2] <= 20 && +m[1] >= 1 && +m[1] <= +m[2]; });
  let ser = null;
  if (num) {
    out.seriesNum = num.text.match(SNUM_RX).slice(1, 3).join('/');
    // Série: caixa à esquerda do "n/10", na mesma linha
    ser = read.filter(b => b !== num && b.x1 < num.x0 && Math.abs(b.cy - num.cy) < Math.max(b.h, num.h) * 0.9 && /[A-Z]{2,}/i.test(b.text))
      .sort((a, b) => Math.abs(a.cy - num.cy) - Math.abs(b.cy - num.cy))[0] || null;
  }
  if (!ser) ser = read.find(b => /^HW\s*[A-Z]{3,}/i.test(b.text.trim()) && b.score >= 0.7) || null;
  if (ser) {
    out.series = ser.text.replace(/[™®©]/g, '').replace(/\s{2,}/g, ' ').trim().toUpperCase().replace(/^HW(?=[A-Z])/, 'HW ');
    // Nome: a linha grande logo acima da série
    const above = read.filter(b => b !== toyBox && b.y1 <= ser.y0 + ser.h * 0.3 && b.x1 > ser.x0 && b.x0 < ser.x0 + Math.max(ser.w, ser.h * 8) && b.h >= ser.h * 0.6 && /[A-Z]{3,}/i.test(b.text) && b.score >= 0.6)
      .sort((a, b) => b.y1 - a.y1);
    if (above[0] && ser.y0 - above[0].y1 < ser.h * 2.5) out.model = cleanName(above[0].text);
  }
  // Reserva: sem a série, o nome é a primeira linha grande e legível depois do código da cartela
  if (!out.model && toyBox) {
    const mh = median(read.map(b => b.h));
    const nm = read.find(b => b.y0 > toyBox.y1 && b !== ser && b.score >= 0.8 && b.h >= mh * 0.8 && (b.text.match(/[A-Z0-9]/gi) || []).length >= 6 && /[A-Z]{3,}/i.test(b.text));
    if (nm) { out.model = cleanName(nm.text); out.modelGuess = true; }
  }
  return out;
}
