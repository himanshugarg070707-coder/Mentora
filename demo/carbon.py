import json
from pathlib import Path

from manim import (
    Circle, Create, CubicBezier, FadeIn, FadeOut, Line,
    MoveAlongPath, Polygon, Scene, Text, UP, VGroup, VMobject,
)

ROOT = Path(__file__).resolve().parent
INK = "#f4f5df"
BACKGROUND = "#112c23"
GRID = "#335346"
LEAF = "#719b68"
CELLULOSE = "#b9d694"
GOLD = "#f6cb7e"
OXYGEN = "#82b3aa"
LEAD = 1.2


def point(x, y):
    return (x, y, 0)


def label(text, size, color=INK):
    return Text(text, font="DejaVu Sans", font_size=size, color=color)


def node(x, y, radius, fill, letter):
    return VGroup(
        Circle(radius, color=fill, fill_color=fill, fill_opacity=1).move_to(point(x, y)),
        label(letter, 21, BACKGROUND).move_to(point(x, y)),
    )


def leaf_outline():
    leaf = VMobject(color=CELLULOSE, stroke_width=2.5, fill_color=LEAF, fill_opacity=0.9)
    leaf.start_new_path(point(-1.3, -0.65))
    leaf.add_cubic_bezier_curve_to(point(-2, 0.8), point(-0.9, 1.75), point(1.75, 1.8))
    leaf.add_cubic_bezier_curve_to(point(1.74, 0.08), point(0.85, -1.2), point(-0.5, -1.12))
    leaf.add_cubic_bezier_curve_to(point(-0.9, -1.1), point(-1.15, -0.92), point(-1.3, -0.65))
    return VGroup(
        leaf,
        CubicBezier(point(-1.63, -1.03), point(-0.62, -0.46), point(1.27, 0.83), point(1.6, 1.65),
                    color=BACKGROUND, stroke_width=4),
        CubicBezier(point(-0.73, -0.39), point(-0.8, -0.1), point(-0.81, 0.25), point(-0.66, 0.6),
                    color=BACKGROUND, stroke_width=2),
        CubicBezier(point(0.27, 0.38), point(0.7, 0.33), point(1.18, 0.47), point(1.32, 0.65),
                    color=BACKGROUND, stroke_width=2),
        Circle(0.12, color=CELLULOSE, fill_color=BACKGROUND, fill_opacity=1).move_to(point(-1.3, -0.65)),
    )


def sugar(x, y):
    return Polygon(
        point(x - .36, y), point(x - .18, y + .31), point(x + .18, y + .31),
        point(x + .36, y), point(x + .18, y - .31), point(x - .18, y - .31),
        color=CELLULOSE, stroke_width=2.5, fill_color="#53734e", fill_opacity=1,
    )


class FollowCarbon(Scene):
    def construct(self):
        self.camera.background_color = BACKGROUND
        timing = json.loads((ROOT / "media" / "timing.json").read_text())
        for beat in timing["beats"]:
            self.add_sound(str(ROOT / "media" / beat["clip"]), time_offset=LEAD + beat["start_seconds"])

        grid = VGroup(
            *(Line(point(x / 2, -2.2), point(x / 2, 2.35), color=GRID, stroke_width=1)
              for x in range(-25, 26)),
            *(Line(point(-6.25, y / 2), point(6.25, y / 2), color=GRID, stroke_width=1)
              for y in range(-4, 5)),
        )
        title = label("Follow the carbon", 44).to_edge(UP, buff=.36)
        initial = point(-4.8, .15)
        pore = point(-1.3, -.65)
        sugar_center = point(.27, .46)
        cellulose_center = point(4.66, -.12)
        co2 = VGroup(
            Line(point(-5.62, .15), point(-3.98, .15), color=INK, stroke_width=5),
            node(-5.62, .15, .26, OXYGEN, "O"), node(-3.98, .15, .26, OXYGEN, "O"),
        )
        leaf = leaf_outline()
        wall = VGroup(
            CubicBezier(point(3.15, .65), point(4, 1.18), point(5.24, .32), point(6, .72),
                        color=LEAF, stroke_width=5),
            CubicBezier(point(3.15, -.82), point(3.85, -1.25), point(5.18, -.56), point(6, -.89),
                        color=LEAF, stroke_width=5),
        )
        wall_chain = VGroup(
            Line(point(3.14, -.12), point(5.42, -.12), color=CELLULOSE, stroke_width=4),
            *(sugar(x, -.12) for x in [3.14, 3.9, 4.66, 5.42]),
        )
        atom = VGroup(Circle(.37, color=GOLD, stroke_width=2.4), node(0, 0, .25, GOLD, "C"))
        atom.move_to(initial).set_z_index(2)
        locations = VGroup(*(label(text, 25).move_to(point(x, -1.76))
                             for text, x in [("Air", -4.8), ("Leaf", .05), ("Cell wall", 4.68)]))
        self.add(grid, title, co2, leaf, wall, locations, atom)

        path_in = CubicBezier(initial, point(-3.55, .15), point(-2.5, -.86), pore)
        path_sugar = CubicBezier(pore, point(-.82, -.17), point(-.59, .42), sugar_center)
        path_wall = CubicBezier(sugar_center, point(2, .75), point(2.52, -.5), cellulose_center)
        cues = [LEAD + beat["action_seconds"] for beat in timing["beats"]]
        self.wait(cues[0])
        self.play(MoveAlongPath(co2, path_in), MoveAlongPath(atom, path_in), run_time=1.25)
        self.wait(cues[1] - cues[0] - 1.25)
        self.play(MoveAlongPath(atom, path_sugar), FadeOut(co2), FadeIn(sugar(.27, .46)), run_time=1.15)
        self.wait(cues[2] - cues[1] - 1.15)
        self.play(MoveAlongPath(atom, path_wall), FadeIn(wall_chain), run_time=1.5)
        self.wait(cues[3] - cues[2] - 1.5)
        routes = VGroup(path_in.copy(), path_sugar.copy(), path_wall.copy()).set_stroke(GOLD, width=2, opacity=.55)
        recall = label("Carbon dioxide   →   Sugar   →   Cellulose", 26, GOLD).move_to(point(0, 2.41))
        self.play(FadeOut(title, shift=UP * .1), FadeIn(recall), Create(routes), run_time=.85)
        self.wait(LEAD + timing["duration_seconds"] + .6 - cues[3] - .85)
