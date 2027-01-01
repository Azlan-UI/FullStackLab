# Release record

| Step | Result | Evidence |
| --- | --- | --- |
| Release r1, by image ID `13c7d826…` | migration applied, both replicas healthy, full show played through the edge | `evidence/release-and-rollback.txt` |
| Release "broken", `8b9bbb0b…`, which starts but never answers | replicas never healthy, refused after 45 seconds | same file, exit 1 |
| Automatic rollback to r1 | healthy again, full show played, 20 seconds | same file |
| Upgrade of a starter database | 1 show and 19 decisions kept, two scores added, second run applied nothing | `evidence/database-drill.txt` |

The drill ran in its own Compose project, apart from the demonstration stack. GitHub Actions builds the image once, rehearses, loads and scans it, then hands that image to the staging job, which runs the same `ops/release.sh`. The publish job pushes the accepted image to GHCR and its summary names the digest.

In run 53089544434 every check of the image passed and GHCR then answered `denied`, so no digest was published by that run. Staging no longer depends on the registry.

The supplied workflow built the image twice, so the published image was never the tested one. It is now built once.
