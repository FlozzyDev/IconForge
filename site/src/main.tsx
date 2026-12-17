import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Features, HowItWorks, NotFound, Overview, Setup } from "./pages";
import { Link, Mark, REPO, usePath } from "./parts";
import "./styles.css";

const PAGES: Record<string, () => React.JSX.Element> = {
	"/": Overview,
	"/how-it-works": HowItWorks,
	"/features": Features,
	"/setup": Setup,
};

function App() {
	const Page = PAGES[usePath()] ?? NotFound;
	return (
		<>
			<header className="top">
				<div className="wrap">
					<Link to="/" className="brand">
						<Mark />
						<span>IconForge</span>
					</Link>
					<nav className="nav" aria-label="Pages">
						<Link to="/">Overview</Link>
						<Link to="/how-it-works">How it works</Link>
						<Link to="/features">Features</Link>
						<Link to="/setup">Setup</Link>
					</nav>
					<a className="btn small" href={REPO}>
						GitHub
					</a>
				</div>
			</header>
			<main>
				<Page />
			</main>
			<footer>
				<div className="wrap">
					<span>IconForge is free software under the MIT licence.</span>
					<span>
						Compared against <a href="https://github.com/visioncortex/vtracer">VTracer</a> 0.6 at its defaults. Test icons are in the repo.
					</span>
				</div>
			</footer>
		</>
	);
}

const root = document.getElementById("root");
if (root)
	createRoot(root).render(
		<StrictMode>
			<App />
		</StrictMode>,
	);
