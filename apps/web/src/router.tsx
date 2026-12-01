import {
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Outlet,
} from "@tanstack/react-router";
import { ReceiptText } from "lucide-react";
import { DocumentsPage } from "./routes/documents";
import { ReportPage } from "./routes/report";
import { ReviewPage } from "./routes/review";

const navClass =
	"rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
const navActive = { className: "!bg-accent !text-accent-foreground" };

function Shell() {
	return (
		<>
			<header className="border-b">
				<div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-6">
					<Link
						to="/"
						aria-label="Home"
						className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground"
					>
						<ReceiptText className="size-4" />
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
					</nav>
				</div>
			</header>
			<main className="mx-auto max-w-6xl px-6 py-8">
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
