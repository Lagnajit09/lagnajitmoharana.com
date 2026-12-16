// ── Featured — flagship / best work (rendered as rich cards on /projects) ──
export const featuredProjects = [
  {
    id: "autosage",
    year: "2025 - 2026",
    title: "AutoSage",
    link: "https://autosagex.web.app/",
    github: "https://github.com/Lagnajit09/autosage",
    links: [
      {
        label: "Write-up",
        href: "/introducing-autosage",
      },
      {
        label: "Docs",
        href: "https://autosagexdocs.web.app/",
      },
    ],
    tech: [
      "ReactJS",
      "Django",
      "FastAPI",
      "Celery",
      "Redis",
      "Supabase",
      "pgvector",
      "Cloud Run",
      "Oracle Cloud",
      "Docker",
      "Agentic AI",
      "RAG",
    ],
    description:
      "A production platform to write scripts, chain them into visual workflows and run them on real Linux and Windows servers over SSH and WinRM — from the UI, a cron schedule or a webhook, with live logs streamed to the browser. A Django and Celery control plane on Oracle Cloud hands execution to an isolated FastAPI worker on Cloud Run. Autobot, its AI copilot, writes scripts, builds workflows and investigates failed runs without ever seeing a secret, and a public RAG assistant answers questions from the docs.",
  },
  {
    id: "sagex-cli",
    year: "Aug, 2026",
    title: "SageX (CLI)",
    status: "v2.1",
    link: "https://sagecode.web.app/",
    github: "https://github.com/Lagnajit09/sagex",
    links: [
      {
        label: "PyPI",
        href: "https://pypi.org/project/sagex-cli/",
      },
    ],
    tech: ["Python", "CLI", "TUI", "AutoSage API", "Agentic AI", "PyPI"],
    description:
      "AutoSage in your terminal — build, run and watch workflows, scripts, vaults and triggers from a full-screen terminal app or one-shot commands. Sage, its built-in assistant, looks things up, writes and pushes scripts, runs workflows and fixes what failed, asking for approval before it changes anything and never touching secrets. Published on PyPI as sagex-cli.",
  },
  {
    id: "calibrated-typed-decisions",
    year: "Nov, 2026",
    title: "Calibrated Typed Decisions",
    link: "https://huggingface.co/collections/m-lagnajit/calibrated-typed-decision",
    linkLabel: "Collection",
    links: [
      {
        label: "Dataset",
        href: "https://huggingface.co/datasets/m-lagnajit/calibrated-typed-decisions",
      },
      {
        label: "Student F",
        href: "https://huggingface.co/m-lagnajit/ctd-student-f",
      },
      {
        label: "Student E",
        href: "https://huggingface.co/m-lagnajit/ctd-student-e",
      },
      {
        label: "Student F (DeBERTa)",
        href: "https://huggingface.co/m-lagnajit/ctd-student-f-deberta",
      },
      {
        label: "Write-up",
        href: "/how-sure-is-sure-understanding-llm-calibration",
      },
    ],
    github:
      "https://github.com/Lagnajit09/100x_AI_ML/tree/main/calibrated-typed-decision",
    report: "/calibrated-typed-decisions-technical-report.pdf",
    tech: [
      "PyTorch",
      "ModernBERT",
      "DeBERTa-v3",
      "Qwen2.5-7B",
      "Phi-4",
      "Distillation",
      "Calibration",
      "LoRA",
      "HuggingFace",
    ],
    description:
      "A published dataset, three released models and a 40-page technical report asking whether a 150M-parameter classifier can learn honest confidence from a 7B teacher's soft labels. Over 80 students across ten training targets, evaluated on familiar data, an unseen label set and two unseen kinds of judgment. Every claim had to hold across three seeds and a paired bootstrap, then survive a correction for 300 comparisons. A pre-registered replication with a second teacher (Phi-4) and a second student family (DeBERTa-v3) put 30 locked claims to the test: 10 replicated, 13 didn't, 7 reversed. The released students ship as three-seed ensembles with their fitted temperature dials.",
  },
];

