'use strict';
const { CPU, assemble, fmtInstr, NUM_REGS, AsmError } = CPUEngine;
const $ = id => document.getElementById(id);
const cpu = new CPU();
let prog = null, hex = false, timer = null, lastIdx = -1;
const STORE = 'cpuosim.programs.v1';

const EXAMPLE = `; Fill memory with A..N, then print it.
        MOV #16, R03
        MOV #h41, R04
Label3  STB R04, @R03
        ADD #1, R03
        ADD #1, R04
        CMP #h4F, R04
        JNE $Label3
        STB #0, @R03      ; end of string
        OUT 16, 0
        HLT
`;

// ---------- program loading ----------
function loadProgram() {
  stop();
  $('asmerr').hidden = true;
  try {
    prog = assemble($('src').value, Math.max(0, parseInt($('pbase').value, 10) || 0));
  } catch (e) {
    if (!(e instanceof AsmError)) throw e;
    $('asmerr').textContent = e.message; $('asmerr').hidden = false; return;
  }
  const input = cpu.input;
  cpu.reset(); cpu.input = input;
  cpu.load(prog);
  lastIdx = -1;
  if (!prog.instrs.length || prog.instrs[prog.instrs.length - 1].op !== 'HLT')
    note('Warning: the last instruction should be HLT.');
  renderAll();
}
function note(msg) { $('status').textContent = msg; }

// ---------- running ----------
function stepOnce() {
  if (!prog) return false;
  const before = cpu.pc;
  const ok = cpu.step();
  lastIdx = before;
  renderAll();
  return ok;
}
function run() {
  if (!prog || timer) return;
  const speed = +$('speed').value;
  const delay = Math.max(0, Math.round(500 * Math.pow(1 - speed / 100, 2)));
  const batch = speed > 90 ? 200 : 1;
  timer = setInterval(() => {
    let ok = true;
    for (let i = 0; i < batch && ok; i++) { const b = cpu.pc; ok = cpu.step(); lastIdx = b; }
    renderAll();
    if (!ok) stop();
  }, delay || 1);
}
function stop() { if (timer) { clearInterval(timer); timer = null; } }

// ---------- rendering ----------
const fmt = v => hex ? (v < 0 ? '-' : '') + 'h' + Math.abs(v).toString(16).toUpperCase() : String(v);
const pad = (n, w = 4) => String(n).padStart(w, '0');

function renderAll() { renderInstr(); renderRegs(); renderStack(); renderData(); renderConsole(); renderStatus(); }

function renderInstr() {
  const tb = $('itable').tBodies[0]; tb.textContent = '';
  (prog ? prog.instrs : []).forEach((ins, i) => {
    const tr = document.createElement('tr');
    if (i === cpu.pc && !cpu.halted) tr.className = 'pc'; else if (i === lastIdx) tr.className = 'last';
    tr.innerHTML = `<td>----</td><td>${pad(cpu.base + i)}</td><td>${fmtInstr(ins)}</td>`;
    tr.ondblclick = () => { stop(); cpu.execAt(i); lastIdx = i; renderAll(); };
    tb.appendChild(tr);
  });
  const pcRow = tb.querySelector('tr.pc'); if (pcRow) pcRow.scrollIntoView({ block: 'nearest' });
}

function renderRegs() {
  const tb = $('rtable').tBodies[0]; tb.textContent = '';
  const row = (name, val, idx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${name}</td><td class="edit${cpu.lastReg === idx ? ' hot' : ''}"></td>`;
    const td = tr.children[1];
    if (idx === 'PC' || idx === 'SP') td.textContent = fmt(val);
    else {
      const inp = document.createElement('input'); inp.value = fmt(val);
      inp.onchange = () => { const n = parseNum(inp.value); if (n !== null) { cpu.regs[idx] = n | 0; } renderRegs(); };
      td.appendChild(inp);
    }
    tb.appendChild(tr);
  };
  cpu.regs.forEach((v, i) => row('R' + pad(i, 2), v, i));
  row('SP', cpu.sp, 'SP'); row('PC', cpu.logicalPC, 'PC');
  $('fz').checked = cpu.z; $('fn').checked = cpu.n;
}
function parseNum(s) {
  s = s.trim(); const m = /^(-?)(?:h|0x)([0-9a-f]+)$/i.exec(s);
  if (m) return (m[1] ? -1 : 1) * parseInt(m[2], 16);
  return /^-?\d+$/.test(s) ? parseInt(s, 10) : null;
}

function renderStack() {
  const tb = $('stable').tBodies[0]; tb.textContent = '';
  for (let i = cpu.stack.length - 1; i >= 0; i--) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${i === cpu.stack.length - 1 ? 'TOS' : ''}</td><td>${pad(i, 3)}</td><td>${fmt(cpu.stack[i])}</td>`;
    tb.appendChild(tr);
  }
}

