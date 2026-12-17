// Run: node --test test/
// Cases come from the original lab sheets (Programming Model 1, Investigating CPU Instructions).
const test = require('node:test');
const assert = require('node:assert/strict');
const { CPU, assemble, fmtInstr } = require('../frontend/dist/engine.js');

function run(src, { input = [], base = 0, max = 10000 } = {}) {
  const cpu = new CPU();
  cpu.input = [...input];
  cpu.load(assemble(src, base));
  cpu.run(max);
  return cpu;
}

test('MOV and ADD (Programming Model 1, steps 1-8)', () => {
  const c = run('MOV #5, R00\nMOV #8, R01\nADD R00, R01\nHLT');
  assert.equal(c.regs[0], 5);
  assert.equal(c.regs[1], 13); // result lands in the destination register
});

test('PSH / POP and negative immediates', () => {
  const c = run('PSH #6\nPSH #-2\nPOP R02\nPOP R03\nHLT');
  assert.equal(c.regs[2], -2);
  assert.equal(c.regs[3], 6);
  assert.equal(c.sp, 0);
});

test('POP on an empty stack is an error (lab step 21; original behaviour unverified)', () => {
  const c = run('POP R01\nHLT');
  assert.match(c.error, /underflow/i);
  assert.equal(c.halted, true);
});

test('CMP flags: equal / op2 greater / op2 less', () => {
  let c = run('MOV #3, R02\nCMP #3, R02\nHLT');
  assert.deepEqual([c.z, c.n], [true, false]);
  c = run('MOV #5, R02\nCMP #3, R02\nHLT');  // R02 > 3: neither flag
  assert.deepEqual([c.z, c.n], [false, false]);
  c = run('MOV #1, R02\nCMP #3, R02\nHLT');  // R02 < 3: N
  assert.deepEqual([c.z, c.n], [false, true]);
});

test('Investigating CPU Instructions, step 1-2: 1+2 then three compares', () => {
  const c = new CPU();
  c.load(assemble('MOV #1, R01\nMOV #2, R02\nADD R01, R02\nCMP #3, R02\nCMP #1, R02\nCMP #4, R02\nHLT'));
  const flags = [];
  for (;;) { const ins = c.program[c.pc]; if (!c.step()) break; if (ins.op === 'CMP') flags.push([c.z, c.n]); }
  assert.deepEqual(flags, [[true, false], [false, false], [false, true]]);
});

test('loop with label + JLT (step 3): counts up to 3', () => {
  const c = run('MOV #0, R01\nLabel1 ADD #1, R01\nCMP #3, R01\nJLT $Label1\nHLT');
  assert.equal(c.regs[1], 3);
});

test('JEQ jumps back to first instruction when equal', () => {
  // R04 == R05 so CMP sets Z and JEQ goes back to 0; the counter in R06 stops the loop.
  const c = run('ADD #1, R06\nCMP #5, R07\nJEQ $Skip\nCMP R04, R05\nJEQ 0\nSkip HLT'.replace('CMP #5, R07', 'CMP #1, R07'), { max: 30 });
  // R07 = 0 so CMP #1,R07 -> N set, Z clear: JEQ not taken; R04==R05 -> Z set -> JEQ 0 loops
  assert.ok(c.regs[6] > 1, 'jumped back to the first instruction at least once');
});

test('JNE is "jump if Z clear" and JGT is "neither flag"', () => {
  let c = run('MOV #2, R01\nCMP #3, R01\nJNE $T\nMOV #99, R05\nT HLT');
  assert.equal(c.regs[5], 0); // not equal -> jumped over the MOV
  c = run('MOV #9, R01\nCMP #3, R01\nJGT $T\nMOV #99, R05\nT HLT');
  assert.equal(c.regs[5], 0);
});

test('direct addressing: STB / LDB (step 5), h prefix is hex', () => {
  const c = run('STB #h41, 16\nLDB 16, R03\nADD #1, R03\nSTB R03, 17\nHLT');
  assert.equal(c.data[16], 0x41);
  assert.equal(c.data[17], 0x42);
});

