# 4. One advisory lock and one transaction for each command

**Status:** accepted

**Context.** Two replicas may accept the same version. A show that has never been opened has no row to lock.

**Decision.** In one transaction: take `pg_advisory_xact_lock` on the show name, look for the key, lock the show row, check version and rules, insert the decision, update the show. `lock_timeout` is three seconds. The policy is calculated before the lock is taken.

**Alternatives.** Serializable isolation would also be correct, but it reports conflicts late and needs retries. An optimistic update alone cannot return the original answer to a simultaneous duplicate.

**Consequences.** Commands on one show queue up. Other shows are not affected. Unique constraints on `(show, version)` and `(show, key)` remain as a second defence.
