/* CPU simulator engine: pure logic, no DOM. Works in browsers and in node (for tests).
 *
 * Behaviour is taken from the original CPU-OS Simulator's help files (instruction set + lab sheets).
 * Things the help files do NOT specify are marked ASSUMPTION so they can be checked against the original.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CPUEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NUM_REGS = 16; // ASSUMPTION: R00..R15 (the original shows a register drop-down; exact count unknown)
  const MNEMONICS = {
    // name: [min operands, max operands]
    MOV: [2, 2], LDB: [2, 2], LDW: [2, 2], STB: [2, 2], STW: [2, 2], PSH: [1, 1], POP: [1, 1],
    ADD: [2, 2], SUB: [2, 2], MUL: [2, 2], DIV: [2, 2], CMP: [2, 2],
    JMP: [1, 1], JLT: [1, 1], JGT: [1, 1], JEQ: [1, 1], JNE: [1, 1],
    MSF: [0, 0], CAL: [1, 1], RET: [0, 0], SWI: [0, 1], HLT: [0, 0],
    IN: [1, 2], OUT: [2, 2],
  };

  class AsmError extends Error {
    constructor(msg, line) { super(line ? `Line ${line}: ${msg}` : msg); this.line = line; }
  }

  // ---------- parsing ----------
  function parseNumber(s) {
    // decimal, or hex written the simulator's way: h41 (also accepts 0x41)
    if (/^-?\d+$/.test(s)) return parseInt(s, 10);
    let m = /^(-?)h([0-9a-f]+)$/i.exec(s) || /^(-?)0x([0-9a-f]+)$/i.exec(s);
    if (m) return (m[1] ? -1 : 1) * parseInt(m[2], 16);
    return null;
  }

  function parseOperand(raw, line) {
    const s = raw.trim();
    if (!s) throw new AsmError('Empty operand', line);
    let m;
    if (s[0] === '#') {
      const n = parseNumber(s.slice(1));
      if (n === null) throw new AsmError(`Bad number "${s}"`, line);
      return { mode: 'imm', v: n };
    }
    if ((m = /^@R(\d{1,2})$/i.exec(s))) return { mode: 'regind', v: regIndex(m[1], line) };
    if (/^@/.test(s)) {
      const rest = s.slice(1);
      if (rest[0] === '$') return { mode: 'memind', label: rest.slice(1) };
      const n = parseNumber(rest);
      if (n === null) throw new AsmError(`Bad operand "${s}"`, line);
      return { mode: 'memind', v: n };
    }
    if ((m = /^R(\d{1,2})$/i.exec(s))) return { mode: 'reg', v: regIndex(m[1], line) };
    if (/^SP$/i.test(s)) return { mode: 'reg', v: 'SP' };
    if (s[0] === '$') return { mode: 'mem', label: s.slice(1) }; // label -> address
    const n = parseNumber(s);
    if (n === null) throw new AsmError(`Bad operand "${s}"`, line);
    return { mode: 'mem', v: n };
  }

  function regIndex(str, line) {
    const i = parseInt(str, 10);
    if (i >= NUM_REGS) throw new AsmError(`No register R${str} (R00..R${String(NUM_REGS - 1).padStart(2, '0')})`, line);
    return i;
  }

  /** Assemble source text. Returns {instrs, labels}. Addresses are logical: base + index. */
  function assemble(source, base = 0) {
    const instrs = [], labels = {};
    const lines = source.split(/\r?\n/);
    lines.forEach((full, li) => {
      const line = li + 1;
      let text = full.replace(/;.*$/, '').trim();
      while (text) {
        const m = /^([A-Za-z_][\w]*)(:?)\s*(.*)$/.exec(text);
        if (!m) throw new AsmError(`Cannot parse "${text}"`, line);
        const word = m[1].toUpperCase();
        // "Sub MOV #7, R01": a mnemonic-named label is fine if it has a colon or is followed by another instruction
        const nextWord = (/^([A-Za-z_]\w*)/.exec(m[3]) || [])[1];
        const isLabel = !MNEMONICS[word] || m[2] === ':' || (nextWord && MNEMONICS[nextWord.toUpperCase()]);
        if (!isLabel) {
          const [lo, hi] = MNEMONICS[word];
          const ops = m[3] ? splitOperands(m[3]) : [];
          if (ops.length < lo || ops.length > hi) {
            throw new AsmError(`${word} takes ${lo === hi ? lo : lo + '-' + hi} operand(s), got ${ops.length}`, line);
          }
          instrs.push({ op: word, ops: ops.map(o => parseOperand(o, line)), line });
          text = '';
        } else {
          if (labels[m[1]] !== undefined) throw new AsmError(`Label "${m[1]}" defined twice`, line);
          labels[m[1]] = base + instrs.length;
          text = m[3].trim();
        }
      }
    });
    // resolve $labels
    for (const ins of instrs) for (const o of ins.ops) {
      if (o.label !== undefined) {
        if (labels[o.label] === undefined) throw new AsmError(`Unknown label "${o.label}"`, ins.line);
        o.v = labels[o.label];
      }
    }
    for (const ins of instrs) validate(ins);
    return { instrs, labels, base };
  }

  function splitOperands(s) { return s.split(',').map(x => x.trim()).filter(x => x !== ''); }

  function validate(ins) {
    const [a, b] = ins.ops, op = ins.op, bad = m => { throw new AsmError(`${op}: ${m}`, ins.line); };
    const isDst = o => o.mode === 'reg';
    if (op === 'MOV' && !isDst(b)) bad('destination must be a register');
    if (['ADD', 'SUB', 'MUL', 'DIV'].includes(op) && !isDst(b)) bad('destination must be a register');
    if (op === 'CMP' && !(b.mode === 'reg')) bad('operand 2 must be a register');
    if ((op === 'LDB' || op === 'LDW') && (!isDst(b) || a.mode === 'imm' || a.mode === 'reg')) bad('use LDB <memory>, <register>');
    if ((op === 'STB' || op === 'STW') && (b.mode === 'imm' || b.mode === 'reg')) bad('destination must be a memory location');
    if (op === 'POP' && !isDst(a)) bad('operand must be a register');
    if (['JMP', 'JLT', 'JGT', 'JEQ', 'JNE', 'CAL'].includes(op) && a.mode !== 'mem' && a.mode !== 'imm') bad('operand must be an address or $label');
    if (op === 'IN' && !(a.mode === 'reg' || a.mode === 'mem' || a.mode === 'regind')) bad('operand 1 must be a register or memory location');
  }

  function fmtOperand(o) {
    switch (o.mode) {
      case 'imm': return '#' + o.v;
      case 'reg': return o.v === 'SP' ? 'SP' : 'R' + String(o.v).padStart(2, '0');
      case 'regind': return '@R' + String(o.v).padStart(2, '0');
      case 'mem': return String(o.v);
      case 'memind': return '@' + o.v;
    }
  }
  function fmtInstr(ins) { return ins.ops.length ? `${ins.op} ${ins.ops.map(fmtOperand).join(', ')}` : ins.op; }

  // ---------- CPU ----------
  class CPU {
    constructor(opts = {}) {
      this.memSize = opts.memSize || 256;   // data memory bytes (the original default shows Size: 256)
      this.stackSize = opts.stackSize || 256;
      this.reset();
    }

    reset() {
      this.regs = new Array(NUM_REGS).fill(0);
      this.data = new Uint8Array(this.memSize);
      this.stack = [];
      this.pc = 0;               // index into program (logical address = base + pc)
      this.z = false; this.n = false;
      this.msf = false;
      this.halted = false; this.waiting = false; this.error = null;
      this.output = ''; this.input = [];
      this.cycles = 0; this.swis = [];
      this.lastReg = null; this.lastMem = null;
    }

    load(prog) { this.prog = prog; this.base = prog.base; this.pc = 0; this.halted = false; this.error = null; this.waiting = false; }
    get program() { return this.prog ? this.prog.instrs : []; }
    get sp() { return this.stack.length; }
    get logicalPC() { return this.base + this.pc; }

    fail(msg) { this.error = msg; this.halted = true; throw new Error(msg); }

    // --- register / memory helpers ---
    getReg(i) { return i === 'SP' ? this.stack.length : this.regs[i]; }
    setReg(i, v) {
      if (i === 'SP') this.fail('SP cannot be written directly');
      this.regs[i] = v | 0; this.lastReg = i;
    }
    checkAddr(a, size) {
      if (!Number.isInteger(a) || a < 0 || a + size > this.memSize) this.fail(`Memory access out of range: address ${a}`);
    }
    readByte(a) { this.checkAddr(a, 1); this.lastMem = a; return this.data[a]; }
    writeByte(a, v) { this.checkAddr(a, 1); this.lastMem = a; this.data[a] = v & 0xFF; }
    // ASSUMPTION: words are 2 bytes, little-endian, signed 16-bit
    readWord(a) { this.checkAddr(a, 2); this.lastMem = a; return ((this.data[a] | (this.data[a + 1] << 8)) << 16) >> 16; }
    writeWord(a, v) { this.checkAddr(a, 2); this.lastMem = a; this.data[a] = v & 0xFF; this.data[a + 1] = (v >> 8) & 0xFF; }

    // address an operand refers to (memory operands only)
    addr(o) {
      switch (o.mode) {
        case 'mem': return o.v;
        case 'regind': return this.getReg(o.v);
        case 'memind': return this.readWord(o.v);
        default: return this.fail('Operand is not a memory location');
      }
    }
    // value of an operand for non-sized instructions (memory operands are word accesses)
    val(o) {
      switch (o.mode) {
        case 'imm': return o.v;
        case 'reg': return this.getReg(o.v);
        default: return this.readWord(this.addr(o));
      }
    }

    // --- execution ---
    /** Execute the instruction at program index `i` as if the CPU fetched it. */
    exec(ins) {
      const [a, b] = ins.ops;
      let next = this.pc + 1;
      switch (ins.op) {
        case 'MOV': this.setReg(b.v, this.val(a)); break;
        case 'LDB': this.setReg(b.v, this.readByte(this.addr(a))); break;
        case 'LDW': this.setReg(b.v, this.readWord(this.addr(a))); break;
        case 'STB': this.writeByte(this.addr(b), this.val(a)); break;
        case 'STW': this.writeWord(this.addr(b), this.val(a)); break;
        case 'PSH':
          if (this.stack.length >= this.stackSize) this.fail('Stack overflow');
          this.stack.push(this.val(a) | 0); break;
        case 'POP':
          // The lab asks what happens when the stack is empty (step 21); the original's behaviour is unverified.
          if (!this.stack.length) this.fail('Stack underflow: POP on an empty stack');
          this.setReg(a.v, this.stack.pop()); break;
        case 'ADD': this.setReg(b.v, this.getReg(b.v) + this.val(a)); break;
        case 'SUB': this.setReg(b.v, this.getReg(b.v) - this.val(a)); break;
        case 'MUL': this.setReg(b.v, Math.imul(this.getReg(b.v), this.val(a))); break;
        case 'DIV': {
          const d = this.val(a);
          if (d === 0) this.fail('Division by zero');
          this.setReg(b.v, Math.trunc(this.getReg(b.v) / d)); break;
        }
        case 'CMP': { // compares operand 2 against operand 1
          const x = this.val(a), y = this.getReg(b.v);
          this.z = y === x; this.n = y < x; break;
        }
        case 'JMP': next = this.target(a); break;
        case 'JLT': if (this.n) next = this.target(a); break;
        case 'JGT': if (!this.z && !this.n) next = this.target(a); break;
        case 'JEQ': if (this.z) next = this.target(a); break;
        // The help file's JNE text is copy-pasted from JLT. The lab (loop until equal) needs "jump if Z clear".
        case 'JNE': if (!this.z) next = this.target(a); break;
        case 'MSF': this.msf = true; break;
        case 'CAL':
          if (!this.msf) this.fail('CAL must be preceded by MSF');
          if (this.stack.length >= this.stackSize) this.fail('Stack overflow');
          this.msf = false;
          this.stack.push(this.base + this.pc + 1); // return address (logical)
          next = this.target(a); break;
        case 'RET':
          if (!this.stack.length) this.fail('RET with an empty stack');
          next = this.stack.pop() - this.base; break;
        case 'SWI': this.swis.push(a ? this.val(a) : 0); break; // OS services arrive with the OS simulator part
        case 'HLT': this.halted = true; next = this.pc; break;
        case 'IN': {
          if (!this.input.length) { this.waiting = true; return false; } // stall until input arrives
          this.waiting = false;
          const ch = this.input.shift();
          if (a.mode === 'reg') this.setReg(a.v, ch); else this.writeByte(this.addr(a), ch);
          break;
        }
        case 'OUT': { // OUT <address of string>, <device>; device 0 = console
          if (this.val(b) === 0 || b.mode === 'mem' && b.v === 0) {
            let p = this.addr(a), s = '';
            for (let k = 0; k < this.memSize; k++) { const c = this.readByte(p + k); if (!c) break; s += String.fromCharCode(c); }
            this.output += s;
          }
          break;
        }
        default: this.fail('Unknown instruction ' + ins.op);
      }
      this.pc = next;
      this.cycles++;
      return true;
    }
    target(o) { const t = o.v - this.base; if (t < 0 || t > this.program.length) this.fail(`Jump to address ${o.v} is outside the program`); return t; }

    /** Run exactly one instruction. Returns false when halted/stalled/errored. */
    step() {
      if (this.halted) return false;
      try {
        const ins = this.program[this.pc];
        if (!ins) this.fail('Ran past the end of the program (a program must end with HLT)');
        return this.exec(ins);
      } catch (e) { if (!this.error) throw e; return false; }
    }
    /** Execute one chosen instruction without fetching (double-click in the original); PC only moves for jumps/calls. */
    execAt(index) {
      const keep = this.pc, ins = this.program[index];
      if (!ins) return false;
      this.pc = index;
      let ok = false;
      try { ok = this.exec(ins); } catch (e) { if (!this.error) throw e; }
      if (!['JMP', 'JLT', 'JGT', 'JEQ', 'JNE', 'CAL', 'RET'].includes(ins.op) || this.error) this.pc = keep;
      return ok;
    }
    run(maxSteps = 100000) {
      let n = 0;
      while (n < maxSteps && this.step()) n++;
      return n;
    }
  }

  return { CPU, assemble, fmtInstr, fmtOperand, AsmError, NUM_REGS, MNEMONICS };
});
