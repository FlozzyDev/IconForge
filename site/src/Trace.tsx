import { useEffect, useRef, useState } from "react";
import traces from "./traces.json";

export type Name = keyof typeof traces;
export type Tracer = "vtracer" | "iconforge";
export type View = "filled" | "lines" | "points";

export const NAMES = Object.keys(traces) as Name[];
export const stats = (name: Name, tracer: Tracer) => traces[name][tracer];

const cache = new Map<string, Promise<unknown>>();

function load<T>(url: string, read: (r: Response) => Promise<T>): Promise<T> {
	if (!cache.has(url)) {
		cache.set(
			url,
			fetch(url).then((r) => {
				if (!r.ok) throw new Error(`${url}: ${r.status}`);
				return read(r);
			}),
		);
	}
	return cache.get(url) as Promise<T>;
}

/** One benchmark drawing, as the tracer wrote it: filled, as bare outlines, or with every anchor point marked. */
export function Trace({ name, tracer, view }: { name: Name; tracer: Tracer; view: View }) {
	const [svg, setSvg] = useState("");
	const [points, setPoints] = useState<number[]>([]);
	const canvas = useRef<HTMLCanvasElement>(null);
	const { w, h } = stats(name, tracer);

	useEffect(() => {
		let live = true;
		const base = `/traces/${name}.${tracer}`;
		load(`${base}.svg`, (r) => r.text()).then((text) => live && setSvg(text));
		load<number[]>(`${base}.json`, (r) => r.json()).then((list) => live && setPoints(list));
		return () => {
			live = false;
		};
	}, [name, tracer]);

	useEffect(() => {
		const el = canvas.current;
		if (!el) return;
		const draw = () => {
			const box = el.getBoundingClientRect();
			const ratio = Math.min(window.devicePixelRatio || 1, 2);
			el.width = Math.round(box.width * ratio);
			el.height = Math.round(box.height * ratio);
			const ctx = el.getContext("2d");
			if (!ctx || view !== "points") return;
			const scale = Math.min(el.width / w, el.height / h);
			const dx = (el.width - w * scale) / 2;
			const dy = (el.height - h * scale) / 2;
			const size = Math.max(2, Math.round(2.6 * ratio));
			ctx.fillStyle = "#c6f432";
			for (let i = 0; i < points.length; i += 2) {
				ctx.fillRect(Math.round(dx + points[i] * scale - size / 2), Math.round(dy + points[i + 1] * scale - size / 2), size, size);
			}
		};
		draw();
		const watch = new ResizeObserver(draw);
		watch.observe(el);
		return () => watch.disconnect();
	}, [points, view, w, h]);

	return (
		<div className={`trace ${view}`}>
			{/* The SVG is one of this site's own files, written by the benchmark. */}
			<div dangerouslySetInnerHTML={{ __html: svg }} />
			<canvas ref={canvas} aria-hidden="true" />
		</div>
	);
}
