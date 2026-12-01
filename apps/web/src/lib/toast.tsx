import { AnimatePresence, m } from "motion/react";
import { useSyncExternalStore } from "react";

type Toast = { id: number; message: string; tone: "ok" | "error" };

const DURATION_MS = 4_000;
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

export function toast(message: string, tone: Toast["tone"] = "ok") {
	const id = nextId++;
	toasts = [...toasts, { id, message, tone }];
	emit();
	setTimeout(() => dismiss(id), DURATION_MS);
}

const subscribe = (l: () => void) => {
	listeners.add(l);
	return () => listeners.delete(l);
};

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
					<m.div
						key={t.id}
						initial={{ opacity: 0, y: 12 }}
						animate={{ opacity: 1, y: 0 }}
						exit={{ opacity: 0, y: 4 }}
						className="pointer-events-auto max-w-md rounded-lg bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-lg"
					>
						{t.message}
					</m.div>
				))}
			</AnimatePresence>
		</div>
	);
}
