# Release record

| Step | Result | Evidence |
| --- | --- | --- |
| Release r1, by image ID `13c7d826…` | migration applied, both replicas healthy, full show played through the edge | `evidence/release-and-rollback.txt` |
| Release "broken", `8b9bbb0b…`, which starts but never answers | replicas never healthy, refused after 45 seconds | same file, exit 1 |
| Automatic rollback to r1 | healthy again, full show played, 20 seconds | same file |
| Upgrade of a starter database | 1 show and 19 decisions kept, two scores added, second run applied nothing | `evidence/database-drill.txt` |

The drill ran in its own Compose project, apart from the demonstration stack. GitHub Actions builds the image once, rehearses, loads and scans it, then hands that image to the staging job, which runs the same `ops/release.sh`. The publish job pushes the accepted image to GHCR and its summary names the digest.

In run 53089544434 every check of the image passed and GHCR then answered `denied`, so no digest was published by that run. The jobs were rearranged so that staging comes first and does not depend on the registry.

Run 53090221958, commit `0cc138f`, passed verify, image, staging and publish. It published `ghcr.io/azlan-ui/fullstacklab@sha256:c91188726c78d6d9a76e08e3fc23d37596b52fc4c0abf89e2f7ca62944c7251f`. The examination job was skipped, because it has no host yet.

The supplied workflow built the image twice, so the published image was never the tested one. It is now built once.
