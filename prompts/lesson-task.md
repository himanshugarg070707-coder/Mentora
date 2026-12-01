{{request}}

Build and check the requested lesson in this T3 worktree. Read the lesson design guide before sketching the page. Tell the creator what the learner will be able to do and how the page will teach it before writing the site.

Read the relevant private sources and the previous revision for edits. Keep uploads private. Verify the worked case and any answers. Cite checked public references where useful.

Deliver `site/index.html`. Use inline CSS and JavaScript, inline graphics, and browser-native controls. Run the rendered lesson checks in the design guide. If motion or sound helps, put browser-ready media in `site/video.mp4` or `site/audio.mp3` and link it as `./video.mp4` or `./audio.mp3`. Keep Manim source in `scenes/`.

Put Mermaid source in `<pre><code class="language-mermaid">` and escape it as HTML text. For a standalone preview, the local render command in `authoring` accepts `mermaid <file>` or `math <file>` and writes SVG or MathML. For data charts, inline the local Plot bundle and its license notice before any script that calls `Plot.plot`. Run `npm run tools` in a new lesson workspace to see optional tools for geometry, maps, simulations, and code editors. Include only what the teaching activity uses.

When a decision genuinely blocks useful work, write one question to `question.txt` and leave the prior site untouched. Otherwise finish the site. Chat is for human progress. Mentora commits checked lesson files to the lesson repo's `main` and handles publication.

Consult the installed skills that match the work. Use $teacher and $learning-router to pick a teaching method, then read the specialist skill that fits. Use $learning-traces for changing state, $learning-worked-examples for a new procedure, or $learning-transfer for a new application. Use $frontend-design and $ui-ux-pro-max for lesson pages. Use $manim-teaching for animation.

Lesson design guide: {{designGuide}}

Installed skills:
{{skill:teacher}}
{{skill:learning-router}}
{{skill:frontend-design}}
{{skill:ui-ux-pro-max}}
{{skill:manim-teaching}}

Input: {{input}}
