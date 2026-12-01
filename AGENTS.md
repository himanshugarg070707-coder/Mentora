# Lesson Studio

## Put decisions where they belong

Use code for operations that must work the same way across lessons. Use Markdown prompts and skills for decisions that depend on the topic, learner, sources, or request. Let the T3 thread make those decisions and write the files for that lesson.

- **Studio code** runs the creator workspace and admin. It controls permissions, private sources, task state, artifact checks, and which revision the public URL serves.
- **Lesson prompts** guide teaching, layout, interactions, and media. The agent reads the request and relevant sources, chooses an approach, and writes the lesson's editable HTML, CSS, JavaScript, and any assets.
- **Manim tooling** runs scenes and checks their output. The agent decides what motion would teach and writes the Python scene for that lesson. Keep the scene with its lesson revision.

Keep model instructions and skill references in Markdown under `prompts/`. Application code loads those files and fills in request data and paths.

Apply the same distinction when fixing problems. If lessons keep choosing the same layout, improve the design guidance and check it on different topics. If Studio publishes the wrong revision, fix the service code and test the rule.

## Checkpoint work

Commit after a verified milestone. Group changes that work together so the commit records a useful point in development. When a complete implementation or a substantial slice is ready for review, push the development branch and open a pull request to `main`. Explain what works, how you checked it, and what still needs attention.

Keep each generated lesson's history on `main`. Studio commits source updates and checked lesson files directly to that branch when they change. T3 uses local worktrees to isolate tasks. A draft commit records the editable files. Studio selects which revision is public.

## Where to look

- For teaching or lesson design, read [the task prompt](prompts/lesson-task.md) and [the design guide](prompts/lesson-design.md). Use the relevant installed skills in the T3 task.
- For session, rendering, and publication work, check [the implementation plan](docs/implementation-plan.md) for the next acceptance check. Consult [the reference](docs/implementation-reference.md) when choosing a library or reviewing the rehearsal evidence.
