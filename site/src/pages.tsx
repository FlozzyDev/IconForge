import { Bench, Closing, Code, Head, Link, REPO, Split } from "./parts";

export function Overview() {
	return (
		<>
			<section className="first">
				<div className="wrap hero">
					<div className="hero-copy">
						<div className="rule label">Picture in, clean SVG out</div>
						<h1>
							Fewer points.
							<br />
							Same picture.
						</h1>
						<p className="lede">
							IconForge turns a picture into an SVG you can edit: few shapes, few points, each colour a layer. Automatic tracers follow every pixel. This one
							decides what matters first.
						</p>
						<div className="actions">
							<Link to="/setup" className="btn solid">
								Set it up
							</Link>
							<a className="btn" href={REPO}>
								Code on GitHub
							</a>
						</div>
					</div>
					<Split name="dino" />
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Measured" title="Nine icons, two tracers.">
						The same nine pictures traced with VTracer at its defaults and with IconForge at its defaults. One command in the repo reproduces every number.
					</Head>
					<div className="stats">
						<div className="stat">
							<span className="label soft">Points</span>
							<span className="big">8,191</span>
							<span className="was">
								was <s>46,536</s>
							</span>
						</div>
						<div className="stat">
							<span className="label soft">Shapes</span>
							<span className="big">749</span>
							<span className="was">
								was <s>5,177</s>
							</span>
						</div>
						<div className="stat">
							<span className="label soft">File size</span>
							<span className="big">274 KB</span>
							<span className="was">
								was <s>3,183 KB</s>
							</span>
						</div>
						<div className="stat">
							<span className="label soft">Likeness to the picture</span>
							<span className="big">0.880</span>
							<span className="was">
								was <s>0.790</s>
							</span>
						</div>
					</div>
					<p className="soft" style={{ marginTop: 18, maxWidth: "46em" }}>
						Points are path anchors. Likeness is SSIM between the picture and the rendered SVG, where 1.0 is identical. VTracer can be tuned down to about 25,000
						points on these icons; the rest of the gap comes from how the shapes are built, not from a setting.
					</p>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Look for yourself" title="Every point, on every icon.">
						These are the real files the benchmark wrote. Pick an icon, switch tracer, and turn the points on.
					</Head>
					<Bench />
				</div>
			</section>

			<section>
				<div className="wrap pair flip">
					<figure>
						<div className="shot">
							<img src="/shots/app.png" alt="The IconForge page: a picture on the left of a divider, its SVG with anchor points on the right, sliders and a palette beside it" />
						</div>
						<figcaption>The page, running on your own machine. Picture left of the divider, SVG and its points on the right.</figcaption>
					</figure>
					<div className="stack">
						<div className="rule label">Three ways in</div>
						<h2>A page, a command, or a sentence.</h2>
						<ul className="plain">
							<li>
								<b style={{ color: "#fff" }}>The page.</b> Trace, compare, simplify with sliders and boxes, then finish by hand.
							</li>
							<li>
								<b style={{ color: "#fff" }}>The command line.</b> One picture or a whole folder, with or without the background removed.
							</li>
							<li>
								<b style={{ color: "#fff" }}>Claude Code.</b> Say what you want in plain words. It looks at the picture, changes the recipe and traces again.
							</li>
						</ul>
						<div className="actions">
							<Link to="/features" className="btn">
								See the features
							</Link>
						</div>
					</div>
				</div>
			</section>
			<Closing />
		</>
	);
}

const STEPS: [string, string][] = [
	["Enlarge", "The picture is enlarged to about 1,000 px, so thin lines are more than a pixel wide."],
	["Find the colours", "Colours are found by clustering the flat areas. Close ones are merged."],
	["Assign every pixel", "Each pixel takes its nearest colour, with a little smoothing so edges do not stair-step."],
	[
		"Merge what does not matter",
		"Areas that are small, thin or faint against their surroundings are merged into the most similar neighbour. A small area that contrasts strongly, like an eye highlight, stays.",
	],
	[
		"Stack the shapes",
		"Shapes are stacked largest first with their holes filled, since whatever sits in a hole is drawn on top. Each grows slightly under the ones above it, so no gaps show.",
	],
	[
		"Fit the curves",
		"Each outline is split at its corners and fitted with lines and cubic curves, each made as long as the tolerance allows. Corners rounded off by the smoothing are sharpened back to a point. Circles come out as circles.",
	],
];

