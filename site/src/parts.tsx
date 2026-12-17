import { type ReactNode, useState, useSyncExternalStore } from "react";
import { NAMES, type Name, stats, Trace, type Tracer, type View } from "./Trace";

export const REPO = "https://github.com/FlozzyDev/IconForge";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
	listeners.add(fn);
	window.addEventListener("popstate", fn);
	return () => {
		listeners.delete(fn);
		window.removeEventListener("popstate", fn);
	};
};

export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
	const path = usePath();
	return (
		<a
			href={to}
			className={className}
			aria-current={path === to ? "page" : undefined}
			onClick={(e) => {
				if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
				e.preventDefault();
				window.history.pushState(null, "", to);
				for (const fn of listeners) fn();
				window.scrollTo(0, 0);
			}}
		>
			{children}
		</a>
	);
}

export const Mark = () => (
	<svg viewBox="0 0 32 32" aria-hidden="true">
		<path d="M6 25C6 13 13 7 25 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
		<rect x="3" y="22" width="6" height="6" fill="#c6f432" />
		<rect x="22" y="4" width="6" height="6" fill="#c6f432" />
	</svg>
);

export function Head({ label, title, children }: { label: string; title: string; children?: ReactNode }) {
	return (
		<div className="head">
			<div className="rule label">{label}</div>
			<h2>{title}</h2>
			{children && <p className="lede">{children}</p>}
		</div>
	);
}

export function Code({ children }: { children: string }) {
	const [copied, setCopied] = useState(false);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(
				children
					.split("\n")
					.map((line) => line.replace(/\s+#.*$/, ""))
					.join("\n"),
			);
			setCopied(true);
			setTimeout(() => setCopied(false), 1600);
		} catch {
			// The clipboard is not always allowed; the text can still be selected.
		}
	};
	return (
		<div className="code">
			<pre>
				{children.split("\n").map((line, i) => {
					const at = line.search(/\s+#/);
					return (
						<span key={i}>
							{at < 0 ? line : line.slice(0, at)}
							{at >= 0 && <span className="c">{line.slice(at)}</span>}
							{"\n"}
						</span>
					);
				})}
			</pre>
			<button type="button" className="btn small" onClick={copy}>
				{copied ? "Copied" : "Copy"}
			</button>
		</div>
	);
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** The same drawing traced twice. Left of the bar is VTracer's result, right of it IconForge's. */
export function Split({ name }: { name: Name }) {
	const [at, setAt] = useState(50);
	return (
		<div className="split">
			<div className="layer" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>
				<Trace name={name} tracer="vtracer" view="points" />
			</div>
			<div className="layer" style={{ clipPath: `inset(0 0 0 ${at}%)` }}>
				<Trace name={name} tracer="iconforge" view="points" />
			</div>
			<div className="bar" style={{ left: `${at}%` }} />
			<div className="tag l">
				<span className="label soft">VTracer</span>
				<b>{fmt(stats(name, "vtracer").points)}</b>
				<span className="label soft">points</span>
			</div>
			<div className="tag r">
				<span className="label soft">IconForge</span>
				<b>{fmt(stats(name, "iconforge").points)}</b>
				<span className="label soft">points</span>
			</div>
			<div className="hint label">Drag to compare</div>
			<input
				type="range"
				min={4}
				max={96}
				value={at}
				onChange={(e) => setAt(Number(e.target.value))}
				aria-label="Compare the two traces: left shows VTracer, right shows IconForge"
			/>
		</div>
	);
}

const TRACERS: [Tracer, string][] = [
	["vtracer", "VTracer"],
	["iconforge", "IconForge"],
];
const VIEWS: [View, string][] = [
	["filled", "Filled"],
	["lines", "Outlines"],
	["points", "Points"],
];

/** Every benchmark icon, both tracers, three ways of looking. */
export function Bench() {
	const [name, setName] = useState<Name>("rocket");
	const [tracer, setTracer] = useState<Tracer>("iconforge");
	const [view, setView] = useState<View>("points");
	const now = stats(name, tracer);
	const other = stats(name, "vtracer");
	return (
		<div className="bench">
			<div className="picker">
				{NAMES.map((n) => (
					<button key={n} type="button" aria-pressed={n === name} aria-label={n} onClick={() => setName(n)}>
						<img src={`/traces/${n}.png`} alt="" loading="lazy" />
					</button>
				))}
			</div>
			<div className={`stage ${view === "filled" ? "light" : ""}`}>
				<Trace name={name} tracer={tracer} view={view} />
			</div>
			<div className="panel">
				<div className="stack">
					<div className="seg">
						{TRACERS.map(([key, text]) => (
							<button key={key} type="button" aria-pressed={key === tracer} onClick={() => setTracer(key)}>
								{text}
							</button>
						))}
					</div>
					<div className="seg">
						{VIEWS.map(([key, text]) => (
							<button key={key} type="button" aria-pressed={key === view} onClick={() => setView(key)}>
								{text}
							</button>
						))}
					</div>
				</div>
				<div className="readout">
					<span className="label soft">Points</span>
					<span className="big" style={{ color: tracer === "iconforge" ? "var(--lime)" : undefined }}>
						{fmt(now.points)}
					</span>
					<span className="label soft">
						{tracer === "iconforge" ? `${Math.round((1 - now.points / other.points) * 100)}% fewer than VTracer` : "VTracer at its defaults"}
					</span>
				</div>
				<div className="rows">
					<div>
						<span>Shapes</span>
						<span>{fmt(now.shapes)}</span>
					</div>
					<div>
						<span>File size</span>
						<span>{fmt(now.kb)} KB</span>
					</div>
					<div>
						<span>Likeness</span>
						<span>{now.likeness.toFixed(3)}</span>
					</div>
				</div>
			</div>
		</div>
	);
}

export function Closing() {
	return (
		<section className="band">
			<div className="wrap">
				<div className="stack">
					<h2>Free, open source, and it runs on your own computer.</h2>
					<p>MIT licensed. Nothing is uploaded anywhere.</p>
				</div>
				<div className="actions">
					<Link to="/setup" className="btn solid">
						Set it up
					</Link>
					<a className="btn" href={REPO}>
						Code on GitHub
					</a>
				</div>
			</div>
		</section>
	);
}
