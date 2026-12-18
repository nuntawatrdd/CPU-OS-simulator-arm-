# CPU-OS Simulator (macOS ARM port)

A from-scratch re-implementation of the teaching CPU simulator, so it runs on **macOS (Apple Silicon)** and anywhere a browser runs.
The original is a closed-source 32-bit Windows program; nothing from it is bundled here. Behaviour was rebuilt from its public help/lab text.

| Part | Status |
|---|---|
| CPU simulator (instruction set, registers, flags, stack, data memory, console, step/run) | Phase 1: done |
| STL compiler (high-level teaching language to CPU instructions) | Phase 3: in progress |
| OS simulator (processes, scheduling, semaphores, IPC) | Phase 2: not started, needs more information about the original |

## The original simulator on Apple Silicon (Wine)

`mac/install.command` builds `~/Applications/CPU-OS Simulator.app` containing Wine, the VB6 and MFC runtimes and the original simulator, downloaded from the author's site. Needs [Homebrew](https://brew.sh).

```sh
curl -fsSL https://raw.githubusercontent.com/nuntawatrdd/CPU-OS-simulator-arm-/feat/wine-mac/mac/install.command -o ~/Downloads/install.command && bash ~/Downloads/install.command
```

Run it with `bash` (macOS blocks double-clicking downloaded scripts). Save your work in Documents, not inside the app.
This Wine build needs Rosetta 2, which Apple plans to limit from macOS 28.

## Run

**In a browser (no build):** open `frontend/dist/index.html`.

**Tests:** `node --test`

**macOS app (Apple Silicon):** the GitHub Actions workflow `Build macOS (Apple Silicon)` builds `CPU-OS Simulator.app` on a `macos-14` arm64 runner.
Download the artifact `CPU-OS-Simulator-macos-arm64` from the run, unzip it, then:

```sh
xattr -cr "CPU-OS Simulator.app"   # the app is ad-hoc signed, not notarised
open "CPU-OS Simulator.app"
```

(or right-click the app, then Open.) Local build, needs Go and the Wails CLI: `wails build -platform darwin/arm64`.

## Instruction set (from the original help)

`MOV LDB LDW STB STW PSH POP`, `ADD SUB MUL DIV`, `CMP`, `JMP JLT JGT JEQ JNE`, `MSF CAL RET`, `SWI HLT`, `IN OUT`.
Operands: `#5` literal, `#h41` hex literal, `R03` register, `16` direct memory, `@R03` register indirect, `@200` memory indirect, `$Label` label address.

## Assumptions to verify against the original

The help files do not say these; each is a guess and a single line to change in `frontend/dist/engine.js`:

1. Registers are `R00..R15` (16). The original shows a drop-down; the count is unknown.
2. A word is 2 bytes, **little-endian**, signed 16-bit when read with `LDW`. Registers are 32-bit signed.
3. `POP` on an empty stack stops with an error. The lab asks what happens (Programming Model 1, step 21).
4. The help text for `JNE` is copied from `JLT`. It is implemented as "jump if Z is clear", which the lab loop needs.
5. `MSF` is a marker that must come right before `CAL`; the original may also build a stack frame.
6. Each instruction takes one logical address (`JMP 100` means instruction number 100 from the base).
7. Data memory is 256 bytes (matches the "Size: 256" in the original's data window).
8. `OUT <address>, 0` prints a NUL-terminated string to the console; other devices are ignored.
9. `IN <reg>, 0` reads one character and waits (stalls) when no input is queued.
10. The original has more opcodes than the help lists (`MVS CVS CVI LDBI LDWI TAS STBI`...). They are not implemented.

If you have the original installed, running the lab steps on it and comparing is the best way to settle these.

## Layout

```
frontend/dist/engine.js   pure CPU logic + assembler (no DOM, unit tested)
frontend/dist/app.js      UI
test/engine.test.js       tests derived from the lab sheets
main.go, wails.json       Wails wrapper (WebKit window on macOS)
.github/workflows         macOS arm64 build
```