export function HowItWorks() {
	return (
		<>
			<section className="first">
				<div className="wrap">
					<Head label="How it works" title="Decide what matters, then draw it once.">
						A pixel-following tracer turns a small cartoon icon into hundreds of overlapping shapes. IconForge works the other way round, in six steps. No model is
						involved in any of them.
					</Head>
					<ol className="steps">
						{STEPS.map(([title, text]) => (
							<li key={title}>
								<div>
									<h3>{title}</h3>
									<p>{text}</p>
								</div>
							</li>
						))}
					</ol>
				</div>
			</section>

			<section>
				<div className="wrap pair">
					<div className="stack">
						<div className="rule label">The judgement calls</div>
						<h2>What sliders cannot know.</h2>
						<p className="soft">
							A slider cannot tell that a five-pixel mark is a letter, or that two blues are the same shadow. A person can, and so can Claude Code, which reads
							pictures.
						</p>
						<p className="soft">
							Each picture gets a folder holding a <code>recipe.json</code>: settings, a fixed palette, colours to show differently, areas to keep, smooth or drop,
							and layer names. Claude Code looks at the picture beside the current result, edits the recipe, builds, and looks again.
						</p>
						<p className="soft">The tracer itself never calls a model. The same recipe always gives the same SVG.</p>
					</div>
					<Code>{`{
  "settings": { "max_colors": 12, "detail": 8, "tolerance": 0.5 },
  "palette": ["#1b1b1f", "#3f8fd6", "#e23b3b", "#ffffff"],
  "recolor": { "#1b1b1f": "#000000" },
  "keep": [{ "box": [130, 38, 153, 64], "why": "the G on the helmet" }],
  "flatten": [{ "box": [60, 200, 180, 300], "why": "fur texture on the belly" }],
  "drop": [{ "at": [41, 187], "why": "compression speck" }],
  "names": [{ "at": [120, 160], "name": "heart" }]
}`}</Code>
				</div>
				<div className="wrap">
					<p className="soft" style={{ marginTop: 18 }}>
						Every field is listed in <a href={`${REPO}/blob/main/docs/recipe.md`}>docs/recipe.md</a>.
					</p>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Limits" title="What it is not for." />
					<ul className="plain" style={{ maxWidth: "46em" }}>
						<li>Made for icons, logos and flat illustration. A photograph or a painting with soft gradients becomes a posterised version of itself.</li>
						<li>Gradients are traced as bands of flat colour.</li>
						<li>Lettering a few pixels tall needs a keep box, and may still come out blocky.</li>
						<li>Editing by hand moves, removes and recolours what is there. Adding points or drawing new shapes is a job for a vector editor.</li>
						<li>The page is for one person on their own machine. It answers only to localhost.</li>
					</ul>
				</div>
			</section>
			<Closing />
		</>
	);
}

const TOOLS: [string, string, string][] = [
	["S", "Smooth texture", "Drag a box over fur, grain or shading that breaks into many small shapes. Faint patches inside it merge away; what stands out stays."],
	["K", "Keep detail", "Drag a box over lettering or a small feature that must survive."],
	["D", "Drop area", "Click something that should not be there."],
	["N", "Name layer", "Click a shape and name it. The name becomes its id in the SVG."],
	["A", "Edit points", "Click a shape, drag its points and curve handles, delete a point or the whole shape, change its colour."],
	["0", "Fit and zoom", "Scroll to zoom in, hold Space to move around, press 0 to fit."],
];

export function Features() {
	return (
		<>
			<section className="first">
				<div className="wrap">
					<Head label="Features" title="Trace, compare, simplify, finish by hand.">
						Everything below is on the page. Nothing needs a terminal once it is running.
					</Head>
					<figure>
						<div className="shot">
							<img src="/shots/app.png" alt="The IconForge page with a honey jar: the picture and its traced SVG either side of a divider" />
						</div>
						<figcaption>The big number is the point count, with a bar against the first trace.</figcaption>
					</figure>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Compare" title="See what you are getting." />
					<div className="cols">
						<div className="card">
							<h3>A divider you drag</h3>
							<p>The picture on one side, the SVG on the other. Slide it across any part of the drawing.</p>
						</div>
						<div className="card">
							<h3>Points and outlines</h3>
							<p>Points shows every anchor and handle. Outlines shows the bare shapes, so overlaps and slivers have nowhere to hide.</p>
						</div>
						<div className="card">
							<h3>The cost of each colour</h3>
							<p>The palette lists every colour with the shapes and points it costs. Remove one and its areas go to the nearest colour left.</p>
						</div>
					</div>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Simplify" title="Four sliders and a handful of boxes.">
						Colours, Simplify, Curve tolerance and Trim edge trace again when released. The tools below fix one place without touching the rest.
					</Head>
					<div className="cols">
						{TOOLS.map(([key, title, text]) => (
							<div className="card" key={title}>
								<span className="key">{key}</span>
								<h3>{title}</h3>
								<p>{text}</p>
							</div>
						))}
					</div>
				</div>
			</section>

			<section>
				<div className="wrap pair">
					<div className="stack">
						<div className="rule label">By hand</div>
						<h2>Finish it point by point.</h2>
						<p className="soft">
							Click a shape to get its points and curve handles. Drag them, delete them, recolour the shape. Ctrl+Z steps back, and Undo steps back through every
							saved change.
						</p>
						<p className="soft">Download the SVG, or the PNG or WebP it was traced from.</p>
					</div>
					<figure>
						<div className="shot">
							<img src="/shots/edit.png" alt="One shape selected, with its anchor points and curve handles showing" />
						</div>
						<figcaption>Editing the points of one shape.</figcaption>
					</figure>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Also" title="The parts around the tracer." />
					<div className="cols">
						<div className="card">
							<h3>Background removal</h3>
							<p>Two models to choose from, run on your own graphics card or processor. Trim edge shaves the pale rim a cut-out leaves behind.</p>
						</div>
						<div className="card">
							<h3>Ask in plain words</h3>
							<p>"Make the outline one solid black." Claude Code looks at the picture, changes the recipe and traces again. It uses your own Claude Code plan.</p>
						</div>
						<div className="card">
							<h3>A command line</h3>
							<p>Trace one picture or a folder, cut out a background, or take a close-up of one area, all without opening the page.</p>
						</div>
					</div>
				</div>
			</section>
			<Closing />
		</>
	);
}