function renderData() {
  const tb = $('dtable').tBodies[0]; tb.textContent = '';
  for (let a = 0; a < cpu.memSize; a += 8) {
    const tr = document.createElement('tr');
    let cells = `<td>${pad(a)}</td>`, chars = '';
    for (let k = 0; k < 8; k++) {
      const b = cpu.data[a + k];
      cells += `<td class="${cpu.lastMem === a + k ? 'hot' : ''}">${b.toString(16).toUpperCase().padStart(2, '0')}</td>`;
      chars += b >= 32 && b < 127 ? String.fromCharCode(b).replace('<', '&lt;') : '.';
    }
    tr.innerHTML = cells + `<td>${chars}</td>`;
    tr.onclick = () => { $('daddr').value = a; };
    tb.appendChild(tr);
  }
}

function renderConsole() { const o = $('out'); if (o.textContent !== cpu.output) { o.textContent = cpu.output; o.scrollTop = o.scrollHeight; } }

function renderStatus() {
  if (!prog) return note('No program loaded');
  if (cpu.error) return note('Error: ' + cpu.error);
  if (cpu.halted) return note(`Halted after ${cpu.cycles} instructions.`);
  if (cpu.waiting) return note('Waiting for input (IN). Type in the console box and press Enter.');
  note(`Ready. PC=${cpu.logicalPC} · ${cpu.cycles} instructions executed`);
}

// ---------- saved programs (localStorage) ----------
const store = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (_) { return {}; } };
function refreshSaved() {
  const s = store(), sel = $('saved'); sel.textContent = '';
  const names = Object.keys(s);
  if (!names.length) sel.innerHTML = '<option value="">(no saved programs)</option>';
  names.forEach(n => { const o = document.createElement('option'); o.value = o.textContent = n; sel.appendChild(o); });
}
$('save').onclick = () => {
  const name = $('pname').value.trim() || 'Untitled', s = store();
  s[name] = { src: $('src').value, base: $('pbase').value };
  localStorage.setItem(STORE, JSON.stringify(s)); refreshSaved(); $('saved').value = name; note(`Saved "${name}".`);
};
$('open').onclick = () => {
  const n = $('saved').value, p = store()[n]; if (!p) return;
  $('pname').value = n; $('src').value = p.src; $('pbase').value = p.base; loadProgram();
};
$('del').onclick = () => {
  const n = $('saved').value, s = store(); if (!s[n]) return; delete s[n];
  localStorage.setItem(STORE, JSON.stringify(s)); refreshSaved();
};

// ---------- wiring ----------
$('load').onclick = loadProgram;
$('step').onclick = () => { stop(); stepOnce(); };
$('run').onclick = run;
$('stop').onclick = stop;
$('speed').oninput = () => { if (timer) { stop(); run(); } };
$('reset').onclick = () => { stop(); const i = cpu.input; cpu.reset(); cpu.input = i; if (prog) cpu.load(prog); lastIdx = -1; renderAll(); };
$('fmt').onclick = () => { hex = !hex; $('fmt').textContent = hex ? 'Hex' : 'Dec'; renderRegs(); renderStack(); };
$('fz').onchange = e => { cpu.z = e.target.checked; };
$('fn').onchange = e => { cpu.n = e.target.checked; };
$('push').onclick = () => { try { cpu.stack.push(parseInt($('sval').value, 10) | 0); } catch (_) {} renderStack(); renderRegs(); };
$('pop').onclick = () => { cpu.stack.pop(); renderStack(); renderRegs(); };
$('cclear').onclick = () => { cpu.output = ''; renderConsole(); };
function sendInput() {
  const t = $('cin').value; if (!t) return;
  for (const ch of t) cpu.input.push(ch.charCodeAt(0) & 0xFF);
  cpu.input.push(10); $('cin').value = '';
  if (cpu.waiting && prog) { cpu.waiting = false; run(); }
  renderStatus();
}
$('csend').onclick = sendInput;
$('cin').onkeydown = e => { if (e.key === 'Enter') sendInput(); };
$('dupd').onclick = () => {
  const a = parseInt($('daddr').value, 10) || 0, t = $('dtype').value, v = $('dval').value;
  const need = t === 'str' ? v.length + 1 : t === 'int' ? 2 : 1;
  if (a < 0 || a + need > cpu.memSize) return note(`Address ${a} is outside data memory (0..${cpu.memSize - 1}).`);
  try {
    if (t === 'str') { [...v].forEach((c, i) => cpu.writeByte(a + i, c.charCodeAt(0))); cpu.writeByte(a + v.length, 0); }
    else if (t === 'bool') cpu.writeByte(a, /^(1|true)$/i.test(v) ? 1 : 0);
    else if (t === 'byte') cpu.writeByte(a, parseNum(v) ?? 0);
    else cpu.writeWord(a, parseNum(v) ?? 0);
  } catch (e) { note(e.message); return; }
  renderData();
};

$('src').value = EXAMPLE;
refreshSaved();
loadProgram();
