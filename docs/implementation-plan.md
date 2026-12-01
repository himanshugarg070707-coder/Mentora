# Lesson Studio implementation plan

## Goal

A professor picks a topic and sets a target of 5, 15, 40 minutes, or a custom duration. They can type or record a request and attach private sources. They can discuss the idea with the agent, preview the lesson on a phone, and publish, revise, or restore it at the same URL. Rehearse with an unfamiliar topic and compare against direct Codex with the same model and room for follow-up.

## How to build it

Code runs the creator, admin, task lifecycle, renderer, and publisher. Markdown guides choices that vary with the request. A T3 thread reads that guidance, proposes a teaching approach, and writes the lesson files. For a video, it writes the Manim Python scene. The shared Manim tooling renders and checks it. [Project instructions](../AGENTS.md)

Keep the current Node and SQLite service for the first proofs. T3 owns the running thread, worktree, and tool permissions. Studio records the thread and revision, reads the output, and controls what goes live.

## Roadmap

| Gate | Work | Done when |
| --- | --- | --- |
| 1. Follow and continue a build | Put the request first and invoke the relevant installed skills. Show fixed build milestones and send a teaching follow-up to the existing thread. | A real build reports its file check, reload reconnects to the same task, and a teaching reply keeps the current revision. |
| 2. Build the creator around the thread | Use React, TypeScript, Vite, and assistant-ui with the current service. Put the conversation first and keep sources, settings, and preview easy to reach. Reuse the admin's lesson records and actions. | A creator can type or record, attach a source, follow a task, and preview on a phone. Asking for a hint leaves the existing revision available. |
| 3. Prove the lesson prompts and render tools | Use two topics that need different interfaces. Let the thread design the lesson and write any Manim scene. Reuse Playwright for the first learner action and the phone layout. | The two designs fit their subjects. The agent can check the working lesson and render any required media. |
| 4. Prove recovery and publishing | Restart during a real task and test retry, late results, and rollback. Add a revision asset manifest when separately served assets are needed. | Studio reconnects to the intended T3 run. Publish and restore select the right files at the same URL, and private sources stay private. |
| 5. Rehearse the full flow | Use an unfamiliar topic and run the direct Codex comparison. Open the lesson on a phone, try the activity, then revise and restore it. | The professor can complete the flow and judge which lesson teaches the topic better. |

Use the rehearsal to decide whether the job runtime or backend needs to change. Keep the validated library alternatives and deployment choices in the [implementation reference](implementation-reference.md). See the [deployment notes](../README.md#oracler-deployment) for the running service.
