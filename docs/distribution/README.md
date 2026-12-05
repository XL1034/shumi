# Distribution

GitHub Actions verifies Yarn dependencies against the lockfile, runs lint, type checking and server tests, builds the linux/amd64 image, checks HTTP startup and shutdown, and reports Trivy findings. Registry tags refer to the image loaded from that run’s verified Docker archive. The image carries OCI source, URL, revision, version and license labels. [Workflow](../../.github/workflows/ci.yml)

| Git event | Image tags on ghcr.io/xl1034/shumi | GitHub Release |
|---|---|---|
| Pull request | None | None |
| Push to ci | dev | None |
| Push to main | edge | None |
| Tag v1.1.0-rc.1 (example) | 1.1.0-rc.1 | None |
| Tag v1.1.0 (example) | 1.1.0, latest | Stable release |

A stable tag uses the matching version section of CHANGELOG.md. Its release includes compose.yaml, the CycloneDX SBOM generated from the tagged build, LICENSE, THIRD-PARTY-NOTICES.txt, THIRD-PARTY-SOURCES.md debian-sources.tsv, the bundled third-party source archive and the demo audio license. Use the SBOM attached to that release to identify the published build. The checked-in SBOM and Trivy report describe the local production acceptance image. [Releases](https://github.com/XL1034/shumi/releases) · [Source terms](../../THIRD-PARTY-SOURCES.md)
