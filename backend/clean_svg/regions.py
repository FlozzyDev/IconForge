"""Turn a picture into a short list of flat-coloured shapes, stacked largest first.

Each shape is one connected area of one colour with its holes filled in, because whatever
sits in a hole is a smaller shape drawn later on top. So a cartoon's black outline becomes
one silhouette underneath the fills, and no edge between two colours is left as a gap.
"""
import cv2
import numpy as np
from scipy import ndimage

START_COLORS = 24
SAMPLE = 60000
KEEP_AREA = 0.1
PASSES = 4
BESIDE = 0.15  # a neighbour counts when it holds this share of the border
FAINTEST = 5  # no two colours of a picture are closer than this, so larger areas need no look
FLATTEN = 8  # how many times stricter `detail` is inside a flatten box


def prepare(rgba, work_size, trim_edge=0):
    """(rgb, opaque, scale): the picture enlarged to the working size, with clean edges.

    `trim_edge` shaves that many source pixels off the cut-out's edge, for the pale rim a
    background removal can leave.
    """
    rgb, alpha = rgba[..., :3], rgba[..., 3]
    solid = alpha >= 200 if (alpha >= 200).any() else alpha > 0
    nearest = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgb = rgb[nearest[0], nearest[1]]
    h, w = alpha.shape
    scale = max(1.0, work_size / max(h, w))
    size = (round(w * scale), round(h * scale))
    rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC)
    opaque = cv2.resize(alpha, size, interpolation=cv2.INTER_CUBIC) >= 128
    if trim_edge > 0:
        reach = 2 * round(trim_edge * scale) + 1
        inside = cv2.erode(np.pad(np.uint8(opaque), 1), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (reach, reach)))
        opaque = inside[1:-1, 1:-1].astype(bool)
    return rgb, opaque, scale


def to_lab(rgb):
    return cv2.cvtColor(rgb.astype(np.float32) / 255, cv2.COLOR_RGB2LAB)


def to_hex(lab):
    rgb = cv2.cvtColor(np.float32(lab).reshape(1, 1, 3), cv2.COLOR_LAB2RGB).reshape(3)
    return "#%02x%02x%02x" % tuple(int(round(c)) for c in np.clip(rgb * 255, 0, 255))


def pick_colors(lab, opaque, max_colors, merge_distance, seed=0):
    """The picture's real colours, as Lab rows. Soft edges are left out of the count."""
    light = lab[..., 0]
    slope = np.hypot(cv2.Sobel(light, cv2.CV_32F, 1, 0), cv2.Sobel(light, cv2.CV_32F, 0, 1))
    flat = opaque & (slope <= np.percentile(slope[opaque], 60))
    pixels = lab[flat if flat.any() else opaque]
    rng = np.random.default_rng(seed)
    if len(pixels) > SAMPLE:
        pixels = pixels[rng.choice(len(pixels), SAMPLE, replace=False)]
    k = min(START_COLORS, len(np.unique(pixels.round(), axis=0)))
    cv2.setRNGSeed(seed)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5)
    _, labels, centers = cv2.kmeans(np.float32(pixels), k, None, criteria, 3, cv2.KMEANS_PP_CENTERS)
    weights = np.bincount(labels.ravel(), minlength=k).astype(float)
    centers = [c for c, n in zip(centers.astype(float), weights) if n]
    weights = [n for n in weights if n]
    while len(centers) > 1:
        c = np.array(centers)
        gaps = np.linalg.norm(c[:, None] - c[None], axis=2) + np.eye(len(c)) * 1e9
        i, j = np.unravel_index(gaps.argmin(), gaps.shape)
        if gaps[i, j] > merge_distance and len(centers) <= max_colors:
            break
        total = weights[i] + weights[j]
        centers[i] = (centers[i] * weights[i] + centers[j] * weights[j]) / total
        weights[i] = total
        del centers[j], weights[j]
    return np.array(centers, dtype=np.float32)


def label_pixels(lab, opaque, colors, smooth, keep=None):
    """Index of the nearest colour for every opaque pixel (-1 elsewhere), with edges evened out.

    Inside `keep` (a mask of areas whose fine detail matters) the evening out is a third as strong.
    """
    gaps = np.stack([((lab - c) ** 2).sum(2) for c in colors])
    nearest = gaps.argmin(0)

    def evened(sigma):
        votes = np.stack([cv2.GaussianBlur(np.float32(nearest == i), (0, 0), sigma) for i in range(len(colors))])
        return votes.argmax(0)

    if smooth > 0:
        soft = evened(smooth)
        nearest = np.where(keep, evened(smooth / 3), soft) if keep is not None and keep.any() else soft
    return np.where(opaque, nearest, -1).astype(np.int32)


def paint_boxes(shape, boxes, scale):
    """A mask that is True inside each [x1, y1, x2, y2] box, given in pixels of the original picture."""
    mask = np.zeros(shape, bool)
    for x1, y1, x2, y2 in boxes:
        mask[max(int(y1 * scale), 0) : int(np.ceil(y2 * scale)), max(int(x1 * scale), 0) : int(np.ceil(x2 * scale))] = True
    return mask


