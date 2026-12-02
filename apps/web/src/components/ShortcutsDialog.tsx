import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
} from "@/components/ui/dialog";
import { SHORTCUT_GROUPS } from "@/lib/shortcuts";

export function Kbd({ children }: { children: string }) {
	return (
		<kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-sm border border-b-2 bg-card px-1.5 font-sans text-xs text-muted-foreground">
			{children}
		</kbd>
	);
}

export function ShortcutsDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-w-md">
				<DialogTitle>Keyboard shortcuts</DialogTitle>
				<DialogDescription className="sr-only">
					Keys that work on each page.
				</DialogDescription>
				<div className="flex flex-col gap-5">
					{SHORTCUT_GROUPS.map((group) => (
						<section key={group.title} className="flex flex-col gap-2">
							<h3 className="text-xs font-medium text-faint">{group.title}</h3>
							<dl className="flex flex-col gap-1.5">
								{group.items.map((item) => (
									<div
										key={item.label}
										className="flex items-center justify-between gap-4 text-sm"
									>
										<dt className="text-foreground">{item.label}</dt>
										<dd className="flex shrink-0 gap-1">
											{item.keys.map((k) => (
												<Kbd key={k}>{k}</Kbd>
											))}
										</dd>
									</div>
								))}
							</dl>
						</section>
					))}
				</div>
			</DialogContent>
		</Dialog>
	);
}
