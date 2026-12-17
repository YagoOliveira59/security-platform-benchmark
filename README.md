# Security engineering platform · public benchmark

[![score](https://github.com/YagoOliveira59/security-platform-benchmark/actions/workflows/score.yml/badge.svg)](https://github.com/YagoOliveira59/security-platform-benchmark/actions/workflows/score.yml)

This repository holds the evidence behind the benchmark numbers in the [case study](https://yagooliveira59.github.io/security-platform/). It has blind labels for 8 open-source projects, the engine's output for each, the scanner output the engine graded, and a script anyone can run to recompute every number. The engine itself is private.

**Case study:** [yagooliveira59.github.io/security-platform](https://yagooliveira59.github.io/security-platform/) · **73-second demo run:** [video](https://yagooliveira59.github.io/security-platform/#demo)

## Results

**Applications.** The engine reads the source code and grades each security control.

| App | Gap detection | Exact grade | Precision | False clean | Abstained | Without reading code | Floor |
|---|---|---|---|---|---|---|---|
| OWASP Juice Shop | 97% (30 of 31) | 71% | 100% (0 false alarms) | 0 | 1 | 81% | pass |
| OWASP NodeGoat | 100% (27 of 27) | 85% | 100% (0 false alarms) | 0 | 0 | 81% | pass |
| DVPWA (Damn Vulnerable Python Web Application) | 7% (1 of 14) | 7% | 100% (0 false alarms) | 0 | 14 | 7% | pass |
| Example Voting App (Docker) | 20% (5 of 25) | 16% | 100% (0 false alarms) | 0 | 27 | 12% | pass |

- **Gap detection:** of the labeled gaps, how many the engine reports as missing or partial.
- **Exact grade:** the engine also got "missing" vs "partial" right.
- **Precision:** of the gaps it reports on labeled controls, how many are real.
- **False clean:** a real gap reported as implemented or not applicable. This is the error that hides a gap.
- **Abstained:** controls answered "insufficient evidence". The engine also abstains where it only sees that a mechanism exists, such as an MFA library imported, without seeing that it is enforced. It never calls that implemented. On Juice Shop that is AUTH-002: two-factor login exists there but is optional per user.
- **Without reading code:** the same run with the source-code readers switched off. The distance to the first column is what reading the code adds.

DVPWA (Python) and the Voting App (Python and C#) score low on purpose. The engine reads TypeScript and JavaScript only. Where a status would rest on code it cannot read, it abstains instead of calling the control clean. On those two projects the floor guards false clean (0), not detection.

**Infrastructure as code.** Trivy and KICS scan the Terraform and Kubernetes files, and the engine grades their findings per control.

| Infrastructure as code | Labeled gaps | Detected | No check fired | No mapped check | Clean labels | False alarms | Floor |
|---|---|---|---|---|---|---|---|
| TerraGoat | 25 | 15 (60%) | 7 | 3 | 0 | 0 | pass |
| Kubernetes Goat | 14 | 7 (50%) | 6 | 1 | 2 | 0 | pass |
| terraform-aws-secure-baseline | 11 | 5 (45%) | 5 | 1 | 13 | 0 | pass |
| Online Boutique (microservices-demo) | 10 | 4 (40%) | 5 | 1 | 5 | 0 | pass |

"No check fired" and "no mapped check" are gaps the scanners did not see, or that no curated scanner check maps to. The engine reports them as insufficient evidence, never as clean. The two well-configured projects carry the 20 clean labels, so a false alarm would show there.

`node score.mjs` prints every disagreement behind these tables, control by control.

## Verify it yourself

```sh
node score.mjs            # recompute every number from labels/ and results/
node score.mjs --check    # the same, and fail below a floor (what CI runs)
node verify-evidence.mjs  # fetch each project at its pinned commit, check every cited file:line
```

You need Node 18 or later and git. There are no dependencies to install. `verify-evidence.mjs` only fetches and reads code; it never installs or runs it.

## What is here

| Path | What it holds |
|---|---|
| `corpus.json` | The 8 projects, each pinned by commit, with its license and why it is in the corpus. |
| `labels/` | Blind labels: one per control, with its status, `file:line` evidence and the reason. |
| `results/` | The engine's output: status per control, the rule applied, its rationale and the evidence behind it. For apps, also the statuses of the run without source readers. Test code (test folders, `*.test`/`*.spec` files, test-runner configs) is never read, so no evidence comes from it. |
| `scanner-output/` | The Trivy and KICS SARIF that the infrastructure suite grades. |
| `floors.json` | The floors the private repository's CI enforces on every push. They only go up (a ratchet). |
| `score.mjs`, `verify-evidence.mjs` | The scorer and the evidence check. |

## How the labels were made

- Each project was first labeled from its source **before the engine ever ran on it**. No label was adjusted to what a tool reported.
- Every project was labeled twice, by raters who saw neither each other nor any tool output. When the second rating came later, it was blind to the engine's output too. Where the two disagreed, the code at the cited line decided. For Juice Shop and NodeGoat I also approved the final labels.
- The raters were Claude model instances working blind; each label file says so in `labeled_by`. A rater's claim is only as good as its evidence, so every label cites `file:line`. `verify-evidence.mjs` checks each of them against the code, and anyone can dispute a label by reading the line it cites.
- The status vocabulary is the engine's own, in Portuguese:
  - `AUSENTE`: missing or defeated (a gap);
  - `PARCIAL`: present but incomplete or bypassable (a gap);
  - `IMPLEMENTADO`: in place;
  - `NAO_APLICAVEL`: the subject does not exist in the project;
  - `EVIDENCIA_INSUFICIENTE`: the engine abstains.
- Labels marked `dynamicOnly` or `sarifOnly` grade controls that no static rule covers. They are listed apart, not counted.
- Some label metadata is in Portuguese and mentions documents in the private repository (design records, raw rater files), which are not published. Mentions of a corpus app not published here were made generic.

## What this does not prove

- **That the engine produced `results/`.** These are files. This repository shows that the numbers follow from these labels and these outputs. Each output names the engine commit and rule pack versions that produced it, the demo video shows a run, and I can do a live run on request.
- **Finding-level recall.** Scores are per control. A control with ten open routes of which the engine saw one counts as detected. A finding-level benchmark is a separate effort and is not published yet.
- **The whole case study.** Kutt, the third Node.js app on the case-study page, is not included here.

## Licenses

- `score.mjs` and `verify-evidence.mjs`: [MIT](LICENSE).
- Labels, results and floors: [CC BY 4.0](LICENSE-DATA).
- `scanner-output/` was produced by Trivy and KICS (both Apache-2.0) and may quote short lines of the scanned projects. Those projects keep their own licenses, listed in `corpus.json`. No project code is copied here otherwise; labels and results point at it by `file:line`.

By [Yago Oliveira](https://yagooliveira59.github.io/).