// ── Additionals — everything else (rendered as a compact list on /projects) ──
export const additionalProjects = [
  {
    id: "sgrep",
    year: "Sep 2026",
    title: "Sgrep: AI-powered Semantic Search",
    link: "https://lagnajit09.github.io/sgrep/",
    github: "https://github.com/Lagnajit09/sgrep",
    tech: [
      "Jev",
      "Classifier",
      "RAG",
      "Graphify",
      "CLI",
      "Python",
      "Agentic AI",
    ],
  },
  {
    id: "autosage-docs",
    year: "2025 - 2026",
    title: "AutoSage Docs: RAG-backed documentation hub",
    link: "https://autosagexdocs.web.app/",
    github: "https://github.com/Lagnajit09/autosage-docs",
    tech: ["Docusaurus", "Django", "RAG", "Supabase - VectorDB"],
  },
  {
    id: "8",
    year: "2025 - 2026",
    title: "SwiftPay-v2: Payment Application",
    link: "https://swiftpayz.web.app/",
    github: "https://github.com/Lagnajit09/swiftpay-infraops",
    tech: [
      "NextJS",
      "ExpressJS",
      "PostgreSQL",
      "Tailwind CSS",
      "Prisma",
      "Microservices",
      "Docker",
      "Kubernetes",
    ],
  },
  {
    id: "7",
    year: "2024 - 2025",
    title: "SwiftPay",
    link: "",
    github: "https://github.com/Lagnajit09/walletX",
    tech: ["NextJS", "ExpressJS", "PostgreSQL", "Tailwind CSS", "Prisma"],
  },
  {
    id: "2",
    year: "2024",
    title: "Medium: Blogging website",
    link: "https://medium-pro.web.app/",
    github: "https://github.com/Lagnajit09/Medium",
    tech: ["ReactJS", "postgreSQL", "CloudFlare", "Prisma ORM", "Tailwind CSS"],
  },
  {
    id: "3",
    year: "2024",
    title: "Aora: Android application",
    link: "",
    github: "https://github.com/Lagnajit09/Aora-ReactNative",
    tech: ["ReactNative", "appwrite", "Tailwind CSS"],
  },
  {
    id: "4",
    year: "2024",
    title: "Figma: Desiging platform",
    link: "https://pro-figma.vercel.app/",
    github: "https://github.com/Lagnajit09/Figma",
    tech: ["NextJS", "Liveblocks", "Tailwind CSS", "Typescript"],
  },
  {
    id: "5",
    year: "2024",
    title: "Resume Portfolio",
    link: "https://lagnajitmoharana.web.app/",
    github: "https://github.com/Lagnajit09/lagnajitmoharana.com",
    tech: ["ReactJS", "Tailwind CSS"],
  },
];

// ML & AI — the MiniGPT journey of building & aligning language models from
// scratch. Newest first (v3 → v1).
export const mlProjects = [
  {
    version: "v3",
    year: "Aug, 2026",
    title: "MiniGPT-v3",
    link: "https://minigpt-v3.streamlit.app",
    github: "https://github.com/Lagnajit09/100x_AI_ML/tree/main/minigpt-v3",
    tech: [
      "PyTorch",
      "Transformers",
      "Streamlit",
      "SmolLM-135M",
      "LoRA",
      "SFT",
      "DPO",
      "GRPO",
    ],
    description:
      "A fine-tuned SmolLM-135M taken through a complete alignment pipeline — Continued Pre-Training (CPT) on WikiText, Supervised Fine-Tuning (SFT) on Alpaca, preference alignment via RLHF/DPO on Orca pairs, and RLVR with GRPO for verifiable arithmetic reasoning. Each stage is a stackable LoRA adapter, served on Streamlit.",
  },
  {
    version: "v2",
    year: "Jul, 2026",
    title: "MiniGPT-v2",
    link: "https://minigpt-v2.onrender.com/",
    github: "https://github.com/Lagnajit09/100x_AI_ML/tree/main/minigpt-v2",
    tech: [
      "PyTorch",
      "Gradio",
      "Transformers & Attention",
      "RMSNorm",
      "SwiGLU",
      "RoPE",
      "GQA",
      "BPE Tokenization",
    ],
    description:
      "A GPT-style transformer built from scratch in PyTorch and trained on the TinyStories dataset. It layers in modern techniques — RMSNorm, SwiGLU, RoPE, GQA, LR scheduling and a hand-rolled BPE tokenizer — to improve quality and efficiency in text generation.",
  },
  {
    version: "v1",
    year: "Jun, 2026",
    title: "MiniGPT-Shakespeare",
    link: "https://huggingface.co/spaces/m-lagnajit/minigpt-shakespeare",
    github:
      "https://github.com/Lagnajit09/100x_AI_ML/tree/main/minigpt-model-hf",
    tech: ["PyTorch", "Gradio", "HuggingFace", "Transformers & Attention"],
    description:
      "Where it started — a GPT-style transformer trained entirely from scratch in PyTorch on the works of Shakespeare, then deployed on HuggingFace Spaces with a Gradio interface for interactive text generation.",
  },
];
