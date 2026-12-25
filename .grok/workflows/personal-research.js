/**
 * ---
 * name: personal-research
 * description: Answer one natural-language research question with a coordinator, three parallel researchers, a skeptic, and a cited Markdown report
 * when_to_use: When the user asks /personal-research with a research question
 * phase: Setup -- Write question.md for this run
 * phase: Coordinator -- Split the question into exactly three independent aspects
 * phase: Research -- Three researchers investigate those aspects in parallel
 * phase: Skeptic -- Flag unsupported or conflicting claims without new research
 * phase: Report -- Write one Markdown report with citations and a decision matrix
 * ---
 */

const ROLE_DIR = ".grok/workflows/personal-research";
const RUN_FILES = [
  "question.md",
  "00-coordinator.md",
  "01-researcher-1.md",
  "01-researcher-2.md",
  "01-researcher-3.md",
  "02-skeptic.md",
  "report.md",
];

function utcTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

function extractQuestion(args) {
  if (args == null) return "";
  if (typeof args === "string") return args.trim();
  if (typeof args !== "object") return String(args).trim();
  const raw = args.query ?? args.question ?? args.objective ?? "";
  return String(raw).trim();
}

function questionMarkdown(question, timestamp) {
  return [
    "# Research question",
    "",
    question,
    "",
    "# Timestamp",
    "",
    timestamp,
    "",
  ].join("\n");
}

async function writeQuestionFile(runDir, contents) {
  try {
    const fs = await import("node:fs/promises");
    await fs.mkdir(runDir, { recursive: true });
    await fs.writeFile(`${runDir}/question.md`, contents, "utf8");
    return true;
  } catch {
    return false;
  }
}

function sharedRules(runDir) {
  return [
    `Run directory: ${runDir}`,
    "Write only the file assigned for your role, under that run directory.",
    "Do not modify files outside this project.",
    "Do not treat another agent's unsupported claim as established.",
    "If a required input file is missing, say which input is missing. Do not invent the missing findings.",
    `Expected files in the run directory: ${RUN_FILES.join(", ")}.`,
  ].join("\n");
}

function agentFailed(outcome) {
  return !outcome || outcome.status !== "completed";
}

export default async function personalResearch(args) {
  const question = extractQuestion(args);
  if (!question) {
    return "Provide a natural-language research question, for example: /personal-research What evidence supports remote work productivity?";
  }

  const timestamp = utcTimestamp();
  const runDir = `research-runs/${timestamp}`;
  const questionMd = questionMarkdown(question, timestamp);
  const wroteQuestion = await writeQuestionFile(runDir, questionMd);

  const coordinatorPrompt = [
    `Read the role prompt at ${ROLE_DIR}/coordinator.md and follow it.`,
    sharedRules(runDir),
    `Original question: ${question}`,
    `Timestamp: ${timestamp}`,
    wroteQuestion
      ? `Read ${runDir}/question.md. Write only ${runDir}/00-coordinator.md.`
      : [
          `The workflow could not write ${runDir}/question.md.`,
          `First write ${runDir}/question.md with exactly this content:`,
          "",
          questionMd,
          `Then write only ${runDir}/00-coordinator.md.`,
        ].join("\n"),
    "Decompose the question into exactly three independent aspects.",
    "Do not answer the question.",
  ].join("\n");

  const coordinator = await host
    .agent(coordinatorPrompt, {
      label: "Coordinator/split",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["aspects"],
        properties: {
          aspects: {
            type: "array",
            minItems: 3,
            maxItems: 3,
            items: { type: "string", minLength: 1 },
          },
        },
      },
    })
    .wait();

  const aspects = Array.isArray(coordinator?.structured?.aspects)
    ? coordinator.structured.aspects
    : [];

  const researchers = await Promise.all(
    [1, 2, 3].map((n) => {
      const aspectHint =
        aspects[n - 1] != null
          ? `Coordinator aspect ${n}: ${aspects[n - 1]}`
          : `Aspect ${n} must be read from ${runDir}/00-coordinator.md. If that file is missing, say so and do not invent the aspect.`;
      const prompt = [
        `Read the role prompt at ${ROLE_DIR}/researcher.md and follow it.`,
        sharedRules(runDir),
        `You are researcher ${n}.`,
        `Read ${runDir}/question.md and ${runDir}/00-coordinator.md.`,
        aspectHint,
        `Investigate only aspect ${n}. Cite every factual claim.`,
        `Write only ${runDir}/01-researcher-${n}.md.`,
        agentFailed(coordinator)
          ? `The coordinator step status was ${coordinator?.status ?? "missing"}. If 00-coordinator.md is missing, record that and do not invent findings.`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      return host.agent(prompt, { label: `Research/researcher-${n}` }).wait();
    }),
  );

  const missingResearchers = researchers
    .map((outcome, i) => (agentFailed(outcome) ? `01-researcher-${i + 1}.md` : null))
    .filter(Boolean);

  const skepticPrompt = [
    `Read the role prompt at ${ROLE_DIR}/skeptic.md and follow it.`,
    sharedRules(runDir),
    `Read ${runDir}/00-coordinator.md, ${runDir}/01-researcher-1.md, ${runDir}/01-researcher-2.md, and ${runDir}/01-researcher-3.md.`,
    "Check unsupported claims, citations that do not support the claim, and conflicts between researchers.",
    "Do not add new research.",
    `Write only ${runDir}/02-skeptic.md.`,
    missingResearchers.length
      ? `These researcher steps did not complete: ${missingResearchers.join(", ")}. If those files are missing, name them and do not invent their findings.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const skeptic = await host
    .agent(skepticPrompt, { label: "Skeptic/review" })
    .wait();

  const reportPrompt = [
    `Read the role prompt at ${ROLE_DIR}/report-writer.md and follow it.`,
    sharedRules(runDir),
    `Read every earlier file in ${runDir}: question.md, 00-coordinator.md, 01-researcher-1.md, 01-researcher-2.md, 01-researcher-3.md, and 02-skeptic.md.`,
    "Keep a claim only when it is cited and the skeptic did not reject it.",
    "Keep conflicts visible.",
    "End the report with a short decision matrix: options or conclusions as rows, and evidence strength, skeptic status, and recommendation as columns.",
    `Write only ${runDir}/report.md.`,
    agentFailed(skeptic)
      ? `The skeptic step status was ${skeptic?.status ?? "missing"}. If 02-skeptic.md is missing, say so and do not invent the skeptic review.`
      : "",
    `Return the full contents of ${runDir}/report.md as your answer.`,
  ]
    .filter(Boolean)
    .join("\n");

  const report = await host
    .agent(reportPrompt, { label: "Report/write" })
    .wait();

  if (agentFailed(report)) {
    return [
      `Research run directory: ${runDir}`,
      `The report writer status was ${report?.status ?? "missing"}.`,
      `If ${runDir}/report.md exists, read that file. Do not invent a report.`,
    ].join("\n");
  }

  return report.text;
}