test('register indirect: fill memory with A..N (step 6)', () => {
  const c = run('MOV #16, R03\nMOV #h41, R04\nL3 STB R04, @R03\nADD #1, R03\nADD #1, R04\nCMP #h4F, R04\nJNE $L3\nHLT');
  const s = Array.from(c.data.slice(16, 30)).map(x => String.fromCharCode(x)).join('');
  assert.equal(s, 'ABCDEFGHIJKLMN');
});

test('memory indirect and words', () => {
  const c = run('STW #h1234, 100\nSTW #200, 102\nSTB #7, @102\nLDW 100, R01\nLDB @102, R02\nHLT');
  assert.equal(c.regs[1], 0x1234);
  assert.equal(c.regs[2], 7);
  assert.equal(c.data[200], 7);
});

test('subroutine: MSF + CAL + RET returns to the instruction after CAL', () => {
  const c = run('MSF\nCAL $Sub\nMOV #1, R02\nHLT\nSub MOV #7, R01\nRET');
  assert.equal(c.regs[1], 7);
  assert.equal(c.regs[2], 1);
  assert.equal(c.sp, 0);
});

test('CAL without MSF is an error', () => {
  const c = run('CAL $S\nHLT\nS RET');
  assert.match(c.error, /MSF/);
});

test('program with a base address: logical addresses and jumps', () => {
  const c = run('MOV #0, R01\nL ADD #1, R01\nCMP #4, R01\nJLT $L\nHLT', { base: 100 });
  assert.equal(c.regs[1], 4);
  assert.equal(c.logicalPC, 104);
});

test('OUT prints the string at an address; IN reads or stalls', () => {
  let c = new CPU();
  c.load(assemble('STB #h48, 120\nSTB #h69, 121\nOUT 120, 0\nMOV #120, R02\nOUT @R02, 0\nHLT'));
  c.run();
  assert.equal(c.output, 'HiHi');
  c = new CPU();
  c.load(assemble('IN R01, 0\nHLT'));
  c.run();
  assert.equal(c.waiting, true);        // no input yet: stalls, does not advance
  c.input.push(65); c.run();
  assert.equal(c.regs[1], 65);
  assert.equal(c.halted, true);
});

test('DIV / MUL / SUB and divide by zero', () => {
  let c = run('MOV #20, R01\nDIV #3, R01\nMOV #4, R02\nMUL R01, R02\nSUB #1, R02\nHLT');
  assert.equal(c.regs[1], 6);
  assert.equal(c.regs[2], 23);
  c = run('MOV #1, R01\nDIV #0, R01\nHLT');
  assert.match(c.error, /zero/i);
});

test('double-click execution: runs one instruction without moving PC', () => {
  const c = new CPU();
  c.load(assemble('MOV #5, R00\nMOV #8, R01\nHLT'));
  c.execAt(1);
  assert.equal(c.regs[1], 8);
  assert.equal(c.pc, 0);
  c.load(assemble('MOV #1, R00\nJMP 0\nHLT'));
  c.execAt(1);                         // jumps do move PC (lab step 16)
  assert.equal(c.pc, 0);
});

test('assembler errors carry line numbers', () => {
  assert.throws(() => assemble('MOV #1, R01\nMOV #1'), /Line 2/);
  assert.throws(() => assemble('JMP $Nowhere'), /Unknown label/);
  assert.throws(() => assemble('MOV #1, R99'), /No register/);
});

test('runaway programs fall off the end with a clear error', () => {
  const c = run('MOV #1, R01');
  assert.match(c.error, /end of the program/);
});

test('fmtInstr round-trips common forms', () => {
  const p = assemble('MOV #h41, R03\nSTB R03, @R04\nLDW @200, R01');
  assert.deepEqual(p.instrs.map(fmtInstr), ['MOV #65, R03', 'STB R03, @R04', 'LDW @200, R01']);
});
