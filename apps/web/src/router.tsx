import {
	createRootRoute,
	createRoute,
	createRouter,
	Link,
	Outlet,
	useRouterState,
} from "@tanstack/react-router";
import { m } from "motion/react";
import { Logo } from "./components/Logo";
import { APP_NAME, REPO_URL } from "./lib/brand";
import { Toaster } from "./lib/toast";
import { DocumentsPage } from "./routes/documents";
import { InsightsPage } from "./routes/insights";
import { ReportPage } from "./routes/report";
import { ReviewPage } from "./routes/review";

/** Each section owns the paths under it, so a receipt's review page still marks Receipts. */
const NAV = [
	{
		to: "/",
		label: "Receipts",
		owns: (p: string) => p === "/" || p.startsWith("/documents/"),
	},
	{ to: "/report", label: "Write-offs", owns: (p: string) => p === "/report" },
	{
		to: "/insights",
		label: "Insights",
		owns: (p: string) => p === "/insights",
	},
] as const;

function Header() {
	const path = useRouterState({ select: (s) => s.location.pathname });
	return (
		<header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-background">
			<div className="mx-auto flex h-[calc(var(--header-height)-1px)] max-w-6xl items-center gap-8 px-6">
				<Link
					to="/"
					className="flex shrink-0 items-center gap-2 rounded-md text-[15px] font-semibold tracking-tight transition-[opacity,transform] duration-(--duration-fast) ease-out hover:opacity-75 active:scale-[0.97]"
				>
					<Logo fold />
					{APP_NAME}
				</Link>
				<nav aria-label="Main" className="flex items-center gap-1">
					{NAV.map(({ to, label, owns }) => {
						const active = owns(path);
						return (
							<Link
								key={to}
								to={to}
								activeOptions={{ exact: true }}
								data-active={active || undefined}
								className="group/nav relative flex h-[30px] items-center rounded-md px-2.5 text-sm font-medium text-muted-foreground transition-[color,background-color] duration-(--duration-fast) ease-out hover:bg-foreground/[0.04] hover:text-foreground data-active:text-foreground"
							>
								<span className="transition-transform duration-(--duration-fast) ease-out group-active/nav:scale-[0.97]">
									{label}
								</span>
								{active && (
									<m.span
										layoutId="nav-indicator"
										aria-hidden
										className="absolute inset-x-2.5 -bottom-[14px] h-0.5 bg-foreground"
									/>
								)}
							</Link>
						);
					})}
				</nav>
			</div>
		</header>
	);
}

function Shell() {
	return (
		<div className="flex min-h-svh flex-col">
			<Header />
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
