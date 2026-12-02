import { CircleAlert, XIcon } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Tone = "ok" | "error";
type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; message: string; tone: Tone; action?: ToastAction };

const DURATION_MS = 4_000;
/** Long enough to read the message and reach the button. */
const ACTION_DURATION_MS = 7_000;

let toasts: Toast[] = [];
let nextId = 0;
const listeners = new Set<() => void>();

const emit = () => {
	for (const l of listeners) l();
};

function dismiss(id: number) {
	toasts = toasts.filter((t) => t.id !== id);
	emit();
}

/** Errors stay until dismissed. Others leave on their own unless hovered. */
export function toast(
	message: string,
	tone: Tone = "ok",
	options: { action?: ToastAction } = {},
) {
	toasts = [...toasts, { id: nextId++, message, tone, ...options }];
	emit();
}

const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => listeners.delete(l);
};

function ToastItem({ t }: { t: Toast }) {
	const [paused, setPaused] = useState(false);
	const left = useRef(t.action ? ACTION_DURATION_MS : DURATION_MS);
	useEffect(() => {
		if (t.tone === "error" || paused) return;
		const start = Date.now();
		const timer = setTimeout(() => dismiss(t.id), left.current);
		return () => {
			clearTimeout(timer);
			left.current -= Date.now() - start;
		};
	}, [paused, t]);

	return (
		<m.div
			initial={{ opacity: 0, y: 12 }}
			animate={{ opacity: 1, y: 0 }}
			exit={{ opacity: 0, y: 4 }}
			role={t.tone === "error" ? "alert" : undefined}
			onPointerEnter={() => setPaused(true)}
			onPointerLeave={() => setPaused(false)}
			onFocus={() => setPaused(true)}
			onBlur={() => setPaused(false)}
			className="pointer-events-auto flex max-w-md items-center gap-3 rounded-md bg-primary py-2 pr-2 pl-4 text-sm text-primary-foreground shadow-lg dark:border dark:bg-popover dark:text-popover-foreground"
		>
			{t.tone === "error" && (
				<CircleAlert
					aria-hidden
					strokeWidth={1.5}
					className="size-4 shrink-0 text-destructive-soft dark:text-destructive"
				/>
			)}
			<span className="min-w-0 py-0.5">{t.message}</span>
			{t.action && (
				<button
					type="button"
					onClick={() => {
						t.action?.onClick();
						dismiss(t.id);
					}}
					className="shrink-0 rounded-sm px-2 py-1 font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-current"
				>
					{t.action.label}
				</button>
			)}
			<button
				type="button"
				aria-label="Dismiss"
				onClick={() => dismiss(t.id)}
				className="shrink-0 rounded-sm p-1 opacity-70 transition-opacity duration-(--duration-fast) hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current pointer-coarse:p-2.5"
			>
				<XIcon className="size-4" strokeWidth={1.5} />
			</button>
		</m.div>
	);
}

export function Toaster() {
	const items = useSyncExternalStore(subscribe, () => toasts);
	return (
		<div
			role="status"
			aria-live="polite"
			className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex flex-col items-center gap-2 px-4"
		>
			<AnimatePresence initial={false}>
				{items.map((t) => (
					<ToastItem key={t.id} t={t} />
				))}
			</AnimatePresence>
		</div>
	);
}
