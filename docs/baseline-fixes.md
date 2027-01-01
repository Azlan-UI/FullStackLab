# Baseline defects

Each row is printed by `scripts/baseline-evidence.cjs`, which runs the untouched starter and the current build on the same input. The same rules are kept as tests in `tests/engine.test.cjs` and `tests/api.test.cjs`.

## 1. Salt wall forgets the previous beat

- Input: home 0,2,16, seal 0,1,2, move A to 3
- Expected: refused
- Starter: accepted
- Now: refused: The salt wall reveals the seal 0, 1, 2 at beat 1
- Reason: The seal test used only the realised frame. The wall shows two frames.

## 2. Extra shadow ignored at a cue

- Input: cue wants pixel 0 only, three cubes cast more
- Expected: refused
- Starter: accepted
- Now: refused: East misses its cue at beat 1, extra 2, 4; West misses its cue at beat 1, extra 5; Roof misses its cue at beat 1, extra 2, 7
- Reason: Only missing pixels were counted. A cue needs equality in both directions.

## 3. Jump between rows accepted as a neighbour

- Input: A from 2 to 3
- Expected: refused
- Starter: accepted
- Now: refused: A must change exactly one coordinate by one (2 to 3)
- Reason: Adjacency compared cell numbers. Cells 2 and 3 are (2,0,0) and (0,1,0).

## 4. Stall allowance returns after a clean beat

- Input: stall already used, then a full execution
- Expected: stall stays used
- Starter: stall available again
- Now: stall used
- Reason: The flag was overwritten with the latest outcome.

## 5. Focus blames a cube that did not move

- Input: A sent to 1 but stalls
- Expected: focus 100, no cube moved
- Starter: loss 97, using one mover
- Now: loss 53, using no movers
- Reason: Focus used the instruction. It is defined by realised changes.

## 6. A performance may end away from home

- Input: closing beat with A in 1, home 0
- Expected: refused
- Starter: accepted
- Now: refused: Cubes are not all home at the closing beat
- Reason: Nothing compared the closing pose with the labelled home.

## 7. Queue accepts a move that loses the guarantee

- Input: The Twins, beat 1, wait
- Expected: refused
- Starter: accepted
- Now: refused: No guaranteed continuation from this pose
- Reason: Only full execution of one beat was checked, not every later outcome.

## 8. Plan ignores stalls

- Input: Matinee, the first cue at beat 1
- Expected: no guarantee
- Starter: plan offered, energy 12
- Now: no guarantee
- Reason: The search followed full execution only. Its memo also merged labelled cubes.

## 9. Record without an outcome is guessed

- Input: record with no stall field
- Expected: refused
- Starter: accepted as full execution
- Now: refused (400)
- Reason: A missing receipt was read as full movement, which invents evidence.

