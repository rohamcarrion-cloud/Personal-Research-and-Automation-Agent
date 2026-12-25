---
name: personal-research
description: Run the /personal-research pipeline on one natural-language research question. Use only when the user invokes /personal-research. Splits the question into three aspects, researches them in parallel, checks claims, and writes a cited Markdown report under research-runs/<timestamp>/.
disable-model-invocation: true
---

# Personal research

Slash-only. Run this skill only when the user invokes `/personal-research`.

Input: one natural-language research question from the invocation text. If the question is missing, ask for it and stop.

This chat does not execute `.grok/workflows/personal-research.js`. Follow the same pipeline and the same output paths as that workflow.

## Output paths

Each run creates `research-runs/<timestamp>/` in this project. Use a UTC timestamp such as `20261225-192000`.

| File | Writer | Contents |
| --- | --- | --- |
| `question.md` | this run's orchestrator | The original question and timestamp |
| `00-coordinator.md` | coordinator | Scope, three independent aspects, and what each researcher must answer |
| `01-researcher-1.md` | researcher 1 | Findings, citations, and open questions for aspect 1 |
| `01-researcher-2.md` | researcher 2 | Same for aspect 2 |
| `01-researcher-3.md` | researcher 3 | Same for aspect 3 |
| `02-skeptic.md` | skeptic | Unsupported claims, conflicts, and claims that must be qualified or dropped |
| `report.md` | report writer | Final Markdown report with citations and a short decision matrix |

Role prompts live in `.grok/workflows/personal-research/`:

- `coordinator.md`
- `researcher.md`
- `skeptic.md`
- `report-writer.md`

## Pipeline

Do not answer the research question yourself. Orchestrate separate agents. Each agent writes only its assigned file.

1. Create `research-runs/<timestamp>/` and write `question.md` with the original question and the UTC timestamp.
2. Start one coordinator agent. It reads `.grok/workflows/personal-research/coordinator.md`, `question.md`, and the question. It splits the question into exactly three independent aspects and writes `00-coordinator.md`. It does not answer the question.
3. Start three researcher agents in parallel. Each reads `.grok/workflows/personal-research/researcher.md`, `question.md`, and `00-coordinator.md`, investigates only its aspect, cites every factual claim, and writes `01-researcher-1.md`, `01-researcher-2.md`, or `01-researcher-3.md`.
4. Start one skeptic agent after all three researchers finish. It reads `.grok/workflows/personal-research/skeptic.md`, the coordinator file, and all three researcher files. It flags claims with no citation, citations that do not support the claim, and places where researchers disagree. It writes `02-skeptic.md`. It does not add new research.
5. Start one report-writer agent. It reads `.grok/workflows/personal-research/report-writer.md` and every earlier file in the run directory. It keeps a claim only when it is cited and the skeptic did not reject it. Conflicts stay visible. It writes `report.md`, ending with a short decision matrix: options or conclusions as rows, and evidence strength, skeptic status, and recommendation as columns.

After `report.md` exists, show that report to the user and name the run directory.

## Rules for every agent

- Write only the file assigned for that role, under that run's directory.
- Do not modify files outside this project.
- Do not treat another agent's unsupported claim as established.
- If a step fails, later files say which input is missing. They do not invent the missing findings.
- Do not commit files under `research-runs/`.
