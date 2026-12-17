"""Fit a closed outline of many points with as few lines and cubic curves as hold it within a tolerance.

One cubic is fitted to a run of points by least squares with the end directions fixed, as in
Schneider, "An Algorithm for Automatically Fitting Digitized Curves" (Graphics Gems, 1990).
Where his method splits a failed run at its worst point, this one grows each piece as far as
it will go, which takes fewer pieces.
"""
import numpy as np

REFITS = 4
FIT_POINTS = 64


def unit(v):
    length = float(np.hypot(v[0], v[1]))
    return v / length if length > 1e-9 else np.array([1.0, 0.0])


def resample(points, step=1.0):
    """The same closed outline, as points an even distance apart."""
    closed = np.vstack([points, points[:1]])
    along = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
    count = max(8, int(along[-1] / step))
    at = np.linspace(0, along[-1], count, endpoint=False)
    return np.column_stack([np.interp(at, along, closed[:, 0]), np.interp(at, along, closed[:, 1])])


def find_corners(points, reach, min_turn_degrees):
    """Indexes where the outline turns sharply: the sharpest point of each turn."""
    before = points - np.roll(points, reach, axis=0)
    after = np.roll(points, -reach, axis=0) - points
    cos = (before * after).sum(1) / (np.hypot(*before.T) * np.hypot(*after.T) + 1e-9)
    turn = np.degrees(np.arccos(np.clip(cos, -1, 1)))
    n = len(points)
    corners = []
    for i in np.flatnonzero(turn >= min_turn_degrees):
        window = turn[np.arange(i - reach, i + reach + 1) % n]
        if turn[i] >= window.max() and (not corners or i - corners[-1] > reach):
            corners.append(int(i))
    if len(corners) > 1 and corners[0] + n - corners[-1] <= reach:
        corners.pop()
    return corners


def bezier(ctrl, t):
    t = np.asarray(t)[:, None]
    s = 1 - t
    return s**3 * ctrl[0] + 3 * s * s * t * ctrl[1] + 3 * s * t * t * ctrl[2] + t**3 * ctrl[3]


def chord_lengths(points):
    along = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    return along / along[-1] if along[-1] > 0 else np.linspace(0, 1, len(points))


def one_cubic(points, u, tan1, tan2):
    """The least-squares cubic through the two end points with the two end directions."""
    first, last = points[0], points[-1]
    s = 1 - u
    b1, b2 = 3 * s * s * u, 3 * s * u * u
    a1, a2 = tan1[None, :] * b1[:, None], tan2[None, :] * b2[:, None]
    rest = points - (first[None, :] * (s**3 + b1)[:, None] + last[None, :] * (b2 + u**3)[:, None])
    c00, c01, c11 = (a1 * a1).sum(), (a1 * a2).sum(), (a2 * a2).sum()
    x0, x1 = (a1 * rest).sum(), (a2 * rest).sum()
    det = c00 * c11 - c01 * c01
    chord = float(np.hypot(*(last - first)))
    if abs(det) > 1e-12:
        alpha1, alpha2 = (x0 * c11 - x1 * c01) / det, (c00 * x1 - c01 * x0) / det
    else:
        alpha1 = alpha2 = 0.0
    if alpha1 < 1e-6 * chord or alpha2 < 1e-6 * chord or max(alpha1, alpha2) > 3 * chord + 1e-9:
        alpha1 = alpha2 = chord / 3
    return np.array([first, first + tan1 * alpha1, last + tan2 * alpha2, last])


def worst_miss(points, ctrl, u):
    gaps = ((bezier(ctrl, u) - points) ** 2).sum(1)
    return float(gaps.max())


def nearer_parameters(points, ctrl, u):
    """One Newton step moving each parameter towards the closest place on the curve."""
    d1 = 3 * (ctrl[1:] - ctrl[:-1])
    d2 = 2 * (d1[1:] - d1[:-1])
    t, s = u[:, None], 1 - u[:, None]
    q = bezier(ctrl, u) - points
    q1 = s * s * d1[0] + 2 * s * t * d1[1] + t * t * d1[2]
    q2 = s * d2[0] + t * d2[1]
    bottom = (q1 * q1).sum(1) + (q * q2).sum(1)
    step = np.where(np.abs(bottom) > 1e-12, (q * q1).sum(1) / np.where(bottom == 0, 1, bottom), 0)
    return np.clip(u - step, 0, 1)


