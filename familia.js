// Posicao ao vivo da familia. Cada aparelho cifra a propria posicao (AES-GCM) com uma chave
// derivada do codigo do grupo e a envia por servidores MQTT publicos, que so veem dados cifrados.
// O codigo do grupo nunca vai para os servidores nem para o repositorio.
class Familia {
  constructor(onchange, saved) {
    this.onchange = onchange; this.members = new Map(); this.links = []; this.status = 'off'; this.last = null; this.sent = 0; this.seq = 0;
    this.id = saved?.id || [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join('');
    this.name = saved?.name || ''; this.code = saved?.code || '';
  }
  static SERVERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  static clean(c) { return String(c).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  static newCode() { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; while (s.length < 8) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += A[b % 31]; } return s; }
  get saved() { return { id: this.id, name: this.name, code: this.code }; }

  async start() {
    const run = ++this.seq, E = new TextEncoder();
    this.status = 'ligando'; this.onchange();
    const base = await crypto.subtle.importKey('raw', E.encode(this.code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: E.encode('hot-beach-mapa-v1'), iterations: 300000 }, base, 384));
    const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (run !== this.seq) return;
    this.key = key; this.room = 'hbmapa/' + [...bits.slice(32)].map(b => b.toString(16).padStart(2, '0')).join('');
    this.links = Familia.SERVERS.map(url => ({ url, wait: 1000 })); this.links.forEach(l => this.open(l));
    clearInterval(this.timer); this.timer = setInterval(() => this.beat(), 5000);
  }
  open(l) {
    clearTimeout(l.retry); const run = this.seq; let ws, buf = new Uint8Array(0);
    const again = () => { if (l.ws !== ws || run !== this.seq) return; l.ws = null; l.up = false; this.check(); l.retry = setTimeout(() => this.open(l), l.wait); l.wait = Math.min(20000, l.wait * 1.700); };
    try { ws = new WebSocket(l.url, 'mqtt'); } catch { return; }
    l.ws = ws; l.up = false; l.heard = Date.now(); ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(pack(0x10, str('MQTT'), [5, 2, 0, 40, 0], str('hb' + this.id + Math.random().toString(36).slice(2, 8))));
    ws.onclose = again; ws.onerror = () => { try { ws.close(); } catch {} };
    ws.onmessage = e => {
      l.heard = Date.now(); buf = cat(buf, new Uint8Array(e.data));
      for (;;) {
        const v = varint(buf, 1); if (!v || buf.length < v[1] + v[0]) return;
        const type = buf[0], body = buf.slice(v[1], v[1] + v[0]); buf = buf.slice(v[1] + v[0]);
        if (type === 0x20) { if (body[1]) return ws.close(); l.up = true; l.wait = 1000; ws.send(pack(0x82, [0, 1, 0], str(this.room + '/+'), [4])); this.check(); ws.send(pack(0x30, str(this.room + '/oi'), [0, 1])); this.sent = 0; this.beat(); }
        else if (type >> 4 === 3) {
          const n = body[0] << 8 | body[1], topic = new TextDecoder().decode(body.slice(2, 2 + n)); let i = 2 + n; if (type & 6) i += 2;
          const p = varint(body, i); if (p) this.receive(topic, body.slice(p[1] + p[0]));
        }
      }
    };
  }
  check() { const s = this.links.some(l => l.up) ? 'on' : 'ligando'; if (s !== this.status) { this.status = s; this.onchange(); } }
  async receive(topic, data) {
    const id = topic.slice(this.room.length + 1); if (id === 'oi') { if (!this.reply) this.reply = setTimeout(() => { this.reply = 0; this.sent = 0; this.beat(); }, 300 + Math.random() * 900); return; } // alguem chegou
    if (id === this.id || !/^[0-9a-f]{12}$/.test(id)) return;
    if (!data.length) { if (this.members.delete(id)) this.onchange(); return; }
    try {
      const m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: new TextEncoder().encode(id) }, this.key, data.slice(12))));
      const old = this.members.get(id), t = Math.min(+m.t, Date.now());
      if (![m.la, m.lo, m.t].every(Number.isFinite) || Math.abs(m.la) > 85 || Math.abs(m.lo) > 180 || Date.now() - t > 3 * 36e5 || (old && +m.t <= old.raw)) return;
      if (!old && this.members.size >= 20) return;
      this.members.set(id, { id, name: String(m.n).slice(0, 14) || '?', ll: [m.la, m.lo], t, raw: +m.t }); this.onchange();
    } catch {} // outra chave ou dado invalido
  }
  // Chamada a cada leitura do GPS; beat() decide quando enviar.
  move(ll) { this.last = { ll, t: Date.now() }; if (this.code && Date.now() - this.sent > 4000) this.beat(); }
  async beat() {
    if (!this.code || !this.key) return; const now = Date.now();
    for (const l of this.links) if (l.up) {
      if (now - l.heard > 60000) { try { l.ws.close(); } catch {} } else if (now - (l.ping || 0) > 20000) { l.ping = now; l.ws.send(new Uint8Array([0xC0, 0])); }
    }
    const p = this.last; if (!p || now - p.t > 180000 || !this.links.some(l => l.up)) return;
    const far = !this.at || Math.hypot(p.ll[0] - this.at[0], p.ll[1] - this.at[1]) > 0.00003;
    if (now - this.sent < (far ? 4000 : 20000)) return; this.sent = now; this.at = p.ll;
    const iv = crypto.getRandomValues(new Uint8Array(12)), E = new TextEncoder(), msg = E.encode(JSON.stringify({ n: this.name, la: +p.ll[0].toFixed(6), lo: +p.ll[1].toFixed(6), t: now }));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: E.encode(this.id) }, this.key, msg));
    this.put(cat(iv, c), 3 * 3600);
  }
  put(data, life) { for (const l of this.links) if (l.up && l.ws.readyState === 1) l.ws.send(pack(0x31, str(this.room + '/' + this.id), life ? [5, 2, life >> 24 & 255, life >> 16 & 255, life >> 8 & 255, life & 255] : [0], data)); }
  // Ao voltar para o app, religa na hora em vez de esperar.
  wake() { if (!this.code) return; for (const l of this.links) if (!l.ws || l.ws.readyState > 1) { l.wait = 1000; this.open(l); } else if (Date.now() - l.heard > 45000) l.ws.close(); this.sent = 0; }
  stop() {
    this.put(new Uint8Array(0), 0); const ls = this.links; this.seq++; this.links = []; clearInterval(this.timer);
    for (const l of ls) { clearTimeout(l.retry); setTimeout(() => { try { l.ws?.close(); } catch {} }, 600); }
    this.members.clear(); this.key = null; this.code = ''; this.at = null; this.status = 'off'; this.onchange();
  }
}
function cat(...a) { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
function str(s) { const b = new TextEncoder().encode(s); return cat([b.length >> 8, b.length & 255], b); }
function pack(type, ...parts) { const b = cat(...parts), h = [type]; let n = b.length; do { let d = n % 128; n = n / 128 | 0; h.push(n ? d | 128 : d); } while (n); return cat(h, b); }
function varint(b, i) { let v = 0, m = 1; for (let k = 0; k < 4; k++) { if (i >= b.length) return null; const d = b[i++]; v += (d & 127) * m; if (!(d & 128)) return [v, i]; m *= 128; } return null; }
if (typeof module !== 'undefined') module.exports = Familia;
