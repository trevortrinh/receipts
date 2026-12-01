import {
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Outlet,
} from "@tanstack/react-router";
import { DocumentsPage } from "./routes/documents";
import { ReportPage } from "./routes/report";
import { ReviewPage } from "./routes/review";

const navClass =
	"border-b-2 border-transparent px-1 py-3 text-muted hover:text-ink";

function Shell() {
	return (
		<>
			<header className="border-b border-rule bg-surface">
				<div className="mx-auto flex max-w-[1400px] items-center gap-8 px-5">
					<Link to="/" className="py-3 text-base font-semibold tracking-tight">
						Receipts
					</Link>
					<nav className="flex gap-5">
						<Link
							to="/"
							className={navClass}
							activeOptions={{ exact: true }}
							activeProps={{ className: "!border-accent !text-ink" }}
						>
							Documents
						</Link>
						<Link
							to="/report"
							className={navClass}
							activeProps={{ className: "!border-accent !text-ink" }}
						>
							Write-offs
						</Link>
					</nav>
				</div>
			</header>
			<main className="mx-auto max-w-[1400px] px-5 py-5">
				<Outlet />
			</main>
		</>
	);
}

const rootRoute = createRootRoute({ component: Shell });

const documentsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/",
	component: DocumentsPage,
});

export const reviewRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/documents/$id",
	component: ReviewPage,
});

const reportRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/report",
	component: ReportPage,
});

const routeTree = rootRoute.addChildren([
	documentsRoute,
	reviewRoute,
	reportRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