def one_piece(points, tan1, tan2, tolerance):
    """The line or cubic that covers points within the tolerance, or None."""
    if len(points) > FIT_POINTS:
        points = points[np.linspace(0, len(points) - 1, FIT_POINTS).round().astype(int)]
    chord = points[-1] - points[0]
    length = float(np.hypot(*chord))
    if len(points) < 3:
        return ("L", points[-1])
    if length > 1e-9:
        rest = points - points[0]
        off = np.abs(chord[0] * rest[:, 1] - chord[1] * rest[:, 0]) / length
        if off.max() <= tolerance * 0.75:
            return ("L", points[-1])
    u = chord_lengths(points)
    ctrl = one_cubic(points, u, tan1, tan2)
    miss = worst_miss(points, ctrl, u)
    for _ in range(REFITS):
        if miss <= tolerance**2 or miss > (4 * tolerance) ** 2:
            break
        u = nearer_parameters(points, ctrl, u)
        ctrl = one_cubic(points, u, tan1, tan2)
        miss = worst_miss(points, ctrl, u)
    return ("C", ctrl[1], ctrl[2], ctrl[3]) if miss <= tolerance**2 else None


def fit_run(points, tan1, tan2, tolerance, reach, out):
    """Append to out the pieces covering points: ("L", end) or ("C", control, control, end).

    Each piece is made as long as it can be: the furthest end that one line or cubic still
    reaches within the tolerance, found by halving.
    """
    last = len(points) - 1

    def back_at(j):
        if j == last:
            return tan2
        near = min(reach, j, last - j)
        return unit(points[j - near] - points[j + near])

    start, leaving = 0, tan1
    while start < last:
        end, piece = last, one_piece(points[start:], leaving, tan2, tolerance)
        if piece is None:
            good, bad = start + 1, last
            piece = ("L", points[good])
            while bad - good > 1:
                middle = (good + bad) // 2
                trial = one_piece(points[start : middle + 1], leaving, back_at(middle), tolerance)
                if trial is None:
                    bad = middle
                else:
                    good, piece = middle, trial
            end = good
        out.append(piece)
        start, leaving = end, -back_at(end)


def end_tangent(points, forward, reach):
    reach = min(reach, len(points) - 1)
    return unit(points[reach] - points[0]) if forward else unit(points[-1 - reach] - points[-1])


def meeting_point(a, dir_a, b, dir_b, limit):
    """Where the line leaving a along dir_a meets the line arriving at b along dir_b, if nearby."""
    cross = dir_a[0] * dir_b[1] - dir_a[1] * dir_b[0]
    if abs(cross) < 0.2:
        return None
    gap = b - a
    along_a = (gap[0] * dir_b[1] - gap[1] * dir_b[0]) / cross
    along_b = (dir_a[0] * gap[1] - dir_a[1] * gap[0]) / cross
    if not (0 <= along_a <= limit and 0 <= along_b <= limit):
        return None
    return a + dir_a * along_a


def sharpen(points, corners, trim, reach):
    """Undo the rounding of each corner: carry the two sides straight on until they meet."""
    points = points.copy()
    n = len(points)
    for i, c in enumerate(corners):
        if len(corners) > 1:
            before, after = corners[i - 1], corners[(i + 1) % len(corners)]
            if min((c - before) % n, (after - c) % n) < 2 * (trim + reach):
                continue
        elif n < 4 * (trim + reach):
            continue
        a, b = points[(c - trim) % n], points[(c + trim) % n]
        dir_a = unit(a - points[(c - trim - reach) % n])
        dir_b = unit(points[(c + trim + reach) % n] - b)
        tip = meeting_point(a, dir_a, b, dir_b, 4 * trim)
        if tip is None:
            continue
        for step in range(1, trim):
            points[(c - trim + step) % n] = a + (tip - a) * step / trim
            points[(c + step) % n] = tip + (b - tip) * step / trim
        points[c] = tip
    return points


def fit_closed(points, tolerance, corner_reach, corner_degrees):
    """(start point, pieces) for a closed outline. Corners stay sharp; the rest joins smoothly."""
    points = resample(np.asarray(points, dtype=float))
    reach = max(3, corner_reach)
    corners = find_corners(points, corner_reach, corner_degrees)
    points = sharpen(points, corners, corner_reach, reach)
    pieces = []
    if not corners:
        ring = np.vstack([points, points[:1]])
        through = unit(points[reach % len(points)] - points[-reach])
        fit_run(ring, through, -through, tolerance, reach, pieces)
        return points[0], pieces
    ring = np.roll(points, -corners[0], axis=0)
    stops = [c - corners[0] for c in corners] + [len(points)]
    ring = np.vstack([ring, ring[:1]])
    for a, b in zip(stops, stops[1:]):
        run = ring[a : b + 1]
        fit_run(run, end_tangent(run, True, reach), end_tangent(run, False, reach), tolerance, reach, pieces)
    return ring[0], pieces
