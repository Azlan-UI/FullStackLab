# Release record

| Step | Result | Evidence |
| --- | --- | --- |
| Release r1, by image ID `13c7d826…` | migration applied, both replicas healthy, full show played through the edge | `evidence/release-and-rollback.txt` |
| Release "broken", `8b9bbb0b…`, which starts but never answers | replicas never healthy, refused after 45 seconds | same file, exit 1 |
| Automatic rollback to r1 | healthy again, full show played, 20 seconds | same file |
| Upgrade of a starter database | 1 show and 19 decisions kept, two scores added, second run applied nothing | `evidence/database-drill.txt` |

The drill ran in its own Compose project, apart from the demonstration stack. Images built by GitHub Actions are published by digest, and the workflow summary names the digest. The staging job pulls that digest and runs the same `ops/release.sh`.

The supplied workflow built the image twice, so the published image was never the tested one. It is now built once.
