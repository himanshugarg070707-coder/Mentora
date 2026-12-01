# Lesson forms

Choose a form for the thing the learner needs to notice or do. Start with one activity and add another when it teaches or checks something different.

## Constraints today

Mentora generates self-contained HTML with CSS, JavaScript, embedded graphics, native controls, and optional revision-backed media. It provides local tools for diagrams, equations, charts, geometry, maps, simulations, and editors. The learner sandbox restricts network requests, form submissions, and external assets. [Lesson task](../prompts/lesson-task.md) · [Server policy](../server.js)

The static versions below keep choices and feedback in memory for the current page. Durable progress, instructor review, shared work, and adaptation across visits need a separate learner workflow. Recording and external embeds also need their own capability checks.

## Candidates

| Form | Choose it when | Learner action and example | Low-cost implementation and state |
| --- | --- | --- | --- |
| Predict, then reveal | A system changes in a way learners tend to misread. | In physics, predict how a circuit changes when a second bulb is added, then step through the result and explain a wrong prediction. | Buttons reveal precomputed states in an inline diagram. Current choice is transient. Use a simulation only if changing parameters helps answer the question. |
| Manipulate and compare | A relationship becomes clearer when one condition changes. | Move a point on a triangle and compare its angles, or vary price and inspect a demand curve. | Native range controls update an SVG and a text reading. Embed the model or sample data and label its assumptions. |
| Trace a process | Order and intermediate state matter. | Step through a loop alongside its variables, or follow one transaction through a ledger and balance. | Previous and next buttons display a finite set of checked states. |
| Investigate evidence | Interpretation depends on details in a source. | In history, inspect a primary document and compare two claims against quoted evidence. In literature, select a passage and explain how wording supports a reading. | Put an excerpt or image and accessible annotations together; reveal a model interpretation after the learner responds. Respect source permissions. Instructor feedback on a saved response requires new state. |
| Compare cases or places | The distinction is easier to see across contrasting examples. | In geography, compare rainfall and land use across two regions; in art history, compare how two works use perspective. | Use paired excerpts, images, tables, or an embedded map with a text equivalent. A map is useful only when location matters. |
| Branching decision | The consequences of a choice teach professional judgment. | In project management, choose how to respond to a missed milestone, inspect the consequences, and retry with another choice. | Encode a small decision tree and authored explanations in the page. Keep the path in memory. Cohort reporting or facilitator review needs backend state. |
| Listen and discriminate | The distinction is audible or involves pronunciation. | In a language lesson, hear two short phrases, identify the stressed syllable, then compare with a transcript and explanation. | Use revision-backed audio and native playback controls, with transcript and a text alternative. Recording, automatic pronunciation scoring, and retained attempts need separate capability and privacy work; they are not implied by audio playback. |
| Worked example and faded practice | The learner needs a procedure before independent work. | In statistics, inspect a confidence interval calculation, complete a missing step, then apply it to a new sample. | Show checked steps and a small input with authored feedback. Accept equivalent answers where feasible; an open-ended answer can instead be compared with a model. |
| Artifact critique and revision | Quality depends on applying criteria to a realistic product. | In professional writing, identify an ambiguous request in a sample email and revise it for a specific reader. | Pair an editable text area with a checklist and a sample revision. The learner can copy their text; reliable saving or human review needs new state. |
| Timed media with questions | Timing or a visible change is essential to the explanation. | In music, pause a short performance at a phrase boundary and predict its resolution; in science, inspect a recorded change before the explanation. | Use revision-backed audio or video, native controls, captions or transcript, and separate question controls. A stepwise image or text sequence can be the fallback. |
| Annotated specimen | The learner needs to locate and interpret parts of something. | In architecture, identify the load-bearing parts of a section drawing. In art, compare two details of a painting. | Place named buttons alongside an image or SVG and highlight the corresponding region. Keep a reading order and a text description. |
| Reconstruct a timeline | Sequence or causality is the question. | Place three historical events using dated excerpts, then explain which causal claim the dates support. | Give each item move controls with a keyboard-operable order and an authored check. Accept alternate orders when the evidence leaves some events unordered. |
| Diagnose a mistake | A plausible failed attempt contains the distinction to teach. | In probability, find the first invalid step in a worked solution and repair it. | Let the learner select a step, reveal why that step matters, and offer a fresh near-transfer example. |
| Pocket guide or worksheet | Learners will use the lesson beside a real task or away from a screen. | In field ecology, use a comparison key to make an observation and note the evidence behind it. | Pair a readable reference with short prompts. Use a print stylesheet when people need to carry or annotate it. |

For each choice, keep the evidence, action, and feedback close enough to compare. Verify the facts, example, answer, keyboard operation, mobile reading order, and any media alternative using the [design guide](../prompts/lesson-design.md).

## Published examples

- H5P's activity catalog includes interactive video, image hotspots, interactive books, branching scenarios, and virtual tours. [H5P activity catalog](https://h5p.org/content-types-and-applications)
- PhET's catalog shows how a simulation can make a controlled comparison possible in a browser. [PhET simulation catalog](https://phet.colorado.edu/en/simulations/filter)
- The US National Archives has separate observation and evidence worksheets for documents, maps, photographs, and other sources. [Document analysis worksheets](https://www.archives.gov/education/lessons/worksheets)
- Twine produces interactive fiction as HTML. It provides a reference for branching dialogue and case decisions. [Twine](https://twinery.org/)

The activity forms above can use native HTML controls and local data. Check source permissions and the learner sandbox before embedding or importing an external asset. [Implementation reference](implementation-reference.md)