export function Setup() {
	return (
		<>
			<section className="first">
				<div className="wrap">
					<Head label="Setup" title="Three commands.">
						Windows or Linux. You need Python 3.10 or later, <a href="https://docs.astral.sh/uv/">uv</a>, Node 20 or later and <a href="https://pnpm.io/">pnpm</a>.
					</Head>
					<div className="stack" style={{ maxWidth: 820 }}>
						<Code>{`git clone ${REPO}.git
cd IconForge
uv sync
cd frontend && pnpm install && pnpm build && cd ..
uv run python -m backend.main serve`}</Code>
						<p className="soft">
							Then open <code>http://localhost:8000</code>. The nine test icons are in <code>bench/images</code> to try.
						</p>
						<div className="actions">
							<a className="btn solid" href={REPO}>
								Code on GitHub
							</a>
						</div>
					</div>
				</div>
			</section>

			<section>
				<div className="wrap cols two">
					<div className="stack">
						<div className="rule label">Graphics card</div>
						<h3>Optional</h3>
						<p className="soft">
							Background removal uses an NVIDIA graphics card when there is one. <code>uv sync</code> installs the CUDA libraries it needs, so only a current driver
							has to be there. Without a card it runs on the processor, a good deal slower. Tracing does not use the graphics card.
						</p>
					</div>
					<div className="stack">
						<div className="rule label">Claude Code</div>
						<h3>Optional</h3>
						<p className="soft">
							The clean-up pass and the request box need Claude Code installed and signed in, and use your plan. Set <code>ICONFORGE_MODEL</code> to{" "}
							<code>sonnet</code> for a quicker, cheaper pass. Without it, everything else works.
						</p>
					</div>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Command line" title="Without the page." />
					<div style={{ maxWidth: 900 }}>
						<Code>{`uv run python -m backend.main trace picture.png             # output/svg/picture.svg
uv run python -m backend.main trace folder/ --remove-background
uv run python -m backend.main cutout picture.png            # transparent PNG only
uv run python -m backend.main study picture.png             # start work/picture/
uv run python -m backend.main build picture                 # trace again from its recipe
uv run python -m backend.main look picture 60 40 140 110    # close-up of one area`}</Code>
					</div>
				</div>
			</section>

			<section>
				<div className="wrap">
					<Head label="Background removal" title="Two models.">
						Both run through rembg and are downloaded the first time they are used.
					</Head>
					<div className="scroll">
						<table style={{ minWidth: 560 }}>
							<thead>
								<tr>
									<th>Choice</th>
									<th>Model</th>
									<th>Download</th>
									<th>Use</th>
								</tr>
							</thead>
							<tbody>
								<tr>
									<td>Best</td>
									<td>
										<a href="https://huggingface.co/briaai/RMBG-1.4">RMBG-1.4</a>
									</td>
									<td>about 1 GB</td>
									<td>Cleanest edges. Published by BRIA AI for non-commercial use.</td>
								</tr>
								<tr>
									<td>Fast</td>
									<td>
										<a href="https://github.com/xuebinqin/DIS">IS-Net</a>, general use
									</td>
									<td>about 170 MB</td>
									<td>Simple subjects.</td>
								</tr>
							</tbody>
						</table>
					</div>
				</div>
			</section>
			<Closing />
		</>
	);
}

export function NotFound() {
	return (
		<section className="first">
			<div className="wrap stack">
				<div className="rule label">Not found</div>
				<h1>No such page.</h1>
				<div className="actions">
					<Link to="/" className="btn solid">
						Back to the overview
					</Link>
				</div>
			</div>
		</section>
	);
}
