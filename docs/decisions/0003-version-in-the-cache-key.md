# 3. Put the version in the cache key

**Status:** accepted

**Context.** After an accepted decision no replica may show an older live frame. Deleting a key after commit leaves a gap, and a slow reader can write the old frame back.

**Decision.** A live read asks PostgreSQL for the current version, then Redis for `px:view:<show>:v<version>:<score>:<model>`. An entry never changes meaning, so it never needs to be invalidated. It expires after five minutes.

**Consequences.** Every live read costs one primary key lookup. Redis can be lost at any time without a wrong answer. Pinned historical reads use the same entries.
