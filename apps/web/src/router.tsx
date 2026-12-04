import {
	createRootRoute,
	createRoute,
	createRouter,
	HeadContent,
	Link,
	Outlet,
	useRouterState,
} from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import { GitHubIcon, RailwayIcon } from "./components/BrandIcons";
import { Logo } from "./components/Logo";
import { Kbd, ShortcutsDialog } from "./components/ShortcutsDialog";
import { ThemeMenu } from "./components/ThemeMenu";
import { APP_NAME, DEPLOY_URL, REPO_URL } from "./lib/brand";
import { documentQuery, queryClient } from "./lib/query";
import { type QueueSearch, validateQueueSearch } from "./lib/queue";
import { useShortcuts } from "./lib/shortcuts";
import { Toaster } from "./lib/toast";
import { DocumentsPage } from "./routes/documents";
import { InsightsPage } from "./routes/insights";
import { ReportPage } from "./routes/report";
import { documentTitle, ReviewPage } from "./routes/review";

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

/** Horizontal padding of a nav link (px-2.5), which the underline is inset by. */
const NAV_INSET_PX = 10;

const pageTitle = (page?: string) => ({
	meta: [{ title: page ? `${page} · ${APP_NAME}` : APP_NAME }],
});

function Header() {
	const path = useRouterState({ select: (s) => s.location.pathname });
	const activeIndex = NAV.findIndex((n) => n.owns(path));
	const nav = useRef<HTMLElement>(null);
	const bar = useRef<HTMLSpanElement>(null);
	const placed = useRef(false);

	// The underline is one element moved by transform, so the slide runs on the
	// compositor while the next page mounts.
	useLayoutEffect(() => {
		const el = bar.current;
		const container = nav.current;
		if (!el || !container) return;
		const place = () => {
			const link = container.querySelectorAll<HTMLElement>("a")[activeIndex];
			if (!link) {
				el.style.opacity = "0";
				placed.current = false;
				return;
			}
			const first = !placed.current;
			if (first) el.style.transition = "none";
			el.style.opacity = "1";
			el.style.transform = `translateX(${link.offsetLeft + NAV_INSET_PX}px) scaleX(${link.offsetWidth - NAV_INSET_PX * 2})`;
			if (first) {
				el.getBoundingClientRect();
				el.style.transition = "";
				placed.current = true;
			}
		};
		place();
		const observer = new ResizeObserver(place);
		observer.observe(container);
		return () => observer.disconnect();
	}, [activeIndex]);

	return (
		<header className="sticky top-0 z-40 border-b bg-background/80 px-(--page-gutter) backdrop-blur-md backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-background">
			<div className="mx-auto flex h-[calc(var(--header-height)-1px)] max-w-(--page-width) items-center gap-4 sm:gap-8">
				<Link
					to="/"
					aria-label={`${APP_NAME} home`}
					className="flex shrink-0 items-center gap-2 rounded-md text-[15px] pointer-coarse:min-h-tap pointer-coarse:min-w-tap font-semibold tracking-tight transition-[opacity,transform] duration-(--duration-fast) ease-out hover:opacity-75 active:scale-[0.97]"
				>
					<Logo fold />
				</Link>
				<nav
					ref={nav}
					aria-label="Main"
					className="relative flex items-center gap-1"
				>
					{NAV.map(({ to, label, owns }) => {
						const active = owns(path);
						return (
							<Link
								key={to}
								to={to}
								activeOptions={{ exact: true }}
								aria-current={active ? "page" : undefined}
								data-active={active || undefined}
								className="group/nav relative flex h-[30px] items-center pointer-coarse:h-tap rounded-md px-2.5 text-sm font-medium text-muted-foreground transition-[color,background-color] duration-(--duration-fast) ease-out hover:bg-foreground/[0.04] hover:text-foreground data-active:text-foreground"
							>
								<span className="transition-transform duration-(--duration-fast) ease-out group-active/nav:scale-[0.97]">
									{label}
								</span>
							</Link>
						);
					})}
					<span
						ref={bar}
						aria-hidden
						className="pointer-events-none absolute -bottom-[14px] left-0 pointer-coarse:-bottom-[7px] h-0.5 w-px origin-left bg-foreground opacity-0 transition-transform duration-(--duration-base) ease-out motion-reduce:transition-none"
					/>
				</nav>
				<div className="ml-auto">
					<ThemeMenu />
				</div>
			</div>
		</header>
	);
}

