# Mentora

Create a short lesson in one conversation, share it at an unlisted URL, and revise it at the same address. A learner can open the link without an account and interact with the lesson in their browser.

## Run the first slice

Use Node.js 22.13 or later.

```sh
git submodule update --init -- templates/lesson
npm ci
npm start
npm test
```

Open [the creator](http://127.0.0.1:4310), choose a learning-time target, and select **Try the plant-growth example**. Send the prompt, review the goal and format, and choose **Build lesson**. In the live lesson, step through the carbon diagram, try the quiz, or play the media. Back in the conversation, request “Add an easier worked example.” Build again, refresh the live URL, then select revision 1 and choose **Restore** to roll back. Turn off **Share when checks pass** to preview a private draft first.

Mentora includes three 15-minute lessons. Trace carbon and compare fresh and dry plant mass, fix a calculator by editing its operator rules, or write a museum caption after comparing two archival photographs. Each demo works without an account or runtime API calls. Local starter builds cover plant growth and the easier-example revision. T3 mode uses the selected duration as a target for new topics. [Open the local demo collection](http://127.0.0.1:4310/demos) · [Demo coverage](docs/demo-coverage.md)

## Connect the services

Mentora copies the starter files into each new lesson's first commit on `main`. The template includes instructions, source and scene folders, a logo, and Pele. Run `npm run tools` in the lesson workspace to list the subject-specific profiles and add the one a lesson needs. Deploy the `templates/lesson` checkout alongside the application files. [Public lesson template](https://github.com/Raghav-56/lesson-studio-template)

Keep service settings in the server process. Defaults bind to loopback and store SQLite under `.lesson-studio/`. Set `STUDIO_DATA` to use a separate directory, and `STUDIO_GITHUB_ORG` to enable private repository sync. A network-facing listener requires `STUDIO_KEY`. The creator signs in as `creator` with that key. Set `STUDIO_ORIGIN` to the creator origin and `STUDIO_LEARNER_ORIGIN` to the separate learner origin to return externally reachable links. Set `STUDIO_LEARNER_ORIGIN_KEY` when the learner host comes through an authenticated edge proxy. Run one service process per database.

| Setting | Purpose |
| --- | --- |
| `T3_PROJECT`, `T3_WORKTREE_BASE` | Enable open-topic generation through the server host’s installed `t3` CLI. Use the registered Mentora project and a base ref for legacy demo worktrees. New lessons register a dedicated T3 project on first contact. |
| `T3_LESSON_PROJECTS_DIR`, `TEACHING_SKILLS_DIR` | Optional locations for lesson repo checkouts and the installed skills. Defaults are `STUDIO_DATA/repos` and `~/.agents/skills`. |
| `T3_PROVIDER`, `T3_MODEL`, `T3_REASONING_EFFORT` | Set the provider, default build model, and optional reasoning effort. The deployed demo defaults to GPT-6.1 Terra with medium reasoning. |
| `T3_BUILD_MODELS` | Comma-separated additional build models available on the configured provider. With Codex CLIProxy and GPT-6.1 Terra as the default, the picker also offers GPT-6 Luna and GPT-6.2 Sol. A discussion uses its existing T3 thread. |
| `MANIM_PYTHON` | Python with Manim CE installed. On oracler the verified interpreter is `/home/ubuntu/manim-studio/.venv/bin/python`. FFmpeg is used to prepare media for browser playback. |
| `VOICE_LAB_URL`, `VOICE_LAB_API_TOKEN` | Voice Lab origin and server-side TTS token. Oracler’s authenticated loopback route is `http://127.0.0.1:18765`. |
| `VOICE_LAB_REALTIME_VOICE`, `VOICE_LAB_NARRATION_VOICE` | Optional Kokoro voice IDs. Defaults are Heart for chat and Emma for narration. |
| `T3_SPEECH_ENABLED`, `T3CODE_HOME` | Transcription uses the running local T3 Code environment and its selected speech model. It defaults on when `T3_PROJECT` is set. Use `0` to disable it or `1` to enable it in starter mode. `T3CODE_HOME` identifies a non-default T3 data directory. |

With speech configured, **Start recording** and **Stop recording** put an editable T3 transcript in the composer. Mentora converts the browser recording with FFmpeg and sends it to the loopback T3 service using a short-lived scoped session. Oracler currently uses Parakeet Unified English. **Speak replies** plays short marked passages through Voice Lab, subject to the browser's autoplay controls. Microphone capture requires loopback or HTTPS.

### Lesson library

Open **Lesson library** from the creator to browse the shared SQLite records. The visible list refreshes automatically. Filter by title or status, resume the conversation, and open the latest preview, live page, or private repo. Use **Manage** to publish the latest draft, unpublish the lesson, or move it to Trash.

Trash takes the public page offline. Restore a lesson as a private draft or permanently delete its Mentora record and hosted media. GitHub and T3 copies are managed separately. The library requires creator authentication. MCP clients can use `lesson_list`.

### Creator workspace

Type or record in the composer. Use the time control for lesson setup and the paperclip for private sources. Once the lesson has a T3 thread, **Discuss** sends a teaching question to that thread. **Revise** starts a new build. **Preview** opens the latest draft, and **Lesson revisions** lets you inspect or publish a selected revision.

The creator uses React, TypeScript, and assistant-ui's External Store Runtime. Mentora's lesson API owns the conversation and the available actions. Vite builds the creator to `dist/creator`. `npm start` builds it before launching Node.

Pele renders Mermaid in creator replies and in lesson pages. Use a `mermaid` fence in a reply or `<pre><code class="language-mermaid">` with HTML-escaped source in a lesson page. Mentora displays the diagram as an SVG image and keeps the source available. The local authoring bundles in `dist/lesson-tools` also supply KaTeX and Observable Plot.

Mentora uses Shiki to highlight common code languages in creator replies. The server returns text and colors, and the creator displays unsupported languages as plain code.

The recording meter adapts the level history from [T3 Code's voice waveform](https://github.com/pingdotgg/t3code/blob/df09ced7688dec80a9c66c80181144cfb50f62ce/apps/web/src/components/chat/VoiceInputPill.tsx). [T3 Code license](web/creator/T3-CODE-LICENSE.txt)

### Teaching and media

A build or revision starts a fresh T3 thread in an isolated worktree for the same lesson project. The instructions live in [prompts/lesson-task.md](prompts/lesson-task.md). The [lesson design guide](prompts/lesson-design.md) asks the thread to choose the subject's most useful representation, build the page around it, and check the learner's first action on desktop and phone. The thread chooses pedagogy, layout, interaction, and media. It reads relevant skill and source pointers and writes `site/index.html`. A blocker goes in `question.txt`. Mentora reports fixed milestones for workspace preparation, drafting, file checks, and saving. The creator API sends the lesson conversation and these milestones. It leaves out build prompts, worktree paths, and the runner's raw transcript. **Discuss** sends a question to the existing thread and saves the reply without creating a revision.

The site uses inline CSS and JavaScript and can have optional `site/video.mp4` or `site/audio.mp3`. Manim source belongs under `scenes/`. Mentora validates the artifact, snapshots it as a revision, and serves its scripts in a sandboxed document. Drafts require creator authorization. The prior published revision stays live while new work runs.

Uploads appear under **Private source material** with a save and sync receipt. Click a filename to read the saved private text. With `STUDIO_GITHUB_ORG=Nebula-Inc`, the server's GitHub CLI login provisions one verified private repository per lesson. The service mirrors `sources/`, `site/index.html`, and Manim source. Rendered media stays on the lesson host. If GitHub is unavailable, the app retains the local files and exposes **Sync to GitHub** for retry.

### Module map

- `prompts/` owns the model instructions. `lib/teaching.js` adds the relevant source and installed-skill paths.
- `lib/agent.js` owns task launch and completion. `lib/projects.js` registers the dedicated lesson workspaces.
- `lib/site.js` validates the files a task produces. `lib/studio.js` owns revisions, source state, and publication.
- `lib/repository.js` verifies the remote is private and syncs the lesson snapshot. GitHub credentials stay with the service.

See [Checkpoint work](AGENTS.md#checkpoint-work) for Mentora milestones and generated lesson history.

The pre-made lesson's media is checked in. To rerender it, use the [Voice Lab script](demo/carbon-narration.json) with the speech-generation skill's narration job runner and set its project directory to `demo/media`. The [timing manifest](demo/carbon-timing.json) records the measured clips used for this render. Run the following from a Manim CE environment:

```sh
python -m manim -qm --media_dir /tmp/lesson-studio-render demo/carbon.py FollowCarbon
ffmpeg -i /tmp/lesson-studio-render/videos/carbon/720p30/FollowCarbon.mp4 -c:v copy -af loudnorm=I=-16:TP=-1.5:LRA=11 -c:a aac -b:a 112k -ar 48000 -movflags +faststart demo/carbon.mp4
ffmpeg -ss 1.2 -i demo/carbon.mp4 -vn -c:a libmp3lame -q:a 4 demo/carbon.mp3
ffmpeg -ss 0.3 -i demo/carbon.mp4 -frames:v 1 -quality 90 demo/film-poster.webp
```

If the clip durations change, use the timing manifest to update the captions, chapter track, and jump buttons. The narration starts 1.2 seconds into the film. [Captions](demo/carbon.vtt) · [Chapter track](demo/carbon-chapters.vtt) · [Jump buttons](demo/index.html#film)

### MCP

Connect a Streamable HTTP MCP client to `/mcp` with `Authorization: Bearer <STUDIO_KEY>` when a key is configured. The UI and MCP use the same operations for creation, brief and source inspection, planning, build, media, preview, publish, unpublish, and restore. Inspect the lesson to follow asynchronous work. A separate renderer can attach a validated MP4 or MP3 using `PUT /api/media/{id}/{revision}/{video|audio}` after requesting its slot. The learner URL lives under `/l/` and only serves the currently published revision and its assets.

For the full university demo, use the same opening prompt and model in both Mentora and direct Codex where practical. The slice keeps lesson history and media on oracler. The deployed demo uses `Nebula-Inc` for private lesson repositories.

## Oracler deployment

- Configure the creator and authenticated MCP at `https://mentora.shadowmoon.tech`.
- Configure the public learner edge at `https://lessons.mentora.shadowmoon.tech/l/<slug>`. The Cloudflare `lesson-studio-learner` Worker needs this Custom Domain and its own edge certificate. It forwards lesson reads and video ranges to the proxied `mentora-learner-origin.shadowmoon.tech` Caddy route. Configure DNS and TLS for the new hosts and ensure they route to the intended edge and origin services.
- The user service listens on `127.0.0.1:4311` with a private environment file. Its stable code snapshot and state live under `~/.local/share/lesson-studio/app` and `~/.local/state/lesson-studio`. The Caddy site and systemd unit in `deploy/` document that interface.
- For each merge to `main`, stage that revision and the pinned lesson template. Run `npm ci`, `npm run typecheck`, and `npm test`. The tests build the creator and authoring tools. Ship `dist/creator` and `dist/lesson-tools` with the service files. Verify the authenticated creator, demo, and a rendered diagram after deploying.
- The origin alias uses the existing single-level wildcard certificate. The Worker sends an origin key that the app verifies on learner requests. Keep the matching values in the Worker secret `LEARNER_ORIGIN_KEY` and the private service environment. The edge forwards no creator credentials, and the alias rejects direct reads. Both Caddy routes preserve the Cloudflare-only firewall policy.
- Keep `STUDIO_PUBLISH_ENABLED=0` while the learner edge is unavailable. Enable it after public HTTPS serves a published page and an asset range correctly.

### Team pilot

Mentora can host owner and teammate accounts in one service and SQLite database. The separate Shared Identity project operates the OpenAuth issuer. Register Mentora with the client ID `lesson-studio` and the exact callback `<STUDIO_ORIGIN>/auth/callback`. In Mentora’s private service environment set `STUDIO_IDENTITY_ISSUER`, `STUDIO_OWNER_EMAIL`, `STUDIO_PILOT_PROXY` (loopback model proxy), and `STUDIO_PILOT_PROXY_TOKEN`. Keep `STUDIO_KEY` for owner recovery and MCP. Set `STUDIO_IDENTITY_CLIENT_ID` if the issuer assigned a different client ID. For the Shared Identity fixture use issuer `http://127.0.0.1:3400` and Mentora origin `http://127.0.0.1:3401`.

The owner’s first login binds the configured verified email to the issuer’s stable identity ID. To invite a teammate, add their email under **Team access and quota** in the owner’s `/admin` and share the sign-in link. Invitations expire after seven days. Each email binds to one issuer identity, so teammates should use the same sign-in method on later visits. Revoking access also invalidates that user’s Mentora sessions.

Teammates see their own drafts at `/library`. The owner can see every lesson and preview in `/admin`. GPT-6.1 Terra and GPT-6 Luna share five requests across the team. Builds, revisions, and retries each reserve one request before work starts, including attempts that later fail. The owner can add the next five at zero from `/admin`. Mentora records new requests and refills. Existing previews and the demo collection remain available at zero.

For the first cutover, stop both legacy Mentora services and back up both SQLite databases. Import the old team database into the owner database before accepting requests on the combined service:

```sh
node scripts/import-team-pilot.mjs \
  ~/.local/state/lesson-studio/studio.sqlite \
  ~/.local/state/lesson-studio-team/studio.sqlite
```

The import retains lesson and revision IDs, media, and the exact quota. Old team lessons appear in the owner library under **Legacy team pilot** because the shared login had no individual ownership. Restart only the owner service with identity settings, verify both roles and an existing learner URL, then redirect the old team hostname to the canonical Mentora host with its path and query. Keep the legacy service configuration and the backups for rollback.

The operator can also check the team balance and refill from the host. Use the database that serves the pilot, which is the owner database after cutover:

```sh
node scripts/pilot-quota.mjs status ~/.local/state/lesson-studio/studio.sqlite
node scripts/pilot-quota.mjs refill ~/.local/state/lesson-studio/studio.sqlite
```
