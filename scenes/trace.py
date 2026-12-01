import json
import os
from pathlib import Path

from manim import DOWN, UP, FadeIn, FadeOut, RoundedRectangle, Scene, Text, VGroup


def fit(obj, width, height):
    obj.scale(min(1, width / obj.width, height / obj.height))
    return obj


class LessonTrace(Scene):
    def construct(self):
        data = json.loads(Path(os.environ["LESSON_TRACE"]).read_text())
        self.camera.background_color = "#142944"
        title = fit(Text(data["heading"], color="#F2F5FA", font_size=42), 12, 0.8)
        self.add(title.to_edge(UP, buff=0.65))
        for index, step in enumerate(data["steps"], 1):
            color = "#BAF0D6"
            box = RoundedRectangle(width=10.8, height=2.8, corner_radius=0.16, color=color)
            count = Text(f"Step {index} of {len(data['steps'])}", font_size=23, color=color)
            count.next_to(box, UP, buff=0.38)
            label = fit(Text(step["label"], font_size=38, color=color), 10, 0.76)
            detail = fit(Text("\n".join(step["lines"]), font_size=26, color="#F2F5FA"), 9.9, 1.25)
            content = VGroup(label, detail).arrange(DOWN, buff=0.27).move_to(box)
            card = VGroup(box, count, content)
            self.play(FadeIn(card), run_time=0.4)
            reading_time = max(3.0, len(" ".join(step["lines"]).split()) / 2.8)
            narration = step.get("narration")
            if narration:
                self.add_sound(narration["file"])
                reading_time = max(reading_time, narration["seconds"] + 0.35)
            self.wait(reading_time)
            if index < len(data["steps"]):
                self.play(FadeOut(card), run_time=0.3)
