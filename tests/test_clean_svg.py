import re
import unittest

from PIL import Image, ImageDraw

from backend.clean_svg import trace
from backend.clean_svg.score import shape_counts

RED, BLACK, BLUE = (200, 40, 40, 255), (20, 20, 20, 255), (60, 140, 220, 255)


def picture(draw_on, size=200):
    """A 200 px picture drawn at four times the size and reduced, so its edges are soft like a real one's."""
    big = Image.new("RGBA", (size * 4, size * 4), (0, 0, 0, 0))
    draw_on(ImageDraw.Draw(big))
    return big.resize((size, size), Image.LANCZOS)


def fills(svg):
    return re.findall(r'fill="(#\w+)"', svg)


class PlainShapes(unittest.TestCase):
    def test_a_circle_is_a_circle(self):
        svg = trace(picture(lambda d: d.ellipse((120, 120, 680, 680), fill=RED)))
        match = re.search(r'<circle fill="#\w+" cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"', svg)
        self.assertIsNotNone(match, svg)
        for found, expected in zip(map(float, match.groups()), (100, 100, 70)):
            self.assertAlmostEqual(found, expected, delta=0.6)

    def test_an_ellipse_is_an_ellipse(self):
        svg = trace(picture(lambda d: d.ellipse((80, 220, 720, 580), fill=RED)))
        self.assertIn("<ellipse", svg)

    def test_a_square_has_four_points_and_no_curves(self):
        svg = trace(picture(lambda d: d.rectangle((160, 160, 640, 640), fill=RED)))
        self.assertEqual(shape_counts(svg), {"paths": 1, "shapes": 0, "nodes": 4})
        self.assertNotIn("C", re.search(r'd="([^"]+)"', svg).group(1))

    def test_a_triangle_has_three_points(self):
        svg = trace(picture(lambda d: d.polygon([(400, 100), (700, 650), (100, 650)], fill=RED)))
        self.assertEqual(shape_counts(svg)["nodes"], 3)

    def test_a_thin_arc_is_not_an_ellipse(self):
        svg = trace(picture(lambda d: d.arc((100, 100, 700, 700), 200, 340, fill=RED, width=24)))
        self.assertNotIn("<ellipse", svg)
        self.assertNotIn("<circle", svg)


class Stacking(unittest.TestCase):
    def setUp(self):
        def ring(d):
            d.ellipse((120, 120, 680, 680), fill=BLACK)
            d.ellipse((200, 200, 600, 600), fill=BLUE)

        self.svg = trace(picture(ring))

    def test_an_outline_is_a_whole_shape_under_its_fill(self):
        radii = [float(r) for r in re.findall(r'<circle[^>]* r="([\d.]+)"', self.svg)]
        self.assertEqual(len(radii), 2, self.svg)
        self.assertGreater(radii[0], radii[1])  # the larger, drawn first, lies underneath

    def test_no_shape_has_a_hole_cut_in_it(self):
        self.assertNotIn("evenodd", self.svg)

    def test_a_see_through_hole_stays_a_hole(self):
        def washer(d):
            d.ellipse((120, 120, 680, 680), fill=RED)
            d.ellipse((300, 300, 500, 500), fill=(0, 0, 0, 0))

        self.assertIn("evenodd", trace(picture(washer)))


class Recipes(unittest.TestCase):
    def setUp(self):
        def scene(d):
            d.rectangle((80, 80, 720, 720), fill=RED)
            d.rectangle((120, 120, 132, 132), fill=BLACK)   # a 3 px mark, top left
            d.ellipse((440, 440, 640, 640), fill=BLUE)      # a 50 px dot, bottom right

        self.image = picture(scene)

    def test_a_tiny_mark_is_dropped_unless_its_area_is_kept(self):
        self.assertEqual(len(fills(trace(self.image))), 2)
        kept = trace(self.image, {"keep": [{"box": [26, 26, 37, 37]}]})
        self.assertEqual(len(fills(kept)), 3)

    def test_drop_dissolves_the_area_under_a_point(self):
        svg = trace(self.image, {"drop": [{"at": [135, 135]}]})
        self.assertEqual(len(fills(svg)), 1)

    def test_names_become_ids(self):
        svg = trace(self.image, {"names": [{"at": [135, 135], "name": "dot"}, {"at": [60, 160], "name": "card"}]})
        self.assertRegex(svg, r'<circle id="dot"')
        self.assertRegex(svg, r'<path id="card"')

    def test_a_palette_fixes_the_colours(self):
        svg = trace(self.image, {"palette": ["#ff0000", "#0000ff"]})
        self.assertEqual(set(fills(svg)), {"#ff0000", "#0000ff"})

    def test_recolor_changes_the_fill_and_nothing_else(self):
        image = picture(lambda d: (d.rectangle((0, 0, 800, 800), fill=RED), d.ellipse((200, 200, 600, 600), fill=BLACK)))
        palette = ["#c82828", "#141414"]
        plain = trace(image, {"palette": palette})
        black = trace(image, {"palette": palette, "recolor": {"#141414": "#000000"}})
        self.assertEqual(plain.replace("#141414", "#000000"), black)
        self.assertNotEqual(plain, black)
        with self.assertRaises(ValueError):
            trace(image, {"recolor": {"#141414": "#000000"}})

    def test_flatten_smooths_faint_patches_inside_its_box_only(self):
        faint = (165, 40, 40, 255)
        image = picture(lambda d: (d.rectangle((0, 0, 800, 800), fill=RED),
                                   d.rectangle((80, 80, 160, 160), fill=faint), d.rectangle((560, 560, 640, 640), fill=faint)))
        recipe = {"palette": ["#c82828", "#a52828"]}
        self.assertEqual(len(fills(trace(image, recipe))), 3)
        flattened = trace(image, {**recipe, "flatten": [{"box": [0, 0, 100, 100]}]})
        self.assertEqual(len(fills(flattened)), 2)
        self.assertIn("M140", flattened.split("\n")[2])  # the patch outside the box is the one left

    def test_an_unknown_setting_is_refused(self):
        with self.assertRaises(ValueError):
            trace(self.image, {"settings": {"sharpness": 3}})

    def test_the_same_picture_gives_the_same_svg(self):
        self.assertEqual(trace(self.image), trace(self.image))


if __name__ == "__main__":
    unittest.main()
