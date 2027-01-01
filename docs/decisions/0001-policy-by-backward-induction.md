# 1. Solve the show backwards, over labelled poses

**Status:** accepted

**Context.** A plan must survive a stall at any beat. The supplied search followed full execution only.

**Decision.** A state is the beat, the labelled pose and whether the stall is used. Starting from the closing beat, each state takes the instruction whose worst outcome is least, by energy and then loss. Equal pairs go to the numerically first target.

**Why this state is enough.** The wall shows two frames, so the previous pose matters. Yet both frames are known when a transition is judged: it starts from the state's pose and ends at the next one. Energy and loss so far change no future choice, because costs add and the smaller remainder stays smaller. So neither belongs in the state.

**Consequences.** The first target is fixed by the full table. Every position reachable with a pending instruction has an answer. Labels multiply states by up to 24, which is acceptable at these sizes.