def hand_over(labels, doomed, reach):
    """Give the doomed pixels to the nearest colour that stays; far from any, they turn transparent."""
    stay = (labels >= 0) & ~doomed
    if not doomed.any() or not stay.any():
        return labels
    far, (ys, xs) = ndimage.distance_transform_edt(~stay, return_indices=True)
    out = labels.copy()
    out[doomed] = labels[ys, xs][doomed]
    out[doomed & (far > reach)] = -1
    return out


def remove_at(labels, points, scale):
    """Dissolve the area under each (x, y) point into what surrounds it."""
    for x, y in points:
        row, col = int(y * scale), int(x * scale)
        if not (0 <= row < labels.shape[0] and 0 <= col < labels.shape[1]) or labels[row, col] < 0:
            continue
        _, parts = cv2.connectedComponents(np.uint8(labels == labels[row, col]), connectivity=4)
        labels = hand_over(labels, parts == parts[row, col], np.inf)
    return labels


def drop_specks(labels, colors, min_area, min_width, detail, keep=None, flatten=None):
    """Merge areas that are not worth a shape of their own into the most similar colour beside them.

    An area goes when it is too small, too thin, or too faint for its size: its area times
    the square of how far its colour is from its surroundings (Lab distance / 50) is under
    `detail`. A small white highlight stays; a small patch of slightly darker blue does not.
    An area that touches `keep` only goes when it is smaller than KEEP_AREA of the usual minimum.
    An area lying mostly inside `flatten` is judged FLATTEN times as strictly, which smooths
    texture there and leaves what stands out.
    """
    ring = np.ones((3, 3), np.uint8)
    for _ in range(PASSES):
        moves = []
        for color in range(len(colors)):
            mask = np.uint8(labels == color)
            count, parts, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
            if count < 2:
                continue
            areas = stats[:, cv2.CC_STAT_AREA].astype(float)
            depth = cv2.distanceTransform(mask, cv2.DIST_L2, 3)
            deepest = np.zeros(count, np.float32)
            np.maximum.at(deepest, parts.ravel(), depth.ravel())
            gone = (areas < min_area) | (deepest < min_width / 2)
            kept = np.zeros(count, bool)
            if keep is not None:
                kept = np.bincount(parts.ravel(), weights=keep.ravel(), minlength=count) > 0
                gone = np.where(kept, areas < min_area * KEEP_AREA, gone)
            need = np.full(count, float(detail))
            if flatten is not None and flatten.any():
                inside = np.bincount(parts.ravel(), weights=flatten.ravel(), minlength=count)
                need[inside > areas / 2] *= FLATTEN
            for part, box in enumerate(ndimage.find_objects(parts), start=1):
                if not gone[part] and (kept[part] or areas[part] * (FAINTEST / 50) ** 2 >= need[part]):
                    continue
                box = tuple(slice(max(s.start - 1, 0), s.stop + 1) for s in box)
                own = np.uint8(parts[box] == part)
                around = labels[box][(cv2.dilate(own, ring) > 0) & (own == 0)]
                around = around[around >= 0]
                if not len(around):
                    if gone[part]:
                        moves.append((box, own.astype(bool), -1))
                    continue
                beside = np.bincount(around, minlength=len(colors))
                gaps = np.linalg.norm(colors - colors[color], axis=1)
                if not gone[part] and areas[part] * (gaps[beside.argmax()] / 50) ** 2 >= need[part]:
                    continue
                gaps[beside < max(1, BESIDE * len(around))] = np.inf
                moves.append((box, own.astype(bool), int(gaps.argmin())))
        if not moves:
            break
        labels = labels.copy()
        for box, own, target in moves:
            labels[box][own] = target
    return labels


def stack_shapes(labels, grow):
    """([(colour index, mask, (y, x) of the mask's corner)] in drawing order, map of which shape shows at each pixel)."""
    opaque = labels >= 0
    found = []
    for color in range(labels.max() + 1):
        count, parts = cv2.connectedComponents(np.uint8(labels == color), connectivity=8)
        for part, box in enumerate(ndimage.find_objects(parts), start=1):
            own = parts[box] == part
            filled = ndimage.binary_fill_holes(own) & opaque[box]
            found.append((int(filled.sum()), color, box, own, filled))
    found.sort(key=lambda f: -f[0])
    order = np.full(labels.shape, -1, np.int32)
    for i, (_, _, box, own, _) in enumerate(found):
        order[box][own] = i
    pad = int(np.ceil(grow)) + 2
    reach = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * pad - 3, 2 * pad - 3))
    h, w = labels.shape
    shapes = []
    for i, (_, color, box, _, filled) in enumerate(found):
        y0, x0 = max(box[0].start - pad, 0), max(box[1].start - pad, 0)
        y1, x1 = min(box[0].stop + pad, h), min(box[1].stop + pad, w)
        mask = np.zeros((y1 - y0, x1 - x0), np.uint8)
        mask[box[0].start - y0 : box[0].stop - y0, box[1].start - x0 : box[1].stop - x0] = filled
        under = cv2.dilate(mask, reach) & (order[y0:y1, x0:x1] > i)
        shapes.append((color, (mask | under).astype(bool), (y0, x0)))
    return shapes, order