const FOOTER_LINK =
	"rounded-sm transition-colors duration-(--duration-fast) hover:text-foreground pointer-coarse:flex pointer-coarse:size-tap pointer-coarse:items-center pointer-coarse:justify-center";

function Shell() {
	const [shortcuts, setShortcuts] = useState(false);
	useShortcuts({ "?": () => setShortcuts(true) });
	return (
		<div className="flex min-h-svh flex-col">
			<HeadContent />
			<Header />
			<main className="w-full flex-1 px-(--page-gutter) pt-(--page-top) pb-14">
				<div className="mx-auto max-w-(--page-width)">
					<Outlet />
				</div>
			</main>
			<footer className="border-t px-(--page-gutter)">
				<div className="mx-auto flex h-12 max-w-(--page-width) items-center justify-between text-xs text-faint">
					<span className="flex items-center gap-2">
						<Logo size={18} />
						<span className="sr-only">{APP_NAME}</span>
						&copy; {new Date().getFullYear()}
					</span>
					<span className="flex items-center gap-3.5">
						<button
							type="button"
							aria-label="Keyboard shortcuts"
							title="Keyboard shortcuts"
							onClick={() => setShortcuts(true)}
							className="rounded-sm transition-colors duration-(--duration-fast) hover:*:text-foreground max-sm:hidden"
						>
							<Kbd>?</Kbd>
						</button>
						<a
							href={DEPLOY_URL}
							target="_blank"
							rel="noreferrer"
							aria-label="Deploy on Railway"
							title="Deploy on Railway"
							className={FOOTER_LINK}
						>
							<RailwayIcon className="size-4" />
						</a>
						<a
							href={REPO_URL}
							target="_blank"
							rel="noreferrer"
							aria-label="GitHub repository"
							title="GitHub repository"
							className={FOOTER_LINK}
						>
							<GitHubIcon className="size-4" />
						</a>
					</span>
				</div>
			</footer>
			<ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
			<Toaster />
		</div>
	);
}

function NotFound() {
	return (
		<div className="flex flex-col gap-3">
			<h1 className="type-page-title">Page not found</h1>
			<p className="text-muted-foreground">There is no page at this address.</p>
			<Link
				to="/"
				className="self-start text-sm font-medium text-highlight underline-offset-2 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-tap pointer-coarse:items-center"
			>
				Go to receipts
			</Link>
		</div>
	);
}

const rootRoute = createRootRoute({
	component: Shell,
	notFoundComponent: NotFound,
	head: () => pageTitle(),
});

/**
 * `?filter=` picks a status chip on the list, so other pages can link to it.
 * `?selected=` is the receipt shown in the preview beside the list.
 */
export type DocumentsSearch = QueueSearch & { selected?: string };

export const documentsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/",
	component: DocumentsPage,
	validateSearch: (search: Record<string, unknown>): DocumentsSearch => ({
		...validateQueueSearch(search),
		...(typeof search.selected === "string"
			? { selected: search.selected }
			: {}),
	}),
	head: () => pageTitle(),
});

export const reviewRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/documents/$id",
	component: ReviewPage,
	validateSearch: (search: Record<string, unknown>): QueueSearch =>
		validateQueueSearch(search),
	// Hands the head a cached receipt without holding up the page, which
	// loads and shows its own skeleton and errors.
	loader: ({ params }) =>
		queryClient.getQueryData(documentQuery(params.id).queryKey) ?? null,
	head: ({ loaderData }) =>
		pageTitle(loaderData ? documentTitle(loaderData) : "Receipt"),
});

const reportRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/report",
	component: ReportPage,
	head: () => pageTitle("Write-offs"),
});

const insightsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/insights",
	component: InsightsPage,
	head: () => pageTitle("Insights"),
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
