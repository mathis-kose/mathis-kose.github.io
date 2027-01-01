    (function () {
        'use strict';
        var COLS = 10, ROWS = 14, STEP = 0.1, SAVE_KEY = 'mk-spiel-v1';
        var DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
        var THR = [0.25, 0.4, 0.6];
        var T = {
            pipe:  { n: 'Rohr', c: 1, cap: 4, d: 'Leitet Wasser. Ziehen, um eine Leitung zu verlegen.' },
            rain:  { n: 'Regenfänger', c: 25, cap: 6, d: 'Sammelt 0,5 Wasser pro Sekunde und gibt es an angrenzende Rohre ab.' },
            tank:  { n: 'Tank', c: 20, cap: 100, d: 'Speichert 100 Wasser. Bei niedrigem Füllstand ist der Druck gering, dann hilft eine Pumpe.' },
            pump:  { n: 'Pumpe', c: 15, cap: 0, d: 'Schiebt Wasser in Pfeilrichtung, auch bei wenig Druck. Antippen dreht sie.' },
            valve: { n: 'Sensor-Ventil', c: 20, cap: 4, d: 'Öffnet, wenn eine Pflanze im Umkreis von 2 Feldern trockener ist als die Schwelle (25, 40 oder 60 %), und schließt, sobald eine davon über 75 % liegt. Am besten ein Ventil pro Pflanzengruppe. Antippen stellt die Schwelle ein.' },
            drip:  { n: 'Tropfer', c: 5, cap: 2, d: 'Gibt Wasser an angrenzende Pflanzen ab, immer zuerst an die trockenste.' },
            fern:  { n: 'Farn', c: 10, cap: 10, d: 'Durstig und robust: wächst ab 40 % Feuchte. Ernte etwa alle 20 s, 6 Münzen.' },
            orch:  { n: 'Orchidee', c: 40, cap: 10, d: 'Wächst bei 25 bis 85 % Feuchte, darüber fault sie. Ernte etwa alle 50 s, 25 Münzen. Ohne Sensor-Ventil schwer.' }
        };
        var ORDER = ['hand', 'pipe', 'rain', 'tank', 'pump', 'valve', 'drip', 'fern', 'orch', 'erase'];
        var PLANTS = { fern: 1, orch: 1 };
        var CONDUIT = { pipe: 1, tank: 1, rain: 1, drip: 1, valve: 1 };

        var canvas = document.getElementById('c'), ctx = canvas.getContext('2d');
        var coinsEl = document.getElementById('coins'), hintEl = document.getElementById('hint'), toolsEl = document.getElementById('tools');
        var grid, coins, sel = 'hand', floaters = [], everOrch = false;
        var W = 0, H = 0, cs = 40, ox = 0, oy = 0, dpr = 1, col = {};

        /* ---------- Zustand ---------- */
        function emptyGrid() { var g = []; for (var y = 0; y < ROWS; y++) { g.push(new Array(COLS).fill(null)); } return g; }
        function mk(t) { return { t: t, w: 0, dir: 0, thr: 1, g: t === 'fern' || t === 'orch' ? 20 : 0, st: 'ok', open: false, run: 0, bl: 0 }; }
        function capOf(c) { return T[c.t].cap; }
        function at(x, y) { return (x >= 0 && y >= 0 && x < COLS && y < ROWS) ? grid[y][x] : null; }
        function conds(c) { return !!c && CONDUIT[c.t] === 1 && (c.t !== 'valve' || c.open); }
        function reset() {
            grid = emptyGrid(); coins = 60; floaters = []; everOrch = false; save();
        }
        function save() {
            try {
                var cells = [];
                for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) {
                    var c = grid[y][x]; if (c) cells.push([x, y, c.t, +c.w.toFixed(2), c.dir, c.thr, +c.g.toFixed(1)]);
                }
                localStorage.setItem(SAVE_KEY, JSON.stringify({ coins: coins, cells: cells, eo: everOrch }));
            } catch (e) { }
        }
        function load() {
            grid = emptyGrid(); coins = 60;
            try {
                var s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
                if (!s || !s.cells) return;
                coins = +s.coins; everOrch = !!s.eo;
                s.cells.forEach(function (a) {
                    if (!T[a[2]] || a[0] < 0 || a[0] >= COLS || a[1] < 0 || a[1] >= ROWS) return;
                    var c = mk(a[2]); c.w = +a[3] || 0; c.dir = (a[4] | 0) & 3; c.thr = Math.min(2, Math.max(0, a[5] | 0)); c.g = +a[6] || 0;
                    grid[a[1]][a[0]] = c;
                });
                if (!isFinite(coins)) coins = 60;
            } catch (e) { grid = emptyGrid(); coins = 60; }
        }

        /* ---------- Simulation (10 Schritte pro Sekunde) ---------- */
        var delta = new Float32Array(COLS * ROWS);
        function step() {
            var x, y, c, d, n, a, b;
            /* Sensor-Ventile */
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (!c || c.t !== 'valve') continue;
                var dryAny = false, wetAny = false;
                for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
                    var p = at(x + dx, y + dy);
                    if (!p || !PLANTS[p.t]) continue;
                    var pr = p.w / T[p.t].cap;
                    if (pr < THR[c.thr]) dryAny = true;
                    if (pr > 0.75) wetAny = true;
                }
                c.open = dryAny && !wetAny;
            }
            /* Regen */
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (c && c.t === 'rain') c.w = Math.min(T.rain.cap, c.w + 0.05);
            }
            /* Ausgleich zwischen benachbarten Leitungen (Druck = Fuellstand) */
            delta.fill(0);
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                a = grid[y][x]; if (!conds(a)) continue;
                for (d = 0; d < 2; d++) {
                    b = at(x + DIRS[d][0], y + DIRS[d][1]); if (!conds(b)) continue;
                    var ca = capOf(a), cb = capOf(b);
                    var f = (a.w / ca - b.w / cb) * Math.min(ca, cb) * 0.3;
                    if (f > 0.5) f = 0.5; else if (f < -0.5) f = -0.5;
                    if (f > 0) f = Math.min(f, a.w); else f = -Math.min(-f, b.w);
                    delta[y * COLS + x] -= f;
                    delta[(y + DIRS[d][1]) * COLS + x + DIRS[d][0]] += f;
                }
            }
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (c && CONDUIT[c.t]) c.w = Math.min(capOf(c), Math.max(0, c.w + delta[y * COLS + x]));
            }
            /* Pumpen */
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (!c || c.t !== 'pump') continue;
                d = DIRS[c.dir];
                a = at(x - d[0], y - d[1]); b = at(x + d[0], y + d[1]);
                c.run = 0;
                if (conds(a) && conds(b)) {
                    var amt = Math.min(a.w, 1.5, capOf(b) - b.w);
                    if (amt > 0.001) { a.w -= amt; b.w += amt; c.run = 1; }
                }
            }
            /* Tropfer geben an Pflanzen ab */
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (!c || c.t !== 'drip') continue;
                c.run = 0;
                var best = null, bestR = 2;
                for (d = 0; d < 4; d++) {
                    n = at(x + DIRS[d][0], y + DIRS[d][1]);
                    if (n && PLANTS[n.t] && n.w < T[n.t].cap) {
                        var rr2 = n.w / T[n.t].cap;
                        if (rr2 < bestR) { bestR = rr2; best = n; }
                    }
                }
                if (best && c.w > 0.001) {
                    var m = Math.min(c.w, 0.1, T[best.t].cap - best.w);
                    if (m > 0) { c.w -= m; best.w += m; c.run = 1; }
                }
            }
            /* Pflanzen */
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) {
                c = grid[y][x]; if (!c || !PLANTS[c.t]) continue;
                var r, gain = 0;
                if (c.t === 'fern') {
                    c.w = Math.max(0, c.w - 0.025); r = c.w / 10;
                    if (r >= 0.4) { c.st = 'ok'; gain = 0.5; } else c.st = 'dry';
                } else {
                    c.w = Math.max(0, c.w - 0.008); r = c.w / 10;
                    if (r < 0.25) { c.st = 'dry'; gain = 0; }
                    else if (r > 0.85) { c.st = 'wet'; gain = -0.3; }
                    else { c.st = 'ok'; gain = 0.2; }
                }
                c.g = Math.max(0, c.g + gain);
                if (c.g >= 100) {
                    var pay = c.t === 'fern' ? 6 : 25;
                    coins += pay; c.g = 25; c.bl = 1;
                    floaters.push({ x: x + 0.5, y: y + 0.2, txt: '+' + pay, t: 0 });
                    if (c.t === 'orch') everOrch = true;
                }
            }
        }

        /* ---------- Eingabe ---------- */
        function cellAt(ev) {
            var r = canvas.getBoundingClientRect();
            var gx = Math.floor((ev.clientX - r.left - ox) / cs), gy = Math.floor((ev.clientY - r.top - oy) / cs);
            return (gx >= 0 && gy >= 0 && gx < COLS && gy < ROWS) ? [gx, gy] : null;
        }
        function interact(c) {
            if (c.t === 'pump') c.dir = (c.dir + 1) & 3;
            else if (c.t === 'valve') c.thr = (c.thr + 1) % 3;
        }
        function apply(x, y, first) {
            var c = grid[y][x];
            if (sel === 'hand') { if (first && c) interact(c); return; }
            if (sel === 'erase') { if (c) { coins += Math.floor(T[c.t].c / 2); grid[y][x] = null; } return; }
            if (c) { if (first && c.t === sel) interact(c); return; }
            if (coins < T[sel].c) { if (first) { coinsEl.classList.remove('shake'); void coinsEl.offsetWidth; coinsEl.classList.add('shake'); } return; }
            coins -= T[sel].c; grid[y][x] = mk(sel);
        }
        var down = false, lastKey = '';
        canvas.addEventListener('pointerdown', function (ev) {
            var p = cellAt(ev); if (!p) return;
            down = true; lastKey = p[0] + ',' + p[1]; canvas.setPointerCapture(ev.pointerId);
            apply(p[0], p[1], true); ev.preventDefault();
        });
        canvas.addEventListener('pointermove', function (ev) {
            if (!down) return;
            var p = cellAt(ev); if (!p) return;
            var k = p[0] + ',' + p[1]; if (k === lastKey) return;
            lastKey = k;
            if (sel === 'pipe' || sel === 'erase') apply(p[0], p[1], false);
        });
        function up() { down = false; }
        canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);

        /* ---------- Bedienleiste ---------- */
        var btns = {};
        ORDER.forEach(function (k) {
            var b = document.createElement('button'); b.type = 'button';
            var name = k === 'hand' ? 'Hand' : k === 'erase' ? 'Abriss' : T[k].n;
            var sub = k === 'hand' ? 'drehen' : k === 'erase' ? '50 % zurück' : T[k].c + ' Mz.';
            b.innerHTML = '<span>' + name + '</span><small>' + sub + '</small>';
            b.setAttribute('aria-pressed', k === sel ? 'true' : 'false');
            b.addEventListener('click', function () { sel = k; refreshUi(true); });
            toolsEl.appendChild(b); btns[k] = b;
        });
        function refreshUi(full) {
            coinsEl.textContent = Math.floor(coins);
            ORDER.forEach(function (k) {
                var b = btns[k];
                if (full) b.setAttribute('aria-pressed', k === sel ? 'true' : 'false');
                b.classList.toggle('off', !!T[k] && coins < T[k].c);
            });
            hintEl.innerHTML = hintText();
        }
        function count(t) { var n = 0; for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) { var c = grid[y][x]; if (c && c.t === t) n++; } return n; }
        function hintText() {
            if (sel !== 'hand' && sel !== 'erase') return '<b>' + T[sel].n + ':</b> ' + T[sel].d;
            if (sel === 'erase') return 'Antippen oder ziehen entfernt Bauteile; die Hälfte der Münzen kommt zurück.';
            var wet = false, dry = false;
            for (var y = 0; y < ROWS; y++) for (var x = 0; x < COLS; x++) { var c = grid[y][x]; if (c && c.t === 'orch' && c.st === 'wet') wet = true; if (c && PLANTS[c.t] && c.st === 'dry' && c.w < 0.5) dry = true; }
            if (wet) return 'Eine Orchidee steht im Nassen und fault. Ein Sensor-Ventil direkt vor dem Tropfer begrenzt die Wassermenge.';
            if (count('rain') === 0) return 'Start: Regenfänger (25) wählen und aufs Feld tippen. Er sammelt Wasser.';
            if (count('drip') === 0) return 'Zieh ein Rohr vom Regenfänger weg und setz an das Ende einen Tropfer (5).';
            if (count('fern') + count('orch') === 0) return 'Setz eine Pflanze direkt neben den Tropfer: Farn (10) für den Anfang.';
            if (!everOrch && count('orch') === 0) return 'Sobald du 40 Münzen hast: Orchidee. Sie mag es nicht nass. Ein Sensor-Ventil (20) zwischen Rohr und Tropfer hält sie im Bereich.';
            if (dry) return 'Eine Pflanze bekommt zu wenig Wasser: mehr Regenfänger oder kürzere Leitungen. Tank plus Pumpe gleicht Flaute aus.';
            return 'Weiter ausbauen: mehr Pflanzen, mehr Regenfänger, Tank und Pumpe für lange Leitungen. Die Bauteile sollen später echt im Shop stehen (<a href="orchideen.html">Orchideen-System</a>).';
        }

        /* ---------- Zeichnen ---------- */
        function readColors() {
            var s = getComputedStyle(document.documentElement);
            ['bg', 'surface', 'surface2', 'text', 'muted', 'border', 'blue', 'red', 'ochre', 'green', 'pipe'].forEach(function (k) { col[k] = s.getPropertyValue('--' + k).trim(); });
        }
        function resize() {
            var m = canvas.parentElement; W = m.clientWidth; H = m.clientHeight; dpr = Math.min(window.devicePixelRatio || 1, 2.5);
            canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
            cs = Math.max(16, Math.min(Math.floor(Math.min((W - 12) / COLS, (H - 8) / ROWS)), 64));
            ox = Math.round((W - cs * COLS) / 2); oy = Math.round((H - cs * ROWS) / 2);
        }
        function link(x, y, d) {
            var n = at(x + DIRS[d][0], y + DIRS[d][1]);
            if (!n) return false;
            if (CONDUIT[n.t]) return true;
            if (n.t === 'pump') return (n.dir & 1) === (d & 1);
            return false;
        }
        function stroke(c, w, cx, cy, links, color, alpha) {
            ctx.lineCap = 'round'; ctx.lineWidth = w; ctx.strokeStyle = color; ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.moveTo(cx, cy); ctx.lineTo(cx, cy);
            for (var d = 0; d < 4; d++) if (links[d]) { ctx.moveTo(cx, cy); ctx.lineTo(cx + DIRS[d][0] * cs / 2, cy + DIRS[d][1] * cs / 2); }
            ctx.stroke(); ctx.globalAlpha = 1;
        }
        function drawConduit(c, x, y, cx, cy) {
            var links = [link(x, y, 0), link(x, y, 1), link(x, y, 2), link(x, y, 3)];
            stroke(c, cs * 0.34, cx, cy, links, col.pipe, 1);
            var r = c.w / capOf(c);
            if (r > 0.02) stroke(c, cs * 0.2, cx, cy, links, col.blue, 0.3 + 0.7 * Math.min(1, r));
        }
        function txt(s, cx, cy, size, color) {
            ctx.fillStyle = color; ctx.font = '600 ' + size + 'px Poppins, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(s, cx, cy);
        }
        function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
        function drawCell(c, x, y, t) {
            var cx = ox + (x + 0.5) * cs, cy = oy + (y + 0.5) * cs, k;
            if (c.t === 'pipe') { drawConduit(c, x, y, cx, cy); return; }
            if (c.t === 'valve') {
                drawConduit(c, x, y, cx, cy);
                ctx.beginPath(); ctx.arc(cx, cy, cs * 0.24, 0, 6.2832); ctx.fillStyle = c.open ? col.green : col.surface2; ctx.fill();
                ctx.lineWidth = 2; ctx.strokeStyle = c.open ? col.green : col.muted; ctx.stroke();
                txt(String(Math.round(THR[c.thr] * 100)), cx, cy + 0.5, cs * 0.2, c.open ? col.bg : col.text);
                return;
            }
            if (c.t === 'drip') {
                drawConduit(c, x, y, cx, cy);
                for (k = 0; k < 4; k++) {
                    var n = at(x + DIRS[k][0], y + DIRS[k][1]);
                    if (n && PLANTS[n.t]) {
                        var ph = c.run ? ((t * 2 + k * 0.3) % 1) : 0.4;
                        ctx.beginPath(); ctx.arc(cx + DIRS[k][0] * cs * (0.3 + 0.18 * ph), cy + DIRS[k][1] * cs * (0.3 + 0.18 * ph), cs * 0.07, 0, 6.2832);
                        ctx.fillStyle = col.blue; ctx.globalAlpha = c.run ? 1 - ph * 0.6 : 0.35; ctx.fill(); ctx.globalAlpha = 1;
                    }
                }
                return;
            }
            if (c.t === 'rain') {
                drawConduit(c, x, y, cx, cy);
                ctx.beginPath(); ctx.moveTo(cx - cs * 0.32, cy - cs * 0.22); ctx.lineTo(cx + cs * 0.32, cy - cs * 0.22); ctx.lineTo(cx + cs * 0.1, cy + cs * 0.12); ctx.lineTo(cx - cs * 0.1, cy + cs * 0.12); ctx.closePath();
                ctx.fillStyle = col.surface; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = col.text; ctx.lineJoin = 'round'; ctx.stroke();
                ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.5, cs * 0.04); ctx.strokeStyle = col.blue;
                for (k = 0; k < 3; k++) {
                    var ph2 = (t * 1.3 + k / 3) % 1, rx = cx + (k - 1) * cs * 0.2, ry = cy - cs * 0.5 + ph2 * cs * 0.3;
                    ctx.globalAlpha = 1 - ph2; ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx, ry + cs * 0.08); ctx.stroke();
                }
                ctx.globalAlpha = 1; return;
            }
            if (c.t === 'tank') {
                drawConduit(c, x, y, cx, cy);
                var bx = cx - cs * 0.4, by = cy - cs * 0.42, bw = cs * 0.8, bh = cs * 0.84;
                rr(bx, by, bw, bh, cs * 0.12); ctx.fillStyle = col.surface; ctx.fill();
                var r = c.w / 100;
                if (r > 0.01) { ctx.save(); rr(bx, by, bw, bh, cs * 0.12); ctx.clip(); ctx.fillStyle = col.blue; ctx.globalAlpha = 0.75; ctx.fillRect(bx, by + bh * (1 - r), bw, bh * r); ctx.restore(); ctx.globalAlpha = 1; }
                rr(bx, by, bw, bh, cs * 0.12); ctx.lineWidth = 2; ctx.strokeStyle = col.text; ctx.stroke();
                txt(String(Math.round(c.w)), cx, cy, cs * 0.24, col.text);
                return;
            }
            if (c.t === 'pump') {
                var d = DIRS[c.dir], L = [false, false, false, false];
                if (link(x, y, c.dir) || true) { L[c.dir] = link(x, y, c.dir); L[(c.dir + 2) & 3] = link(x, y, (c.dir + 2) & 3); }
                stroke(c, cs * 0.34, cx, cy, L, col.pipe, 1);
                rr(cx - cs * 0.3, cy - cs * 0.3, cs * 0.6, cs * 0.6, cs * 0.12); ctx.fillStyle = col.surface; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = c.run ? col.blue : col.muted; ctx.stroke();
                var ax = d[0], ay = d[1], px = -ay, py = ax, s = cs * 0.17, off = c.run ? Math.sin(t * 8) * cs * 0.03 : 0;
                ctx.beginPath(); ctx.moveTo(cx + ax * (s + off), cy + ay * (s + off)); ctx.lineTo(cx - ax * s + px * s, cy - ay * s + py * s); ctx.lineTo(cx - ax * s - px * s, cy - ay * s - py * s); ctx.closePath();
                ctx.fillStyle = c.run ? col.blue : col.muted; ctx.fill();
                return;
            }
            if (PLANTS[c.t]) drawPlant(c, cx, cy, t);
        }
        function drawPlant(c, cx, cy, t) {
            var R = cs * 0.42, i;
            ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fillStyle = col.surface; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = col.border; ctx.stroke();
            var r = Math.min(1, c.w / 10);
            if (r > 0.01) { ctx.beginPath(); ctx.arc(cx, cy, R, -1.5708, -1.5708 + 6.2832 * r); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = col.blue; ctx.stroke(); }
            var s = 0.45 + 0.55 * c.g / 100;
            var leaf = c.st === 'ok' ? col.green : (c.st === 'dry' ? '#b59a4a' : '#8a5a7a');
            var sway = Math.sin(t * 1.5 + cx) * 0.05, droop = c.st === 'dry' ? 0.3 : 0;
            ctx.lineCap = 'round';
            if (c.t === 'fern') {
                ctx.lineWidth = Math.max(2, cs * 0.07); ctx.strokeStyle = leaf;
                for (i = 0; i < 5; i++) {
                    var a = (i - 2) * 0.5 + sway, L = R * 0.85 * s;
                    var ex = cx + Math.sin(a) * L, ey = cy + R * 0.3 - Math.cos(a) * L + droop * L * Math.abs(Math.sin(a)) * 1.5;
                    ctx.beginPath(); ctx.moveTo(cx, cy + R * 0.3); ctx.quadraticCurveTo(cx + Math.sin(a) * L * 0.3, cy + R * 0.3 - Math.cos(a) * L * 0.9, ex, ey); ctx.stroke();
                }
            } else {
                ctx.lineWidth = Math.max(2, cs * 0.06); ctx.strokeStyle = leaf;
                var tx = cx + Math.sin(sway * 3) * R * 0.2, ty = cy - R * 0.55 * s + droop * R * 0.3;
                ctx.beginPath(); ctx.moveTo(cx, cy + R * 0.35); ctx.quadraticCurveTo(cx, cy, tx, ty); ctx.stroke();
                for (i = -1; i <= 1; i += 2) { ctx.beginPath(); ctx.ellipse(cx + i * R * 0.35, cy + R * 0.3, R * 0.32 * s, R * 0.12 * s, i * 0.5 + droop * i, 0, 6.2832); ctx.fillStyle = leaf; ctx.fill(); }
                var fl = c.g > 90 ? 3 : c.g > 65 ? 2 : c.g > 40 ? 1 : 0, fc = c.st === 'wet' ? '#8a5a7a' : '#f4d9ea';
                for (i = 0; i < fl; i++) {
                    var fx = tx + (i - (fl - 1) / 2) * R * 0.4, fy = ty - R * 0.05 * i, pr = R * 0.17;
                    for (var k = 0; k < 5; k++) { var pa = k * 1.2566 + i; ctx.beginPath(); ctx.ellipse(fx + Math.cos(pa) * pr, fy + Math.sin(pa) * pr, pr * 0.9, pr * 0.6, pa, 0, 6.2832); ctx.fillStyle = fc; ctx.fill(); }
                    ctx.beginPath(); ctx.arc(fx, fy, pr * 0.45, 0, 6.2832); ctx.fillStyle = col.ochre; ctx.fill();
                }
            }
            if (c.bl > 0) { ctx.beginPath(); ctx.arc(cx, cy, R * (1 + (1 - c.bl) * 0.5), 0, 6.2832); ctx.lineWidth = 3; ctx.strokeStyle = col.ochre; ctx.globalAlpha = c.bl; ctx.stroke(); ctx.globalAlpha = 1; }
        }
        function draw(t, dt) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
            rr(ox - 4, oy - 4, cs * COLS + 8, cs * ROWS + 8, 14); ctx.fillStyle = col.surface2; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = col.border; ctx.stroke();
            ctx.strokeStyle = col.border; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath();
            for (var i = 1; i < COLS; i++) { ctx.moveTo(ox + i * cs + 0.5, oy); ctx.lineTo(ox + i * cs + 0.5, oy + ROWS * cs); }
            for (i = 1; i < ROWS; i++) { ctx.moveTo(ox, oy + i * cs + 0.5); ctx.lineTo(ox + COLS * cs, oy + i * cs + 0.5); }
            ctx.stroke(); ctx.globalAlpha = 1;
            var x, y, c;
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { c = grid[y][x]; if (c && CONDUIT[c.t] && c.t !== 'tank') drawCell(c, x, y, t); }
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { c = grid[y][x]; if (c && (!CONDUIT[c.t] || c.t === 'tank')) drawCell(c, x, y, t); }
            for (y = 0; y < ROWS; y++) for (x = 0; x < COLS; x++) { c = grid[y][x]; if (c && c.bl > 0) c.bl = Math.max(0, c.bl - dt * 1.5); }
            for (i = floaters.length - 1; i >= 0; i--) {
                var f = floaters[i]; f.t += dt;
                if (f.t > 1.4) { floaters.splice(i, 1); continue; }
                ctx.globalAlpha = 1 - f.t / 1.4; txt(f.txt, ox + f.x * cs, oy + (f.y - f.t * 0.8) * cs, cs * 0.34, col.ochre); ctx.globalAlpha = 1;
            }
        }

        /* ---------- Hauptschleife ---------- */
        var acc = 0, last = 0, uiT = 0, saveT = 0;
        function frame(now) {
            var dt = last ? Math.min(0.5, (now - last) / 1000) : 0; last = now;
            acc += dt; var n = 0;
            while (acc >= STEP && n < 6) { step(); acc -= STEP; n++; }
            if (acc > STEP * 6) acc = 0;
            draw(now / 1000, dt);
            uiT += dt; saveT += dt;
            if (uiT > 0.25) { uiT = 0; refreshUi(false); }
            if (saveT > 5) { saveT = 0; save(); }
            requestAnimationFrame(frame);
        }
        document.getElementById('reset').addEventListener('click', function (e) {
            e.preventDefault();
            if (window.confirm('Spielstand löschen und neu starten?')) { reset(); refreshUi(true); }
        });
        window.addEventListener('resize', resize);
        window.addEventListener('pagehide', save);
        document.addEventListener('visibilitychange', function () { if (document.hidden) save(); else last = 0; });
        var mq = window.matchMedia('(prefers-color-scheme: dark)');
        if (mq.addEventListener) mq.addEventListener('change', readColors);

        readColors(); load(); resize(); refreshUi(true);
        window.__spiel = { grid: function () { return grid; }, step: step, coins: function () { return coins; }, setCoins: function (v) { coins = v; }, place: function (x, y, t, o) { var c = mk(t); if (o) for (var k in o) c[k] = o[k]; grid[y][x] = c; } };
        requestAnimationFrame(frame);
    })();
