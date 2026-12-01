import {
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Outlet,
} from "@tanstack/react-router";
import { ReceiptText } from "lucide-react";
import { APP_NAME, REPO_URL } from "./lib/brand";
import { Toaster } from "./lib/toast";
import { DocumentsPage } from "./routes/documents";
import { InsightsPage } from "./routes/insights";
import { ReportPage } from "./routes/report";
import { ReviewPage } from "./routes/review";

const navClass =
	"rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-[color,background-color,transform] duration-(--duration-fast) hover:text-foreground active:scale-[0.97]";
const navActive = { className: "!bg-accent !text-accent-foreground" };

function Shell() {
	return (
		<div className="flex min-h-svh flex-col">
			<header className="border-b">
				<div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-6">
					<Link
						to="/"
						aria-label="Home"
						className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground transition-transform duration-(--duration-fast) active:scale-[0.97]"
					>
						<ReceiptText className="size-4" strokeWidth={1.5} />
					</Link>
					<nav className="flex gap-1">
						<Link
							to="/"
							className={navClass}
							activeOptions={{ exact: true }}
							activeProps={navActive}
						>
							Receipts
						</Link>
						<Link to="/report" className={navClass} activeProps={navActive}>
							Write-offs
						</Link>
						<Link to="/insights" className={navClass} activeProps={navActive}>
							Insights
						</Link>
					</nav>
				</div>
			</header>
			<main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
				<Outlet />
			</main>
			<footer className="border-t">
				<div className="mx-auto flex h-12 max-w-6xl items-center justify-between px-6 text-xs text-faint">
					<span>
						{APP_NAME} &copy; {new Date().getFullYear()}
					</span>
					<a
						href={REPO_URL}
						target="_blank"
						rel="noreferrer"
						className="transition-colors duration-(--duration-fast) hover:text-foreground"
					>
						GitHub
					</a>
				</div>
			</footer>
			<Toaster />
		</div>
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

const insightsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/insights",
	component: InsightsPage,
});

const routeTree = rootRoute.addChildren([
	documentsRoute,
	reviewRoute,
	reportRoute,
	insightsRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
