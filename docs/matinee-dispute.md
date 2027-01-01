# The Matinee dispute

**The change.** The Twins with its first cue at beat 1 instead of beat 2. Nothing else.

**The finding.** If every cube obeys, the show works: 12 energy, 1,699 loss. It still cannot be promised. Home is 0, 2, 16 and the only placement that casts the first cue is 3, 5, 16. That needs A and B to move in the first beat, and there is no earlier beat to absorb a stall. If A stalls, East and West are wrong at the cue. Every other opening instruction misses the cue even when it is obeyed.

**Why "it worked in rehearsal" is not an answer.** One clean run shows that a performance exists. A guarantee says that every permitted outcome of every instruction can be finished. The director who chases the next cue completes 7 of 9 branches here and fails when A stalls at beat 1.

**The smallest concession.** Six pixels at beat 1, written (beat, screen, pixel):

| Edit | Audience | Change |
| --- | --- | --- |
| (1,1,0) | West | becomes dark |
| (1,1,1) | West | becomes light |
| (1,2,0) | Roof | becomes dark |
| (1,2,2) | Roof | becomes dark |
| (1,2,3) | Roof | becomes light |
| (1,2,5) | Roof | becomes light |

East keeps its picture. The revised cue shows the cubes at home for one beat. The revision is guaranteed at 14 energy and 2,123 loss. No five edits can do it: a cue is satisfied only by a real placement, every stall at beat 1 must satisfy the same cue, and the search tries every placement in order of pixel distance.

**One pixel in The Ferryman.** Turning East pixel 4 light at the first cue, beat 2, leaves no placement, since two screens now disagree about the upper level. The old certificate is rejected at its first claim, the identity of the score. The new proof of impossibility verifies. The smallest concession is to turn the pixel back, (2,0,4).

The files are in `evidence/certificates`, and the verifier's output is in `evidence/certificates.txt`.
